#include "diagnostics.h"

#include <ws2tcpip.h>
#include <winhttp.h>
#include <chrono>
#include <memory>

namespace wifi {
namespace {

using Clock = std::chrono::steady_clock;
using Handle = std::unique_ptr<void, decltype(&WinHttpCloseHandle)>;

struct Endpoint {
    std::wstring host, resource;
    INTERNET_PORT port;
};

std::optional<Endpoint> endpoint(const std::wstring& url) {
    if (url.compare(0, 8, L"https://") || url.size() > 2048 || url.find_first_of(L"#\\") != url.npos) return {};
    for (const auto character : url) if (character <= 0x20 || character >= 0x7f) return {};
    const auto authority_end = url.find_first_of(L"/?", 8);
    const auto authority = url.substr(8, authority_end == url.npos ? url.npos : authority_end - 8);
    if (authority.empty() || authority.find_first_of(L"@%") != authority.npos) return {};
    URL_COMPONENTS parts{};
    parts.dwStructSize = sizeof(parts);
    parts.dwHostNameLength = parts.dwUrlPathLength = parts.dwExtraInfoLength =
        parts.dwUserNameLength = parts.dwPasswordLength = DWORD(-1);
    if (!WinHttpCrackUrl(url.c_str(), 0, 0, &parts) || parts.nScheme != INTERNET_SCHEME_HTTPS ||
        !parts.dwHostNameLength || !parts.nPort || parts.dwUserNameLength || parts.dwPasswordLength) return {};
    std::wstring path = parts.dwUrlPathLength ? std::wstring(parts.lpszUrlPath, parts.dwUrlPathLength) : L"/";
    if (parts.dwExtraInfoLength) path.append(parts.lpszExtraInfo, parts.dwExtraInfoLength);
    return Endpoint{std::wstring(parts.lpszHostName, parts.dwHostNameLength), std::move(path), parts.nPort};
}

std::wstring redirect_location(HINTERNET request) {
    wchar_t location[2049]{};
    DWORD size = sizeof(location);
    if (!WinHttpQueryHeaders(request, WINHTTP_QUERY_LOCATION, WINHTTP_HEADER_NAME_BY_INDEX,
                             location, &size, WINHTTP_NO_HEADER_INDEX)) return {};
    return location;
}

}  // namespace

namespace https_policy {

std::optional<std::wstring> redirect_resource(const std::wstring& current, const std::wstring& value) {
    const auto original = endpoint(current);
    if (!original || value.size() > 2048) return {};
    if (value.empty() || value.find_first_of(L"#\\") != value.npos) return {};
    for (const auto character : value) if (character <= 0x20 || character >= 0x7f) return {};
    if (value.front() == L'/' && value.compare(0, 2, L"//")) return value;
    const auto next = endpoint(value);
    if (!next || next->port != original->port || _wcsicmp(next->host.c_str(), original->host.c_str())) return {};
    return next->resource;
}

std::optional<double> body_rate(std::size_t bytes, double seconds) {
    if (bytes < 2 || !(seconds >= 0.001)) return {};
    return (bytes - 1) * 8 / (seconds * 1e6);
}

}  // namespace https_policy

HttpsResult https_get(const std::wstring& url, std::size_t limit, bool address, const std::atomic_bool& stop) {
    HttpsResult result;
    const auto failed = [&](DWORD error) {
        result.error = error;
        return result;
    };
    if (stop) return failed(ERROR_CANCELLED);
    const auto target = endpoint(url);
    if (!target || limit > 64 * 1024 * 1024) return failed(ERROR_INVALID_PARAMETER);
    const auto start = Clock::now();
    const auto deadline = start + std::chrono::seconds(20);
    const Handle session(WinHttpOpen(L"WiFi Clear", WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY, nullptr, nullptr, 0), WinHttpCloseHandle);
    if (!session || !WinHttpSetTimeouts(session.get(), 3000, 3000, 3000, 3000)) return failed(GetLastError());
    const Handle connect(WinHttpConnect(session.get(), target->host.c_str(), target->port, 0), WinHttpCloseHandle);
    if (!connect) return failed(GetLastError());
    const std::wstring range = limit && !address ? L"Range: bytes=0-" + std::to_wstring(limit - 1) + L"\r\n" : L"";
    auto path = target->resource;
    Handle request(nullptr, WinHttpCloseHandle);
    for (unsigned redirects = 0;; ++redirects) {
        if (stop) return failed(ERROR_CANCELLED);
        if (Clock::now() >= deadline) return failed(ERROR_TIMEOUT);
        request.reset(WinHttpOpenRequest(connect.get(), L"GET", path.c_str(), nullptr, WINHTTP_NO_REFERER,
                                         WINHTTP_DEFAULT_ACCEPT_TYPES, WINHTTP_FLAG_SECURE));
        if (!request) return failed(GetLastError());
        DWORD features = WINHTTP_DISABLE_REDIRECTS | WINHTTP_DISABLE_COOKIES | WINHTTP_DISABLE_AUTHENTICATION;
        DWORD logon = WINHTTP_AUTOLOGON_SECURITY_LEVEL_HIGH;
        if (!WinHttpSetOption(request.get(), WINHTTP_OPTION_DISABLE_FEATURE, &features, sizeof(features)) ||
            !WinHttpSetOption(request.get(), WINHTTP_OPTION_AUTOLOGON_POLICY, &logon, sizeof(logon)))
            return failed(GetLastError());
        if (!WinHttpSendRequest(request.get(), range.empty() ? WINHTTP_NO_ADDITIONAL_HEADERS : range.c_str(),
                                static_cast<DWORD>(range.size()), WINHTTP_NO_REQUEST_DATA, 0, 0, 0) ||
            !WinHttpReceiveResponse(request.get(), nullptr)) return failed(GetLastError());
        DWORD status_size = sizeof(result.status);
        if (!WinHttpQueryHeaders(request.get(), WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                                 WINHTTP_HEADER_NAME_BY_INDEX, &result.status, &status_size, WINHTTP_NO_HEADER_INDEX))
            return failed(GetLastError());
        if (result.status != 301 && result.status != 302 && result.status != 303 && result.status != 307 && result.status != 308)
            break;
        const auto next = !address && redirects < 3 ?
            https_policy::redirect_resource(url, redirect_location(request.get())) : std::nullopt;
        if (!next) return failed(ERROR_WINHTTP_REDIRECT_FAILED);
        path = *next;
    }
    if (result.status < 200 || result.status >= 300) return failed(ERROR_BAD_NET_RESP);
    result.seconds = std::chrono::duration<double>(Clock::now() - start).count();
    if (!limit) return result;
    char buffer[16384];
    Clock::time_point first_byte{};
    auto last_byte = first_byte;
    while (result.bytes < limit) {
        if (stop) return failed(ERROR_CANCELLED);
        if (Clock::now() >= deadline) { result.error = ERROR_TIMEOUT; break; }
        DWORD received = 0;
        const auto available = !address && !result.bytes ? 1UL : static_cast<DWORD>(std::min(limit - result.bytes, sizeof(buffer)));
        if (!WinHttpReadData(request.get(), buffer, available, &received)) { result.error = GetLastError(); break; }
        if (!received) break;
        last_byte = Clock::now();
        if (!result.bytes) first_byte = last_byte;
        result.bytes += received;
        if (address) result.address.append(buffer, received);
    }
    if (stop) return failed(ERROR_CANCELLED);
    if (address) {
        if (result.error) return result;
        const auto trailing = result.address.find_last_not_of("\r\n \t");
        result.address.resize(trailing == std::string::npos ? 0 : trailing + 1);
        IN6_ADDR numeric{};
        if (result.bytes == limit || result.address.find('\0') != std::string::npos ||
            (InetPtonA(AF_INET, result.address.c_str(), &numeric) != 1 &&
             InetPtonA(AF_INET6, result.address.c_str(), &numeric) != 1)) return failed(ERROR_INVALID_DATA);
    } else {
        result.seconds = std::chrono::duration<double>(last_byte - first_byte).count();
        result.mbps = https_policy::body_rate(result.bytes, result.seconds);
        if (!result.bytes && !result.error) return failed(ERROR_NO_DATA);
    }
    return result;
}

}  // namespace wifi
