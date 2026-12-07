#include "diagnostics.h"

#include <ws2tcpip.h>
#include <winhttp.h>
#include <chrono>
#include <memory>

namespace wifi {

HttpsResult https_get(const std::wstring& url, std::size_t limit, bool address, const std::atomic_bool& stop) {
    using Clock = std::chrono::steady_clock;
    using Handle = std::unique_ptr<void, decltype(&WinHttpCloseHandle)>;
    HttpsResult result;
    const auto failed = [&](DWORD error) {
        result.error = error;
        return result;
    };
    if (stop) return failed(ERROR_CANCELLED);
    URL_COMPONENTS parts{};
    parts.dwStructSize = sizeof(parts);
    parts.dwHostNameLength = parts.dwUrlPathLength = parts.dwExtraInfoLength =
        parts.dwUserNameLength = parts.dwPasswordLength = DWORD(-1);
    if (!WinHttpCrackUrl(url.c_str(), 0, 0, &parts) || parts.nScheme != INTERNET_SCHEME_HTTPS ||
        !parts.dwHostNameLength || parts.dwUserNameLength || parts.dwPasswordLength || limit > 64 * 1024 * 1024)
        return failed(ERROR_INVALID_PARAMETER);
    const std::wstring host(parts.lpszHostName, parts.dwHostNameLength);
    std::wstring path = parts.dwUrlPathLength ? std::wstring(parts.lpszUrlPath, parts.dwUrlPathLength) : L"/";
    if (parts.dwExtraInfoLength) path.append(parts.lpszExtraInfo, parts.dwExtraInfoLength);
    const Handle session(WinHttpOpen(L"WiFi Clear", WINHTTP_ACCESS_TYPE_NO_PROXY, nullptr, nullptr, 0), WinHttpCloseHandle);
    if (!session || !WinHttpSetTimeouts(session.get(), 3000, 3000, 3000, 3000)) return failed(GetLastError());
    const Handle connect(WinHttpConnect(session.get(), host.c_str(), parts.nPort, 0), WinHttpCloseHandle);
    if (!connect) return failed(GetLastError());
    const Handle request(WinHttpOpenRequest(connect.get(), L"GET", path.c_str(), nullptr, WINHTTP_NO_REFERER,
                                          WINHTTP_DEFAULT_ACCEPT_TYPES, WINHTTP_FLAG_SECURE), WinHttpCloseHandle);
    if (!request) return failed(GetLastError());
    DWORD features = WINHTTP_DISABLE_REDIRECTS | WINHTTP_DISABLE_COOKIES | WINHTTP_DISABLE_AUTHENTICATION;
    if (!WinHttpSetOption(request.get(), WINHTTP_OPTION_DISABLE_FEATURE, &features, sizeof(features))) return failed(GetLastError());
    const std::wstring range = limit && !address ? L"Range: bytes=0-" + std::to_wstring(limit - 1) + L"\r\n" : L"";
    const auto start = Clock::now();
    if (!WinHttpSendRequest(request.get(), range.empty() ? WINHTTP_NO_ADDITIONAL_HEADERS : range.c_str(),
                            static_cast<DWORD>(range.size()), WINHTTP_NO_REQUEST_DATA, 0, 0, 0) ||
        !WinHttpReceiveResponse(request.get(), nullptr)) return failed(GetLastError());
    DWORD status_size = sizeof(result.status);
    if (!WinHttpQueryHeaders(request.get(), WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                             WINHTTP_HEADER_NAME_BY_INDEX, &result.status, &status_size, WINHTTP_NO_HEADER_INDEX))
        return failed(GetLastError());
    if (result.status < 200 || result.status >= 300) return failed(ERROR_BAD_NET_RESP);
    char buffer[16384];
    while (result.bytes < limit) {
        if (stop) return failed(ERROR_CANCELLED);
        if (Clock::now() - start >= std::chrono::seconds(20)) return failed(ERROR_TIMEOUT);
        DWORD received = 0;
        const auto available = static_cast<DWORD>(std::min(limit - result.bytes, sizeof(buffer)));
        if (!WinHttpReadData(request.get(), buffer, available, &received)) return failed(GetLastError());
        if (!received) break;
        result.bytes += received;
        if (address) result.address.append(buffer, received);
    }
    if (stop) return failed(ERROR_CANCELLED);
    result.seconds = std::chrono::duration<double>(Clock::now() - start).count();
    if (address) {
        const auto trailing = result.address.find_last_not_of("\r\n \t");
        result.address.resize(trailing == std::string::npos ? 0 : trailing + 1);
        IN6_ADDR numeric{};
        if (result.bytes == limit || result.address.find('\0') != std::string::npos ||
            (InetPtonA(AF_INET, result.address.c_str(), &numeric) != 1 &&
             InetPtonA(AF_INET6, result.address.c_str(), &numeric) != 1)) return failed(ERROR_INVALID_DATA);
    } else if (limit && !result.bytes) return failed(ERROR_NO_DATA);
    return result;
}

}  // namespace wifi
