#pragma once

#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace wifi::bridge {

inline constexpr wchar_t origin[] = L"https://app.wificlear";
inline constexpr wchar_t document[] = L"https://app.wificlear/index.html";
inline constexpr std::size_t message_limit = 1100000;
inline constexpr unsigned export_limit = 10 * 1024 * 1024;
inline constexpr unsigned export_chunk_limit = 384 * 1024;

enum class Op {
    refresh, scan, cancel, settings, language, appearance, copy, export_text, export_csv, export_json,
    export_html, export_chunk, export_finish, mac, ping, trace, tcp, dns, ip, route, neighbors, benchmark,
    health, download, public_ip, roam, stop_roam, terminal
};

struct Request {
    Op op;
    std::string text;
    std::string option;
    std::string kind;
    std::string url;
    std::string server;
    std::vector<unsigned> ports;
    unsigned port{}, timeout{900}, count{}, interval{1000}, duration{10}, payload{32};
    bool suite{};
    bool browse{};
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
