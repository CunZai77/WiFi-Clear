#pragma once

#include <optional>
#include <string>
#include <string_view>

namespace wifi::bridge {

inline constexpr wchar_t origin[] = L"https://app.wificlear";
inline constexpr wchar_t document[] = L"https://app.wificlear/index.html";
inline constexpr std::size_t message_limit = 1100000;

enum class Op {
    refresh, scan, cancel, settings, language, appearance, copy, export_text, export_csv, export_json,
    export_html, mac, ping, trace, tcp, dns, ip, route, neighbors, benchmark
};

struct Request {
    Op op;
    std::string text;
    std::string option;
    std::string kind;
    unsigned port{}, timeout{900}, count{}, interval{1000}, duration{10}, payload{32};
    bool suite{};
};

struct Decoded {
    std::optional<Request> request;
    const char* failure_callback = nullptr;
};

Decoded decode(std::string_view json);
bool document_uri(std::wstring_view uri);
// Returns the canonical resource name accepted by the embedded asset lookup.
std::optional<std::wstring_view> resource_path(std::wstring_view uri);

}  // namespace wifi::bridge
