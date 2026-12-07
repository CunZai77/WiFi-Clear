#include "bridge_protocol.h"
#include "../libs/iperf/src/cjson.h"

#include <cmath>
#include <initializer_list>
#include <memory>
#include <set>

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

bool request_char_ok(std::string_view json) {
    if (json.empty() || json.size() > message_limit || json.find('\0') != json.npos) return false;
    // cJSON stores decoded strings as C strings. Reject escaped NUL before parsing
    // so names and values cannot be truncated during allowlist checks.
    for (std::size_t i = 0; i < json.size(); ++i)
        if (json[i] == '\\' && ++i < json.size() && json.substr(i, 5) == "u0000") return false;
    return true;
}

std::optional<Request> job(const cJSON* argument, bool suite) {
    const auto input = string(argument, 4096);
    if (!input || !request_char_ok(*input)) return {};
    const Json config(cJSON_ParseWithOpts(input->c_str(), nullptr, true), cJSON_Delete);
    if (!keys(config.get(), {"kind", "target", "timeout", "count", "interval", "size", "port", "ports", "dnsType", "hops",
                              "mode", "direction", "seconds", "streams", "ipProvider", "user", "fingerprint", "password"})) return {};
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
    else if (*kind == "neighbors") request.op = Op::neighbors;
    else if (*kind == "speed" || *kind == "speedtest") request.op = Op::benchmark;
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
    if (request.op != Op::ip && request.op != Op::neighbors) {
        const auto host = string(field(config.get(), "target"), 253);
        if (!host || !target(*host)) return {};
        request.text = *host;
    }
    if (*kind == "sitecheck") {
        request.count = 5;
        if (!valid_fields({"count", "timeout"}) ||
            !amount(config.get(), "count", request.count, 1, 20) ||
            !amount(config.get(), "timeout", request.timeout, 100, 5000)) return {};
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
            const auto value = string(ports, 5);
            if (!value || value->empty() || value->find_first_not_of("0123456789") != value->npos) return {};
            request.port = static_cast<unsigned>(std::stoul(*value));
        }
        if (!request.port || request.port > 65535) return {};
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
    if (n == 0) {
        if (*method == "refresh") request.op = Op::refresh;
        else if (*method == "scan") request.op = Op::scan;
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
    else if (*method == "share") request.op = Op::export_text;
    else if (*method == "exportCSV") request.op = Op::export_csv;
    else if (*method == "exportProject") request.op = Op::export_json;
    else if (*method == "exportFieldReport") request.op = Op::export_html;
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
