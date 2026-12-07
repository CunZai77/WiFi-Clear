#include "diagnostics.h"
#include "../libs/iperf/src/cjson.h"

#include <chrono>
#include <cmath>
#include <memory>

namespace wifi {
namespace {

struct Close {
    void operator()(void* handle) const { if (handle != INVALID_HANDLE_VALUE) CloseHandle(handle); }
};
using Handle = std::unique_ptr<void, Close>;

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
    const std::unique_ptr<cJSON, decltype(&cJSON_Delete)> json(cJSON_ParseWithLength(result.output.c_str(),
                                                                                    result.output.size() + 1), cJSON_Delete);
    const auto* summary = member(member(json.get(), "end"), reverse ? "sum_received" : "sum_sent");
    if (member(json.get(), "error")) { result.error = ERROR_GEN_FAILURE; return; }
    if (const auto bits = numeric(summary, "bits_per_second")) result.mbps = *bits / 1e6;
    else { result.error = ERROR_INVALID_DATA; return; }
    result.seconds = numeric(summary, "seconds");
    result.bytes = numeric(summary, "bytes");
    result.retransmits = numeric(summary, "retransmits");
    const cJSON* sample = nullptr;
    cJSON_ArrayForEach(sample, member(json.get(), "intervals")) {
        const auto* sum = member(sample, "sum");
        const auto time = numeric(sum, "end");
        const auto rate = numeric(sum, "bits_per_second");
        if (time && rate) result.intervals.emplace_back(*time, *rate / 1e6);
    }
}

}  // namespace

Throughput benchmark(const std::wstring& executable, const std::wstring& target, unsigned port,
                     unsigned seconds, bool reverse, const std::atomic_bool& stop) {
    using namespace std::chrono;
    Throughput result;
    const auto separator = executable.find_last_of(L"\\");
    if (executable.size() < 4 || executable[1] != L':' || executable[2] != L'\\' ||
        separator == std::wstring::npos || executable.find(L'"') != std::wstring::npos ||
        _wcsicmp(executable.c_str() + separator + 1, L"iperf3.exe") ||
        !valid_target(target) || !port || port > 65535 || seconds < 1 || seconds > 30) {
        result.error = ERROR_INVALID_PARAMETER;
        return result;
    }
    if (stop) { result.error = ERROR_CANCELLED; return result; }
    const Handle job(CreateJobObjectW(nullptr, nullptr));
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION limit{};
    limit.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
    if (!job || !SetInformationJobObject(job.get(), JobObjectExtendedLimitInformation, &limit, sizeof(limit))) {
        result.error = GetLastError();
        return result;
    }
    SECURITY_ATTRIBUTES inherit{sizeof(inherit), nullptr, TRUE};
    HANDLE raw_read = nullptr, raw_write = nullptr;
    if (!CreatePipe(&raw_read, &raw_write, &inherit, 0)) { result.error = GetLastError(); return result; }
    const Handle read_pipe(raw_read);
    Handle write_pipe(raw_write);
    const Handle input(CreateFileW(L"NUL", GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE, &inherit, OPEN_EXISTING, 0, nullptr));
    if (input.get() == INVALID_HANDLE_VALUE) { result.error = GetLastError(); return result; }
    HANDLE inherited[] = {write_pipe.get(), input.get()};
    AttributeList attributes;
    if (!attributes.init() || !UpdateProcThreadAttribute(attributes.value, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST,
                                                        inherited, sizeof(inherited), nullptr, nullptr)) {
        result.error = GetLastError();
        return result;
    }
    STARTUPINFOEXW startup{};
    startup.StartupInfo.cb = sizeof(startup);
    startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
    startup.StartupInfo.hStdInput = input.get();
    startup.StartupInfo.hStdOutput = startup.StartupInfo.hStdError = write_pipe.get();
    startup.lpAttributeList = attributes.value;
    PROCESS_INFORMATION child{};
    auto command = L"\"" + executable + L"\" -c " + target + L" -p " + std::to_wstring(port) +
                   L" -t " + std::to_wstring(seconds) + L" -J" + (reverse ? L" -R" : L"");
    const auto directory = executable.substr(0, std::max<std::size_t>(3, separator));
    if (!CreateProcessW(executable.c_str(), command.data(), nullptr, nullptr, TRUE,
                        CREATE_NO_WINDOW | CREATE_SUSPENDED | EXTENDED_STARTUPINFO_PRESENT,
                        nullptr, directory.c_str(), &startup.StartupInfo, &child)) {
        result.error = GetLastError();
        return result;
    }
    const Handle process(child.hProcess), thread(child.hThread);
    write_pipe.reset();
    if (!AssignProcessToJobObject(job.get(), process.get()) || ResumeThread(thread.get()) == DWORD(-1)) {
        result.error = GetLastError();
        TerminateProcess(process.get(), result.error);
        return result;
    }
    const auto deadline = steady_clock::now() + std::chrono::seconds(seconds + 12);
    for (;;) {
        if (stop) { result.error = ERROR_CANCELLED; return result; }
        if (steady_clock::now() >= deadline) { result.error = ERROR_TIMEOUT; return result; }
        if (!read_output(read_pipe.get(), result.output, result.error)) return result;
        const auto wait = WaitForSingleObject(process.get(), 50);
        if (wait == WAIT_FAILED) { result.error = GetLastError(); return result; }
        if (wait == WAIT_OBJECT_0) break;
    }
    if (!read_output(read_pipe.get(), result.output, result.error)) return result;
    if (!GetExitCodeProcess(process.get(), &result.exit_code)) result.error = GetLastError();
    else if (result.exit_code) result.error = ERROR_GEN_FAILURE;
    else measure(result, reverse);
    return result;
}

}  // namespace wifi
