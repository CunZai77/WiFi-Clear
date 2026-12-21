#include "bridge_protocol.h"
#include "../libs/iperf/src/cjson.h"

#include <cmath>
#include <initializer_list>
#include <memory>
#include <set>
#include <charconv>

namespace wifi::bridge {
namespace {

using Json = std::unique_ptr<cJSON, decltype(&cJSON_Delete)>;

const cJSON* field(const cJSON* obj, const char* key) { return cJSON_GetObjectItemCaseSensitive(obj, key); }

std::optional<std::string> string(const cJSON* item, std::size_t max) {
    if (!cJSON_IsString(item) || !item->valuestring) return {};
    std::string text(item->valuestring);
    if (text.size() > max) return {};
    return text;
}

bool in(std::string_view value, std::initializer_list<std::string_view> names) {
    for (const auto name : names) if (value == name) return true;
    return false;
}

bool keys(const cJSON* obj, std::initializer_list<std::string_view> names) {
    if (!cJSON_IsObject(obj)) return false;
    std::set<std::string_view> seen;
    for (const auto* member = obj->child; member; member = member->next)
        if (!member->string || !in(member->string, names) || !seen.emplace(member->string).second) return false;
    return true;
}

bool amount(const cJSON* obj, const char* key, unsigned& out, unsigned min, unsigned max) {
    const auto* node = field(obj, key);
    if (!node) return true;
    if (!cJSON_IsNumber(node)) return false;
    const auto n = node->valuedouble;
    if (!(n >= min && n <= max) || std::floor(n) != n) return false;
    out = static_cast<unsigned>(n);
    return true;
}

bool target(const std::string& value) {
    return !value.empty() && value.front() != '-' &&
        value.find_first_not_of("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789._%-:") == value.npos;
}

bool lan_target(std::string_view value) {
    unsigned octets[4]{};
    for (unsigned i = 0; i < 4; ++i) {
        const auto dot = value.find('.');
        const auto part = value.substr(0, dot);
        if (part.empty() || part.size() > 3 || (part.size() > 1 && part.front() == '0') ||
            part.find_first_not_of("0123456789") != part.npos || (dot == value.npos) != (i == 3)) return false;
        for (const auto digit : part) octets[i] = 10 * octets[i] + static_cast<unsigned>(digit - '0');
        if (octets[i] > 255) return false;
        if (i < 3) value.remove_prefix(dot + 1);
    }
    return octets[0] == 10 || (octets[0] == 172 && octets[1] >= 16 && octets[1] <= 31) ||
        (octets[0] == 192 && octets[1] == 168) || (octets[0] == 169 && octets[1] == 254);
}

bool roam_target(std::string_view value) {
    unsigned address[4]{};
    for (auto& part : address) {
        const auto token = value.substr(0, value.find('.'));
        const auto end = token.data() + token.size();
        const auto parsed = std::from_chars(token.data(), end, part);
        if (parsed.ec != std::errc{} || parsed.ptr != end || part > 255 ||
            (token.size() > 1 && token.front() == '0')) return false;
        if (&part == &address[3]) {
            if (token.size() != value.size()) return false;
        } else {
            if (token.size() == value.size()) return false;
            value.remove_prefix(token.size() + 1);
        }
    }
    return address[0] && address[0] != 127 && address[0] < 224 && address[3] != 255;
}

bool https_url(std::string_view url) {
    if (url.substr(0, 8) != "https://" || url.find_first_of("\\#") != url.npos) return false;
    for (const auto ch : url)
        if (ch <= 0x20 || static_cast<unsigned char>(ch) >= 0x7f) return false;
    const auto rest = url.substr(8);
    const auto authority = rest.substr(0, rest.find_first_of("/?"));
    return !authority.empty() && authority.find_first_of("@%") == authority.npos;
}

bool explicit_ports(std::string_view value, std::vector<unsigned>& ports) {
    while (!value.empty() && ports.size() < 8) {
        const auto comma = value.find(',');
        auto token = value.substr(0, comma);
        while (!token.empty() && token.front() == ' ') token.remove_prefix(1);
        while (!token.empty() && token.back() == ' ') token.remove_suffix(1);
        unsigned port{};
        const auto end = token.data() + token.size();
        const auto parsed = std::from_chars(token.data(), end, port);
        if (parsed.ec != std::errc{} || parsed.ptr != end || !port || port > 65535) return false;
        for (const auto existing : ports) if (existing == port) return false;
        ports.push_back(port);
        if (comma == value.npos) return true;
        value.remove_prefix(comma + 1);
    }
    return false;
}

bool request_char_ok(std::string_view json) {
    if (json.empty() || json.size() > message_limit || json.find('\0') != json.npos) return false;
    // cJSON stores decoded strings as C strings. Reject escaped NUL before parsing
    // so names and values cannot be truncated during allowlist checks.
    for (std::size_t i = 0; i < json.size(); ++i)
        if (json[i] == '\\' && ++i < json.size() && json.substr(i, 5) == "u0000") return false;
    return true;
}

std::optional<std::string> export_chunk(std::string_view text) {
    constexpr std::string_view alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    if (text.empty() || text.size() % 4 || text.size() > export_chunk_limit / 3 * 4) return {};
    std::string bytes;
    bytes.reserve(text.size() / 4 * 3);
    for (std::size_t i = 0; i < text.size(); i += 4) {
        const auto a = alphabet.find(text[i]), b = alphabet.find(text[i + 1]);
        const auto c = alphabet.find(text[i + 2]), d = alphabet.find(text[i + 3]);
        if (a == alphabet.npos || b == alphabet.npos) return {};
        bytes.push_back(static_cast<char>((a << 2) | (b >> 4)));
        if (c == alphabet.npos) {
            if (i + 4 != text.size() || text[i + 2] != '=' || text[i + 3] != '=' || (b & 15)) return {};
            break;
        }
        bytes.push_back(static_cast<char>((b << 4) | (c >> 2)));
        if (d == alphabet.npos) {
            if (i + 4 != text.size() || text[i + 3] != '=' || (c & 3)) return {};
            break;
        }
        bytes.push_back(static_cast<char>((c << 6) | d));
    }
    return bytes;
}

std::optional<Request> job(const cJSON* argument, bool suite) {
    const auto input = string(argument, 4096);
    if (!input || !request_char_ok(*input)) return {};
    const Json config(cJSON_ParseWithOpts(input->c_str(), nullptr, true), cJSON_Delete);
    if (!keys(config.get(), {"kind", "target", "timeout", "count", "interval", "size", "port", "ports", "dnsType", "hops",
                              "mode", "direction", "seconds", "streams", "ipProvider", "user", "fingerprint", "password",
                              "dns", "url", "mb", "lanServer", "lanPort", "services", "lang"})) return {};
    const auto kind = string(field(config.get(), "kind"), 20);
    if (!kind) return {};
    Request request{};
    request.kind = *kind;
    request.suite = suite;
    if (*kind == "ping" || (!suite && *kind == "sitecheck")) request.op = Op::ping;
    else if (*kind == "trace") request.op = Op::trace;
    else if (*kind == "ports" || *kind == "tcp") request.op = Op::tcp;
    else if (*kind == "dns") request.op = Op::dns;
    else if (*kind == "ipconfig") request.op = Op::ip;
    else if (*kind == "route") request.op = Op::route;
    else if (*kind == "neighbors" || (!suite && in(*kind, {"discovery", "cameras"}))) request.op = Op::neighbors;
    else if (*kind == "speed" && suite) request.op = Op::benchmark;
    else if (in(*kind, {"speedtest", "download"})) request.op = Op::download;
    else if (*kind == "health" && suite) request.op = Op::health;
    else if (*kind == "ipquery" && suite) request.op = Op::public_ip;
    else return {};
    const auto valid_fields = [&](std::initializer_list<std::string_view> job_fields) {
        for (const auto* member = config->child; member; member = member->next) {
            const std::string_view name(member->string);
            if (in(name, {"kind", "target"}) || in(name, job_fields)) continue;
            // The legacy Professional form includes these unrelated fields.
            if (!suite && in(name, {"ipProvider", "user", "fingerprint", "password", "ports"}) &&
                string(member, 512) && (name != "password" || member->valuestring[0] == '\0')) continue;
            if (!suite && in(name, {"port", "count", "timeout"}) && cJSON_IsNumber(member) &&
                std::isfinite(member->valuedouble) && member->valuedouble >= 0 && member->valuedouble <= 65535 &&
                std::floor(member->valuedouble) == member->valuedouble) continue;
            return false;
        }
        return true;
    };
    if (!in(*kind, {"ipconfig", "neighbors", "discovery", "cameras", "ipquery", "speedtest", "download"})) {
        const auto host = string(field(config.get(), "target"), 253);
        if (!host || !target(*host)) return {};
        request.text = *host;
    }
    if (*kind == "sitecheck") {
        request.count = 5;
        request.port = 5201;
        if (!valid_fields({"count", "timeout", "url", "lanServer", "lanPort", "seconds"}) ||
            !amount(config.get(), "count", request.count, 1, 20) ||
            !amount(config.get(), "timeout", request.timeout, 100, 5000) ||
            !amount(config.get(), "lanPort", request.port, 1, 65535) ||
            !amount(config.get(), "seconds", request.duration, 1, 30)) return {};
        if (const auto* node = field(config.get(), "url")) {
            const auto url = string(node, 2048);
            if (!url || (!url->empty() && !https_url(*url))) return {};
            request.url = *url;
        }
        if (const auto* node = field(config.get(), "lanServer")) {
            const auto host = string(node, 15);
            if (!host || (!host->empty() && !lan_target(*host))) return {};
            request.server = *host;
        }
    } else if (request.op == Op::ping) {
        if (!valid_fields({"count", "interval", "size", "timeout"}) ||
            !amount(config.get(), "count", request.count, 0, 10000) ||
            !amount(config.get(), "interval", request.interval, 200, 5000) ||
            !amount(config.get(), "timeout", request.timeout, 100, 5000) ||
            !amount(config.get(), "size", request.payload, 16, 1464)) return {};
    } else if (request.op == Op::trace) {
        request.count = 30;
        if (!valid_fields({"hops", "timeout"}) || !amount(config.get(), "hops", request.count, 1, 30) ||
            !amount(config.get(), "timeout", request.timeout, 100, 5000)) return {};
    } else if (request.op == Op::tcp) {
        if (!valid_fields({"port", "ports", "timeout"}) ||
            !amount(config.get(), "port", request.port, 1, 65535) ||
            !amount(config.get(), "timeout", request.timeout, 100, 5000)) return {};
        if (const auto* ports = field(config.get(), "ports")) {
            const auto value = string(ports, 64);
            if (!value || !explicit_ports(*value, request.ports)) return {};
        } else if (request.port && *kind == "tcp") request.ports.push_back(request.port);
        else return {};
        request.port = request.ports.front();
    } else if (request.op == Op::dns) {
        const auto type = string(field(config.get(), "dnsType"), 5);
        if (!valid_fields({"dnsType"}) || !type || !in(*type, {"A", "AAAA", "CNAME", "NS", "MX", "TXT", "PTR", "SOA", "SRV"})) return {};
        request.option = *type;
    } else if (request.op == Op::benchmark) {
        const auto mode = string(field(config.get(), "mode"), 10);
        const auto direction = string(field(config.get(), "direction"), 8);
        unsigned streams = 1;
        request.port = 5201;
        if (!valid_fields({"mode", "direction", "port", "seconds", "streams"}) || !lan_target(request.text) ||
            !mode || *mode != "iperf" || !direction ||
            !in(*direction, {"up", "down", "both"}) || !amount(config.get(), "streams", streams, 1, 1) ||
            !amount(config.get(), "port", request.port, 1, 65535) ||
            !amount(config.get(), "seconds", request.duration, 1, 30)) return {};
        request.option = *direction;
    } else if (request.op == Op::health) {
        const auto dns = string(field(config.get(), "dns"), 253);
        const auto url = string(field(config.get(), "url"), 2048);
        if (!valid_fields({"dns", "url"}) || !dns || !url ||
            (!dns->empty() && !target(*dns)) || (!url->empty() && !https_url(*url))) return {};
        request.option = *dns;
        request.url = *url;
        request.count = 5;
    } else if (request.op == Op::download) {
        const auto url = string(field(config.get(), "url"), 2048);
        request.count = 1;
        request.payload = 16;
        if (!valid_fields({"url", "mb"}) || !url || !https_url(*url) ||
            !amount(config.get(), "mb", request.payload, 1, 64)) return {};
        request.url = *url;
        request.text = url->substr(0, url->find_first_of("/?", 8));
    } else if (request.op == Op::public_ip) {
        const auto requested = string(field(config.get(), "target"), 253);
        if (!valid_fields({"lang"}) || !requested || !requested->empty()) return {};
        const auto* lang = field(config.get(), "lang");
        const auto choice = lang ? string(lang, 5) : std::optional<std::string>("en");
        if (!choice || !in(*choice, {"zh-CN","zh-TW","en","ja","ko","ru","tr","de"})) return {};
        request.option = *choice == "zh-TW" ? "zh-CN" : in(*choice, {"ko","tr"}) ? "en" : *choice;
        request.url = "https://api64.ipify.org/";
        request.text = "api64.ipify.org";
        request.count = 1;
    } else if (request.op == Op::neighbors && in(*kind, {"discovery", "cameras"})) {
        const auto* services = field(config.get(), "services");
        if (!valid_fields({"services"}) || (services && !cJSON_IsBool(services))) return {};
        request.browse = cJSON_IsTrue(services);
    } else if (!valid_fields({})) return {};
    return request;
}

}  // namespace

Decoded decode(std::string_view json) {
    if (!request_char_ok(json)) return {};
    const std::string buffer(json);
    const Json root(cJSON_ParseWithOpts(buffer.c_str(), nullptr, true), cJSON_Delete);
    if (!keys(root.get(), {"m", "a"})) return {};
    const auto method = string(field(root.get(), "m"), 24);
    const auto* args = field(root.get(), "a");
    if (!method || !cJSON_IsArray(args)) return {};
    const auto n = cJSON_GetArraySize(args);
    const auto* first = args->child;
    if (*method == "runProfessional" || *method == "startSuite") {
        const bool suite = *method == "startSuite";
        return {n == 1 ? job(first, suite) : std::nullopt, suite ? "onSuiteFailed" : "onProFailed"};
    }
    Request request{};
    if (*method == "startRoaming" || *method == "openTerminal") {
        const bool terminal = *method == "openTerminal";
        const auto failure = terminal ? "onNativeError" : "onRoamStartFailed";
        if (n != (terminal ? 4 : 2)) return {{}, failure};
        const auto host = string(first, 253);
        const auto* number = first->next;
        if (!host || !target(*host) || !cJSON_IsNumber(number)) return {{}, failure};
        request.text = *host;
        const auto value = number->valuedouble;
        if (terminal) {
            const auto kind = string(number->next, 6), user = string(number->next->next, 64);
            if (!kind || !in(*kind, {"ssh", "telnet"}) || !user ||
                (!user->empty() && (!target(*user) || user->find_first_of("%:") != user->npos)) ||
                (*kind == "telnet" && !user->empty()) || !(value >= 1 && value <= 65535) || std::floor(value) != value)
                return {{}, failure};
            request.op = Op::terminal;
            request.kind = *kind;
            request.option = *user;
            request.port = static_cast<unsigned>(value);
        } else {
            if (!roam_target(*host) || (value != 1000 && value != 2000 && value != 5000)) return {{}, failure};
            request.op = Op::roam;
            request.interval = static_cast<unsigned>(value);
        }
        return {request, nullptr};
    }
    if (*method == "exportBegin") {
        if (n != 2 || !cJSON_IsNumber(first->next)) return {};
        const auto format = string(first, 4);
        const auto size = first->next->valuedouble;
        if (!format || !(size >= 0 && size <= export_limit) || std::floor(size) != size) return {};
        if (*format == "txt") request.op = Op::export_text;
        else if (*format == "csv") request.op = Op::export_csv;
        else if (*format == "json") request.op = Op::export_json;
        else if (*format == "html") request.op = Op::export_html;
        else return {};
        request.count = static_cast<unsigned>(size);
        return {request, nullptr};
    }
    if (n == 0) {
        if (*method == "refresh") request.op = Op::refresh;
        else if (*method == "scan") request.op = Op::scan;
        else if (*method == "exportFinish") request.op = Op::export_finish;
        else if (*method == "stopRoaming") request.op = Op::stop_roam;
        else if (in(*method, {"stopProfessional", "stopSuite"})) {
            request.op = Op::cancel;
            request.suite = *method == "stopSuite";
        } else if (*method == "requestPermissions") {
            request.op = Op::settings;
            request.text = "location-settings";
        } else return {};
        return {request, nullptr};
    }
    if (n != 1) return {};
    const auto value = string(first, 1024 * 1024);
    if (!value) return {};
    request.text = *value;
    if (*method == "openSettings" && in(*value, {"wifi-settings", "location-settings", "app-settings"})) request.op = Op::settings;
    else if (*method == "applyLanguage" && in(*value, {"system", "en", "zh-CN", "zh-TW", "de", "ja", "ko", "ru", "tr"})) request.op = Op::language;
    else if (*method == "applyAppearance" && in(*value, {"system", "light", "dark"})) request.op = Op::appearance;
    else if (*method == "lookupMac" && value->size() <= 32) request.op = Op::mac;
    else if (*method == "copyText" && value->size() <= 65536) request.op = Op::copy;
    else if (*method == "exportChunk") {
        auto bytes = export_chunk(*value);
        if (!bytes) return {};
        request.op = Op::export_chunk;
        request.text = std::move(*bytes);
    }
    else return {};
    return {request, nullptr};
}

bool document_uri(std::wstring_view uri) { return uri == document; }

std::optional<std::wstring_view> resource_path(std::wstring_view uri) {
    const std::wstring_view prefix(origin);
    if (uri.substr(0, prefix.size()) != prefix || uri.size() <= prefix.size() || uri[prefix.size()] != L'/') return {};
    auto path = uri.substr(prefix.size() + 1);
    const auto query = path.find(L'?');
    if (query != path.npos) {
        const auto suffix = path.substr(query + 1);
        if (suffix.size() > 96 || suffix.substr(0, 2) != L"v=" ||
            suffix.substr(2).find_first_not_of(L"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.-_") != suffix.npos)
            return {};
        path = path.substr(0, query);
    }
    if (path.empty() || path.size() > 160 || path.front() == L'/' || path.back() == L'/' ||
        path.find(L"..") != path.npos || path.find(L"//") != path.npos ||
        path.find_first_not_of(L"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_./-") != path.npos) return {};
    return path;
}

}  // namespace wifi::bridge
