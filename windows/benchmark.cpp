#include "diagnostics.h"
#include "system_path.h"
#include "../libs/iperf/src/cjson.h"

#include <bcrypt.h>
#include <array>
#include <chrono>
#include <cmath>
#include <memory>

namespace wifi {
namespace {

struct Close {
    void operator()(void* handle) const { if (handle != INVALID_HANDLE_VALUE) CloseHandle(handle); }
};
using Handle = std::unique_ptr<void, Close>;

#ifndef WIFI_TEST_BENCHMARK
std::vector<unsigned char> verified_binary(const std::wstring& path, std::string_view expected) {
    Handle file(CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING,
                            FILE_FLAG_OPEN_REPARSE_POINT, nullptr));
    if (file.get() == INVALID_HANDLE_VALUE) return {};
    LARGE_INTEGER size{};
    BY_HANDLE_FILE_INFORMATION info{};
    if (!GetFileInformationByHandle(file.get(), &info) ||
        (info.dwFileAttributes & (FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_DIRECTORY)) ||
        !GetFileSizeEx(file.get(), &size) || size.QuadPart <= 0 || size.QuadPart > 8 * 1024 * 1024) return {};
    std::vector<unsigned char> bytes(static_cast<std::size_t>(size.QuadPart));
    DWORD count{};
    if (!ReadFile(file.get(), bytes.data(), static_cast<DWORD>(bytes.size()), &count, nullptr) || count != bytes.size()) return {};
    BCRYPT_ALG_HANDLE provider{};
    if (BCryptOpenAlgorithmProvider(&provider, BCRYPT_SHA256_ALGORITHM, nullptr, 0)) return {};
    unsigned char digest[32]{};
    const auto status = BCryptHash(provider, nullptr, 0, bytes.data(), count, digest, sizeof(digest));
    BCryptCloseAlgorithmProvider(provider, 0);
    if (status) return {};
    constexpr std::string_view hex = "0123456789abcdef";
    for (std::size_t i = 0; i < std::size(digest); ++i)
        if (hex[digest[i] >> 4] != expected[2 * i] || hex[digest[i] & 15] != expected[2 * i + 1]) return {};
    return bytes;
}

struct StagedClient {
    std::wstring root, usr, bin, temporary;
    static constexpr const wchar_t* names[] = {L"iperf3.exe", L"msys-2.0.dll", L"msys-crypto-4.dll"};
    ~StagedClient() {
        if (!bin.empty()) {
            for (const auto* name : names) {
                const auto file = bin + L"\\" + name;
                for (unsigned retry = 0; retry < 10; ++retry) {
                    if (DeleteFileW(file.c_str()) || GetLastError() != ERROR_SHARING_VIOLATION) break;
                    Sleep(50);
                }
            }
            RemoveDirectoryW(bin.c_str());
        }
        if (!usr.empty()) RemoveDirectoryW(usr.c_str());
        if (!temporary.empty()) RemoveDirectoryW(temporary.c_str());
        if (!root.empty()) RemoveDirectoryW(root.c_str());
    }
    bool init(const std::array<std::vector<unsigned char>, 3>& files) {
        wchar_t temp[MAX_PATH]{};
        const auto length = GetTempPathW(MAX_PATH, temp);
        if (!length || length >= MAX_PATH || GetDriveTypeW(std::wstring(temp, 3).c_str()) != DRIVE_FIXED) return false;
        unsigned char nonce[16]{};
        if (BCryptGenRandom(nullptr, nonce, sizeof(nonce), BCRYPT_USE_SYSTEM_PREFERRED_RNG)) return false;
        std::wstring folder = std::wstring(temp, length) + L"wifi-clear-iperf-";
        constexpr wchar_t hex[] = L"0123456789abcdef";
        for (const auto value : nonce) {
            folder += hex[value >> 4];
            folder += hex[value & 15];
        }
        if (!CreateDirectoryW(folder.c_str(), nullptr)) return false;
        root = std::move(folder);
        const auto new_temporary = root + L"\\tmp";
        if (!CreateDirectoryW(new_temporary.c_str(), nullptr)) return false;
        temporary = new_temporary;
        const auto new_usr = root + L"\\usr";
        if (!CreateDirectoryW(new_usr.c_str(), nullptr)) return false;
        usr = new_usr;
        const auto new_bin = usr + L"\\bin";
        if (!CreateDirectoryW(new_bin.c_str(), nullptr)) return false;
        bin = new_bin;
        for (std::size_t i = 0; i < files.size(); ++i) {
            const Handle output(CreateFileW((bin + L"\\" + names[i]).c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW,
                                            FILE_ATTRIBUTE_NORMAL, nullptr));
            DWORD count{};
            if (output.get() == INVALID_HANDLE_VALUE ||
                !WriteFile(output.get(), files[i].data(), static_cast<DWORD>(files[i].size()), &count, nullptr) ||
                count != files[i].size()) return false;
        }
        return true;
    }
};
#endif

struct AttributeList {
    std::vector<unsigned char> storage;
    LPPROC_THREAD_ATTRIBUTE_LIST value{};
    ~AttributeList() { if (value) DeleteProcThreadAttributeList(value); }
    bool init() {
        SIZE_T size = 0;
        InitializeProcThreadAttributeList(nullptr, 1, 0, &size);
        if (!size) return false;
        storage.resize(size);
        const auto list = reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST>(storage.data());
        if (!InitializeProcThreadAttributeList(list, 1, 0, &size)) return false;
        value = list;
        return true;
    }
};

bool read_output(HANDLE pipe, std::string& output, DWORD& error) {
    char buffer[4096];
    DWORD ready = 0;
    while (PeekNamedPipe(pipe, nullptr, 0, nullptr, &ready, nullptr) && ready) {
        DWORD count = 0;
        if (!ReadFile(pipe, buffer, std::min<DWORD>(ready, sizeof(buffer)), &count, nullptr) || !count) break;
        output.append(buffer, count);
        if (output.size() > 1024 * 1024) {
            error = ERROR_BUFFER_OVERFLOW;
            return false;
        }
    }
    return true;
}

const cJSON* member(const cJSON* item, const char* key) { return cJSON_GetObjectItemCaseSensitive(item, key); }

std::optional<double> numeric(const cJSON* item, const char* key) {
    const auto* node = member(item, key);
    if (!cJSON_IsNumber(node) || !std::isfinite(node->valuedouble) || node->valuedouble < 0) return {};
    return node->valuedouble;
}

void measure(Throughput& result, bool reverse) {
    const std::unique_ptr<cJSON, decltype(&cJSON_Delete)> json(
        cJSON_ParseWithLengthOpts(result.output.c_str(), result.output.size() + 1, nullptr, true), cJSON_Delete);
    const auto* summary = member(member(json.get(), "end"), reverse ? "sum_received" : "sum_sent");
    if (member(json.get(), "error")) { result.error = ERROR_GEN_FAILURE; return; }
    const auto bits = numeric(summary, "bits_per_second");
    result.seconds = numeric(summary, "seconds");
    result.bytes = numeric(summary, "bytes");
    if (!bits || !result.seconds || *result.seconds <= 0 || !result.bytes) { result.error = ERROR_INVALID_DATA; return; }
    result.mbps = *bits / 1e6;
    result.retransmits = numeric(summary, "retransmits");
    const cJSON* sample = nullptr;
    cJSON_ArrayForEach(sample, member(json.get(), "intervals")) {
        const auto* sum = member(sample, "sum");
        const auto time = numeric(sum, "end");
        const auto rate = numeric(sum, "bits_per_second");
        if (time && rate && result.intervals.size() < 120) result.intervals.emplace_back(*time, *rate / 1e6);
    }
}

}  // namespace

Throughput benchmark(const std::wstring& executable, const std::wstring& target, unsigned port,
                     unsigned seconds, bool reverse, const std::atomic_bool& stop) {
    using namespace std::chrono;
    Throughput result;
    const auto failed = [&](BenchmarkFailure failure, DWORD code) {
        result.error = code;
        result.failure = failure;
        return result;
    };
    const auto separator = executable.find_last_of(L"\\");
    if (executable.size() < 4 || executable[1] != L':' || executable[2] != L'\\' ||
        separator == std::wstring::npos || executable.find(L'"') != std::wstring::npos ||
        _wcsicmp(executable.c_str() + separator + 1, L"iperf3.exe") ||
        !valid_target(target) || !port || port > 65535 || seconds < 1 || seconds > 30) {
        return failed(BenchmarkFailure::input, ERROR_INVALID_PARAMETER);
    }
    if (stop) return failed(BenchmarkFailure::cancelled, ERROR_CANCELLED);
    const auto directory = executable.substr(0, std::max<std::size_t>(3, separator));
#ifndef WIFI_TEST_BENCHMARK
    const auto system = system_path(L".");
    constexpr std::wstring_view install_suffix = L"\\usr\\bin";
    if (system.empty() || GetDriveTypeW(executable.substr(0, 3).c_str()) != DRIVE_FIXED ||
        directory.size() <= install_suffix.size() ||
        _wcsicmp(directory.c_str() + directory.size() - install_suffix.size(), install_suffix.data()))
        return failed(BenchmarkFailure::unverified, ERROR_INVALID_IMAGE_HASH);
    // Stage verified bytes in a fresh directory so adjacent files from the installation cannot load.
    const std::array checked{
        verified_binary(executable, "f8578f1fbd1b3630842162cebc856310aaaceea1f7b41a12069c39ae98ca69e8"),
        verified_binary(directory + L"\\msys-2.0.dll", "d5983eccf5ac3340bc35774f68e576ea1735eb01e7a7578d9bfb30e8b065a5e2"),
        verified_binary(directory + L"\\msys-crypto-4.dll", "9348fa0ba4c7bd6c551a225b5bcf8223851e67d91fe6912588137b62fbf8c28f")
    };
    if (std::any_of(checked.begin(), checked.end(), [](const auto& file) { return file.empty(); }))
        return failed(BenchmarkFailure::unverified, ERROR_INVALID_IMAGE_HASH);
    StagedClient staged;
    if (!staged.init(checked)) return failed(BenchmarkFailure::setup, ERROR_CANNOT_MAKE);
    const auto program = staged.bin + L"\\iperf3.exe";
    wchar_t windows[MAX_PATH]{};
    const auto windows_size = GetWindowsDirectoryW(windows, MAX_PATH);
    if (!windows_size || windows_size >= MAX_PATH) return failed(BenchmarkFailure::setup, GetLastError());
    auto environment = std::wstring(L"OPENSSL_CONF=NUL") + L'\0' + L"OPENSSL_MODULES=" + system + L'\0' +
        L"PATH=" + system + L'\0' + L"SystemRoot=" + windows + L'\0' +
        L"TEMP=" + staged.temporary + L'\0' + L"TMP=" + staged.temporary + L'\0' + L"TMPDIR=/tmp" + L'\0';
    auto child_environment = environment.data();
    const auto& working_directory = system;
#else
    wchar_t* child_environment = nullptr;
    const auto& working_directory = directory;
    const auto& program = executable;
#endif
    const Handle job(CreateJobObjectW(nullptr, nullptr));
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limit{};
    limit.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    if (!job || !SetInformationJobObject(job.get(), JobObjectExtendedLimitInformation, &limit, sizeof(limit))) {
        return failed(BenchmarkFailure::setup, GetLastError());
    }
    SECURITY_ATTRIBUTES inherit{sizeof(inherit), nullptr, TRUE};
    HANDLE raw_read = nullptr, raw_write = nullptr;
    if (!CreatePipe(&raw_read, &raw_write, &inherit, 0)) return failed(BenchmarkFailure::setup, GetLastError());
    const Handle read_pipe(raw_read);
    Handle write_pipe(raw_write);
    if (!CreatePipe(&raw_read, &raw_write, &inherit, 0)) return failed(BenchmarkFailure::setup, GetLastError());
    const Handle read_diagnostics(raw_read);
    Handle write_diagnostics(raw_write);
    const Handle input(CreateFileW(L"NUL", GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, &inherit, OPEN_EXISTING, 0, nullptr));
    if (input.get() == INVALID_HANDLE_VALUE) return failed(BenchmarkFailure::setup, GetLastError());
    HANDLE inherited[] = {write_pipe.get(), write_diagnostics.get(), input.get()};
    AttributeList attributes;
    if (!attributes.init() || !UpdateProcThreadAttribute(attributes.value, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
                                                        inherited, sizeof(inherited), nullptr, nullptr)) {
        return failed(BenchmarkFailure::setup, GetLastError());
    }
    STARTUPINFOEXW startup{};
    startup.StartupInfo.cb = sizeof(startup);
    startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
    startup.StartupInfo.hStdInput = input.get();
    startup.StartupInfo.hStdOutput = write_pipe.get();
    startup.StartupInfo.hStdError = write_diagnostics.get();
    startup.lpAttributeList = attributes.value;
    PROCESS_INFORMATION child{};
    auto command = L"\"" + program + L"\" -c " + target + L" -p " + std::to_wstring(port) +
                   L" -t " + std::to_wstring(seconds) + L" -J" + (reverse ? L" -R" : L"");
    if (!CreateProcessW(program.c_str(), command.data(), nullptr, nullptr, TRUE,
                        CREATE_NO_WINDOW | CREATE_SUSPENDED | EXTENDED_STARTUPINFO_PRESENT | CREATE_UNICODE_ENVIRONMENT,
                        child_environment, working_directory.c_str(), &startup.StartupInfo, &child)) {
        return failed(BenchmarkFailure::launch, GetLastError());
    }
    const Handle process(child.hProcess), thread(child.hThread);
    write_pipe.reset();
    write_diagnostics.reset();
    if (!AssignProcessToJobObject(job.get(), process.get()) || ResumeThread(thread.get()) == DWORD(-1)) {
        const auto error = GetLastError();
        TerminateProcess(process.get(), error);
        return failed(BenchmarkFailure::launch, error);
    }
    const auto drain = [&] {
        return read_output(read_pipe.get(), result.output, result.error) &&
            read_output(read_diagnostics.get(), result.diagnostics, result.error);
    };
    const auto deadline = steady_clock::now() + std::chrono::seconds(seconds + 12);
    for (;;) {
        if (stop) return failed(BenchmarkFailure::cancelled, ERROR_CANCELLED);
        if (steady_clock::now() >= deadline) return failed(BenchmarkFailure::timeout, ERROR_TIMEOUT);
        if (!drain()) return failed(BenchmarkFailure::output, result.error);
        const auto wait = WaitForSingleObject(process.get(), 50);
        if (wait == WAIT_FAILED) return failed(BenchmarkFailure::exit, GetLastError());
        if (wait == WAIT_OBJECT_0) break;
    }
    if (!drain()) return failed(BenchmarkFailure::output, result.error);
    if (!GetExitCodeProcess(process.get(), &result.exit_code)) return failed(BenchmarkFailure::exit, GetLastError());
    if (result.exit_code) return failed(BenchmarkFailure::exit, ERROR_GEN_FAILURE);
    measure(result, reverse);
    if (result.error) result.failure = BenchmarkFailure::result;
    return result;
}

const char* benchmark_failure_name(BenchmarkFailure failure) {
    switch (failure) {
        case BenchmarkFailure::input: return "invalid input";
        case BenchmarkFailure::unverified: return "executable or runtime files did not match the verified MSYS2 packages";
        case BenchmarkFailure::setup: return "process setup failed";
        case BenchmarkFailure::launch: return "process launch failed";
        case BenchmarkFailure::cancelled: return "cancelled";
        case BenchmarkFailure::timeout: return "process timed out";
        case BenchmarkFailure::output: return "process output exceeded the limit";
        case BenchmarkFailure::exit: return "process exited with an error";
        case BenchmarkFailure::result: return "invalid or incomplete result";
        default: return "completed";
    }
}

}  // namespace wifi
