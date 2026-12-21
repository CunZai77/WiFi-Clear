#include "bridge_backend.h"
#include "version.h"

#include "../libs/iperf/src/cjson.h"
#include <iphlpapi.h>
#include <winhttp.h>
#include <chrono>
#include <cwctype>
#include <deque>
#include <mutex>
#include <thread>
#include <utility>

namespace wifi::bridge {
namespace {

using Json = std::unique_ptr<cJSON, decltype(&cJSON_Delete)>;
Json object() { return Json(cJSON_CreateObject(), cJSON_Delete); }
Json array() { return Json(cJSON_CreateArray(), cJSON_Delete); }
void put(cJSON* obj, const char* k, const std::string& v) { cJSON_AddStringToObject(obj, k, v.c_str()); }
void put(cJSON* obj, const char* k, const std::wstring& v) { put(obj, k, utf8(v)); }
void put(cJSON* obj, const char* k, const char* v) { cJSON_AddStringToObject(obj, k, v); }
void num(cJSON* obj, const char* k, double v) { cJSON_AddNumberToObject(obj, k, v); }
void yes(cJSON* obj, const char* k, bool v) { cJSON_AddBoolToObject(obj, k, v); }
void add(cJSON* obj, const char* k, Json v) {
    if (cJSON_AddItemToObject(obj, k, v.get())) v.release();
}
void row(cJSON* rows, Json value) {
    if (cJSON_AddItemToArray(rows, value.get())) value.release();
}
std::string print(const cJSON* data) {
    std::unique_ptr<char, decltype(&cJSON_free)> json(cJSON_PrintUnformatted(data), cJSON_free);
    return json ? json.get() : "{}";
}
std::string envelope(const char* name, Json data) {
    auto payload = object();
    put(payload.get(), "event", name);
    add(payload.get(), "data", std::move(data));
    return print(payload.get());
}
Json strings(const std::vector<std::wstring>& values) {
    auto result = array();
    for (const auto& value : values) row(result.get(), Json(cJSON_CreateString(utf8(value).c_str()), cJSON_Delete));
    return result;
}

std::uint64_t time_now() {
    return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::system_clock::now().time_since_epoch()).count();
}

std::wstring first_address(const std::wstring& addresses) {
    return addresses.substr(0, addresses.find(L','));
}

std::wstring lower_mac(std::wstring mac) {
    for (auto& ch : mac) ch = std::towlower(ch);
    return mac;
}

void identity(cJSON* obj, const std::wstring& address) {
    const auto match = lookup_vendor(address);
    const auto kind = match.kind == MacKind::local ? "local" : match.kind == MacKind::multicast ? "multicast" : "global";
    if (address.size() == 17) {
        auto oui = address.substr(0, 8);
        std::replace(oui.begin(), oui.end(), L':', L'-');
        put(obj, "oui", oui);
    }
    put(obj, "addressKind", kind);
    if (!match.prefix.empty()) {
        put(obj, "registryPrefix", match.prefix);
        put(obj, "registry", match.prefix.size() == 9 ? "MA-S" : match.prefix.size() == 7 ? "MA-M" : "MA-L");
    }
    if (!match.name.empty()) put(obj, "manufacturer", match.name);
}

void standard(cJSON* out, DOT11_PHY_TYPE phy) {
    switch (static_cast<unsigned>(phy)) {
        case 7: num(out, "standard", 4); break;  // HT
        case 8: num(out, "standard", 5); break;  // VHT
        case 10: num(out, "standard", 6); break; // HE
        case 11: num(out, "standard", 8); break; // EHT
        default: break;
    }
}

std::string serialize_snapshot(const Snapshot& snapshot, bool scanning) {
    auto result = object(), adapter = object(), current = object(), nets = array(), status = object();
    const bool present = snapshot.selected >= 0 && static_cast<std::size_t>(snapshot.selected) < snapshot.adapters.size();
    const bool denied = snapshot.interface_error == ERROR_ACCESS_DENIED;
    const bool permission = !denied && snapshot.connection_error != ERROR_ACCESS_DENIED && snapshot.network_error != ERROR_ACCESS_DENIED &&
        snapshot.bss_error != ERROR_ACCESS_DENIED && snapshot.scan_error != ERROR_ACCESS_DENIED &&
        snapshot.scan_subscription_error != ERROR_ACCESS_DENIED;
    const bool radio = snapshot.no_radio || snapshot.scan_error == radio_off || snapshot.bss_error == radio_off;
    put(result.get(), "platform", "windows");
    yes(result.get(), "permission", permission);
    yes(result.get(), "wifiEnabled", present && !radio);
    yes(result.get(), "locationEnabled", permission);
    yes(adapter.get(), "present", present);
    if (present) {
        const auto& selected = snapshot.adapters[snapshot.selected];
        put(adapter.get(), "name", selected.name);
        put(adapter.get(), "description", selected.name);
        put(adapter.get(), "state", radio ? "radio-off" : snapshot.connection ? "connected" : "disconnected");
    }
    add(result.get(), "adapter", std::move(adapter));
    put(result.get(), "scanState", scanning ? "scanning" :
        snapshot.scan == Scan::failed || snapshot.scan == Scan::unconfirmed ? "failed" : "idle");
    put(status.get(), "status", snapshot.scan == Scan::complete ? "complete" : snapshot.scan == Scan::failed ? "failed" :
        snapshot.scan == Scan::unconfirmed ? "unconfirmed" : "cache");
    num(status.get(), "interfaceError", snapshot.interface_error);
    num(status.get(), "connectionError", snapshot.connection_error);
    num(status.get(), "networkError", snapshot.network_error);
    num(status.get(), "bssError", snapshot.bss_error);
    num(status.get(), "requestError", snapshot.scan_error);
    num(status.get(), "subscriptionError", snapshot.scan_subscription_error);
    num(status.get(), "waitError", snapshot.scan_wait_error);
    num(status.get(), "reason", snapshot.scan_reason);
    num(status.get(), "observationsSinceRequest", snapshot.scan_observations);
    if (!snapshot.access_points.empty()) put(status.get(), "freshness",
        !snapshot.scan_observations ? "cache" : snapshot.scan_observations == snapshot.access_points.size() ? "fresh" : "mixed");
    add(result.get(), "windowsScan", std::move(status));
    if (snapshot.scan == Scan::unconfirmed) put(result.get(), "message", "Windows did not confirm scan completion. Showing available observations.");
    else if (snapshot.scan == Scan::failed) put(result.get(), "message", "Windows reported a scan failure. Showing available observations.");
    else if (snapshot.interface_error && permission) put(result.get(), "message", "Windows WLAN is unavailable.");
    else if (snapshot.bss_error && permission && !radio) put(result.get(), "message", "Windows could not refresh nearby observations.");
    else put(result.get(), "message", "");
    num(result.get(), "sampleTime", static_cast<double>(time_now()));
    for (std::size_t i = 0; permission && i < std::min<std::size_t>(snapshot.access_points.size(), 1024); ++i) {
        const auto& access = snapshot.access_points[i];
        auto ap = object();
        put(ap.get(), "ssid", access.ssid);
        put(ap.get(), "bssid", lower_mac(access.measurement.bssid));
        num(ap.get(), "rssi", access.measurement.rssi);
        if (access.measurement.channel.khz > 0) num(ap.get(), "frequency", access.measurement.channel.khz / 1000.0);
        if (access.measurement.channel.number) num(ap.get(), "channel", access.measurement.channel.number);
        if (access.age_ms) num(ap.get(), "ageMs", static_cast<double>(*access.age_ms));
        yes(ap.get(), "observedSinceRequest", access.observed_since_request);
        yes(ap.get(), "privacy", access.privacy);
        yes(ap.get(), "securityKnown", !access.privacy);
        put(ap.get(), "capabilities", access.privacy ? "[WINDOWS-PROTECTED-UNKNOWN]" : "[ESS]");
        put(ap.get(), "iesStatus", "missing");
        put(ap.get(), "phy", phy_name(access.phy));
        standard(ap.get(), access.phy);
        identity(ap.get(), access.measurement.bssid);
        row(nets.get(), std::move(ap));
    }
    add(result.get(), "networks", std::move(nets));
    const bool associated = present && (snapshot.adapters[snapshot.selected].state == wlan_interface_state_connected ||
                                         snapshot.adapters[snapshot.selected].state == wlan_interface_state_ad_hoc_network_formed);
    yes(current.get(), "connected", associated || snapshot.connection.has_value());
    if (!snapshot.ipv4.empty()) put(current.get(), "ip", first_address(snapshot.ipv4));
    if (!snapshot.gateways.empty()) put(current.get(), "gateway", first_address(snapshot.gateways));
    if (!snapshot.dns_servers.empty()) add(current.get(), "dns", strings(snapshot.dns_servers));
    if (permission && snapshot.connection) {
        const auto& link = *snapshot.connection;
        put(current.get(), "ssid", link.ssid);
        put(current.get(), "bssid", lower_mac(link.bssid));
        identity(current.get(), link.bssid);
        put(current.get(), "phy", phy_name(link.phy));
        standard(current.get(), link.phy);
        if (present) put(current.get(), "deviceModel", snapshot.adapters[snapshot.selected].name);
        put(current.get(), "security", security_name(link.auth, link.cipher, link.secured));
        put(current.get(), "auth", security_name(link.auth, link.cipher, link.secured));
        num(current.get(), "quality", link.quality);
        if (link.rssi) num(current.get(), "rssi", *link.rssi);
        if (link.channel) num(current.get(), "channel", link.channel);
        if (link.rx_kbps) {
            num(current.get(), "rxSpeed", link.rx_kbps / 1000.0);
            num(current.get(), "linkSpeed", link.rx_kbps / 1000.0);
        }
        if (link.tx_kbps) num(current.get(), "txSpeed", link.tx_kbps / 1000.0);
        const auto ap = std::find_if(snapshot.access_points.begin(), snapshot.access_points.end(), [&](const auto& access) {
            return access.measurement.bssid == link.bssid && (!link.channel || static_cast<unsigned>(access.measurement.channel.number) == link.channel);
        });
        if (ap != snapshot.access_points.end() && ap->measurement.channel.khz > 0)
            num(current.get(), "frequency", ap->measurement.channel.khz / 1000.0);
    }
    add(result.get(), "connection", std::move(current));
    return envelope("onNativeData", std::move(result));
}

constexpr std::pair<std::string_view, DnsType> dns_types[] = {
    {"A", DnsType::a}, {"AAAA", DnsType::aaaa}, {"CNAME", DnsType::cname}, {"NS", DnsType::ns},
    {"MX", DnsType::mx}, {"TXT", DnsType::txt}, {"PTR", DnsType::ptr}, {"SOA", DnsType::soa}, {"SRV", DnsType::srv}
};

using Emit = std::function<void(Json)>;

DWORD roam(const Request& request, const std::atomic_bool& stop, const Emit& sample, const Emit& probe) {
    using Clock = std::chrono::steady_clock;
    using namespace std::chrono_literals;
    const auto initial = read_wifi({}, false);
    const auto source = parse_ipv4(first_address(initial.ipv4));
    if (initial.selected < 0 || !source) return ERROR_NETWORK_UNREACHABLE;
    const auto adapter = initial.adapters[initial.selected].id;
    const auto start = Clock::now(), end = start + 10min;
    const auto elapsed = [&] { return std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now() - start).count(); };
    std::atomic_bool connected{initial.connection.has_value()};
    const auto target = wide(request.text);
    auto probes = std::async(std::launch::async, [&] {
        auto next = start;
        while (!stop && Clock::now() < end) {
            const auto sent_at = elapsed();
            auto item = object();
            num(item.get(), "t", static_cast<double>(sent_at));
            if (!connected) {
                yes(item.get(), "sent", false);
                put(item.get(), "status", "no_wifi");
            } else {
                Probe result{};
                const auto error = ping(target, request.interval, 750, 1, stop,
                    [&](const Probe& answer) { result = answer; }, 32, source);
                yes(item.get(), "sent", result.sent);
                put(item.get(), "status", error ? "error" : result.status == IP_SUCCESS ? "ok" :
                    result.status == IP_REQ_TIMED_OUT ? "timeout" : "error");
                if (result.rtt_ms) num(item.get(), "rtt", *result.rtt_ms);
            }
            num(item.get(), "end", static_cast<double>(elapsed()));
            if (!stop) probe(std::move(item));
            next = std::max(next + std::chrono::milliseconds(request.interval), Clock::now() + 50ms);
            while (!stop && Clock::now() < next && Clock::now() < end)
                std::this_thread::sleep_for(50ms);
        }
    });
    while (!stop && Clock::now() < end) {
        const auto data = read_wifi(adapter, false, true);
        connected = data.selected >= 0 && IsEqualGUID(data.adapters[data.selected].id, adapter) && data.connection.has_value();
        auto item = object();
        num(item.get(), "t", static_cast<double>(elapsed()));
        yes(item.get(), "connected", connected);
        if (connected) {
            const auto& link = *data.connection;
            put(item.get(), "ssid", link.ssid);
            put(item.get(), "bssid", link.bssid);
            if (link.rssi) num(item.get(), "rssi", *link.rssi);
            if (link.rx_kbps) num(item.get(), "linkSpeed", link.rx_kbps / 1000.0);
            const auto ap = std::find_if(initial.access_points.begin(), initial.access_points.end(),
                [&](const auto& entry) { return entry.measurement.bssid == link.bssid; });
            if (ap != initial.access_points.end()) num(item.get(), "frequency", ap->measurement.channel.khz / 1000.0);
        }
        if (!stop) sample(std::move(item));
        std::this_thread::sleep_for(250ms);
    }
    probes.get();
    return stop ? ERROR_CANCELLED : ERROR_SUCCESS;
}

DWORD web_stage(const Request& request, const char* stage, std::size_t limit, const std::atomic_bool& stop,
                const Emit& emit) {
    auto data = object();
    put(data.get(), "stage", stage);
    if (request.url.empty()) {
        put(data.get(), "status", "skip");
        if (!stop) emit(std::move(data));
        return ERROR_SUCCESS;
    }
    const bool address = request.op == Op::public_ip;
    const auto result = https_get(wide(request.url), limit, address ? HttpsBody::address : HttpsBody::transfer, stop);
    const bool download = limit && !address;
    const bool partial = download && result.bytes && result.error;
    put(data.get(), "status", partial ? "partial" : result.error ? "error" : "ok");
    put(data.get(), "source", address ? "ipify" : request.url.substr(0, request.url.find_first_of("/?", 8)));
    num(data.get(), "code", result.status);
    if (result.error) num(data.get(), "nativeCode", result.error);
    if (result.error == ERROR_WINHTTP_REDIRECT_FAILED) yes(data.get(), "redirectRefused", true);
    if (address && !result.error) {
        put(data.get(), "ip", result.body);
        // Split tunnelling may select a different exit for the second service.
        const auto url = L"https://ipwho.is/" + wide(result.body) + L"?lang=" + wide(request.option) +
            L"&fields=success,ip,country,region,city,connection.isp";
        const auto geo = https_get(url, 4097, HttpsBody::location, stop);
        if (!geo.error) {
            if (const auto match = https_policy::location(result.body, geo.body)) {
                put(data.get(), "provider", "ipwho.is");
                put(data.get(), "country", match->country);
                put(data.get(), "region", match->region);
                put(data.get(), "city", match->city);
                put(data.get(), "isp", match->isp);
            }
        }
    } else if (!result.error || partial) {
        num(data.get(), "ms", result.seconds * 1000);
        num(data.get(), "bytes", result.bytes);
        if (download) {
            yes(data.get(), "capped", result.bytes == limit);
            if (result.mbps) num(data.get(), "mbps", *result.mbps);
        }
    }
    if (!stop) emit(std::move(data));
    return result.error;
}

DWORD run(const Request& request, const std::wstring& executable, const std::atomic_bool& stop, const Emit& emit) {
    const auto host = wide(request.text);
    if (request.op == Op::download) return web_stage(request, "down", request.payload * 1024 * 1024, stop, emit);
    if (request.op == Op::public_ip) return web_stage(request, "ipquery", 128, stop, emit);
    if (request.op == Op::ping || request.op == Op::trace || request.op == Op::health) {
        const bool site = request.kind == "sitecheck";
        const bool health = request.op == Op::health;
        bool received = false;
        const auto sink = [&](const Probe& sample) {
            auto data = object();
            const bool trace_job = request.op == Op::trace;
            num(data.get(), trace_job ? "ttl" : "index", sample.sequence);
            if (site) put(data.get(), "stage", "ping");
            if (health) put(data.get(), "stage", "gateway");
            received = received || sample.status == IP_SUCCESS;
            num(data.get(), "time", static_cast<double>(sample.time_ms));
            num(data.get(), "code", sample.status);
            yes(data.get(), "sent", sample.sent);
            if (sample.rtt_ms) num(data.get(), "ms", *sample.rtt_ms);
            if (!sample.address.empty()) put(data.get(), "ip", sample.address);
            put(data.get(), "status", sample.status == IP_SUCCESS ? trace_job ? "reached" : "ok" :
                sample.status == IP_REQ_TIMED_OUT ? "timeout" : sample.status == IP_TTL_EXPIRED_TRANSIT ? "hop" : "error");
            emit(std::move(data));
        };
        auto status = request.op == Op::trace ? trace(host, request.count, request.timeout, stop, sink) :
            ping(host, request.interval, request.timeout, request.count, stop, sink, request.payload);
        if ((!site && !health) || stop) return stop ? ERROR_CANCELLED : status;
        if (!received && !status) status = IP_REQ_TIMED_OUT;
        if (health) {
            DWORD dns_error = 0;
            auto data = object();
            put(data.get(), "stage", "dns");
            if (request.option.empty()) put(data.get(), "status", "skip");
            else {
                int lookup = 0;
                const auto answers = resolve_host(wide(request.option), lookup);
                dns_error = lookup ? static_cast<DWORD>(lookup) : answers.empty() ? ERROR_NOT_FOUND : ERROR_SUCCESS;
                put(data.get(), "status", dns_error ? "error" : "ok");
                put(data.get(), "detail", dns_error ? "Windows DNS status " + std::to_string(dns_error) : utf8(answers.front()));
            }
            if (!stop) emit(std::move(data));
            if (!status) status = dns_error;
        }
        if (!stop) {
            const auto web_error = web_stage(request, "web", 0, stop, emit);
            if (!status) status = web_error;
            if (site && !stop) {
                auto item = object();
                put(item.get(), "stage", "speed");
                if (request.server.empty()) put(item.get(), "status", "skip");
                else {
                    put(item.get(), "server", request.server);
                    if (executable.empty()) {
                        put(item.get(), "status", "error");
                        put(item.get(), "detail", "The verified MSYS2 iPerf3 client is unavailable.");
                        if (!status) status = ERROR_FILE_NOT_FOUND;
                    } else {
                        const auto speed = benchmark(executable, wide(request.server), request.port, request.duration, true, stop);
                        put(item.get(), "status", speed.error ? "error" : "ok");
                        num(item.get(), "code", speed.error);
                        if (speed.mbps) num(item.get(), "mbps", *speed.mbps);
                        if (speed.bytes) num(item.get(), "bytes", *speed.bytes);
                        if (speed.seconds) num(item.get(), "ms", *speed.seconds * 1000);
                        if (speed.error) {
                            put(item.get(), "detail", benchmark_failure_name(speed.failure));
                            if (!status) status = speed.error;
                        }
                    }
                }
                emit(std::move(item));
            }
        }
        return stop ? ERROR_CANCELLED : status;
    }
    if (request.op == Op::benchmark) {
        for (const std::string direction : {"up", "down"}) {
            if (request.option != direction && request.option != "both") continue;
            auto started = object();
            put(started.get(), "stage", direction);
            put(started.get(), "status", "running");
            emit(std::move(started));
            const bool reverse = direction == "down";
            const auto measured = benchmark(executable, host, request.port, request.duration, reverse, stop);
            auto data = object(), raw = object(), end = object(), sum = object(), intervals = array();
            put(data.get(), "stage", direction);
            put(data.get(), "status", measured.error ? "error" : "ok");
            put(data.get(), "target", request.text);
            put(data.get(), "protocol", "iPerf3 TCP");
            num(data.get(), "code", measured.error);
            if (measured.error) {
                num(data.get(), "exitCode", measured.exit_code);
                put(raw.get(), "error", std::string("iPerf3 ") + benchmark_failure_name(measured.failure) +
                    " (Windows status " + std::to_string(measured.error) + ", exit " + std::to_string(measured.exit_code) + ")");
            }
            if (measured.mbps) num(sum.get(), "bits_per_second", *measured.mbps * 1e6);
            if (measured.bytes) num(sum.get(), "bytes", *measured.bytes);
            if (measured.seconds) num(sum.get(), "seconds", *measured.seconds);
            if (measured.retransmits) num(sum.get(), "retransmits", *measured.retransmits);
            for (const auto& [time, rate] : measured.intervals) {
                auto interval = object(), sample = object();
                num(sample.get(), "end", time);
                num(sample.get(), "bits_per_second", rate * 1e6);
                add(interval.get(), "sum", std::move(sample));
                row(intervals.get(), std::move(interval));
            }
            add(end.get(), reverse ? "sum_received" : "sum_sent", std::move(sum));
            add(raw.get(), "end", std::move(end));
            add(raw.get(), "intervals", std::move(intervals));
            add(data.get(), "raw", std::move(raw));
            emit(std::move(data));
            if (measured.error) return measured.error;
        }
        return ERROR_SUCCESS;
    }
    auto data = object();
    DWORD code = ERROR_SUCCESS;
    if (request.op == Op::tcp) {
        int error = 0;
        const auto endpoints = resolve_host(host, error);
        if (endpoints.empty()) return error ? static_cast<DWORD>(error) : ERROR_NOT_FOUND;
        for (const auto port : request.ports) {
            if (stop) return ERROR_CANCELLED;
            const auto value = check_tcp(endpoints.front(), port, request.timeout, stop);
            auto probe = object();
            num(probe.get(), "port", port);
            put(probe.get(), "ip", value.address);
            num(probe.get(), "code", value.error);
            if (value.elapsed_ms) num(probe.get(), "ms", *value.elapsed_ms);
            put(probe.get(), "status", !value.error ? "open" : value.error == WSAECONNREFUSED ? "closed" :
                value.error == WSAETIMEDOUT ? "timeout" : "error");
            if (!stop) emit(std::move(probe));
        }
        return stop ? ERROR_CANCELLED : ERROR_SUCCESS;
    } else if (request.op == Op::dns) {
        const auto type = std::find_if(std::begin(dns_types), std::end(dns_types), [&](const auto& item) { return item.first == request.option; });
        if (type == std::end(dns_types)) return ERROR_INVALID_PARAMETER;
        const auto value = query_dns(host, type->second);
        code = value.error;
        auto records = array();
        for (const auto& entry : value.records) {
            auto record = object();
            put(record.get(), "name", entry.name);
            put(record.get(), "value", entry.data);
            num(record.get(), "type", entry.type);
            num(record.get(), "ttl", entry.ttl);
            row(records.get(), std::move(record));
        }
        add(data.get(), "records", std::move(records));
    } else if (request.op == Op::route) {
        const auto value = read_route(host);
        code = value.error;
        put(data.get(), "ip", value.target);
        put(data.get(), "source", value.source);
        put(data.get(), "nextHop", value.next_hop);
        put(data.get(), "prefix", value.destination_prefix);
        num(data.get(), "interfaceIndex", value.interface_index);
        yes(data.get(), "onLink", value.on_link);
    } else if (request.op == Op::ip) {
        const auto value = read_ip_configuration();
        code = value.error;
        auto entries = array();
        for (const auto& adapter : value.interfaces) {
            auto entry = object();
            num(entry.get(), "index", adapter.index);
            put(entry.get(), "name", adapter.name);
            yes(entry.get(), "up", adapter.up);
            add(entry.get(), "addresses", strings(adapter.addresses));
            add(entry.get(), "gateways", strings(adapter.gateways));
            add(entry.get(), "dns", strings(adapter.dns_servers));
            row(entries.get(), std::move(entry));
        }
        add(data.get(), "interfaces", std::move(entries));
    } else if (request.op == Op::neighbors) {
        const auto value = read_neighbors();
        code = value.error;
        const bool inventory = request.kind != "neighbors";
        auto entries = array();
        for (std::size_t i = 0; i < std::min<std::size_t>(value.rows.size(), 512); ++i) {
            const auto& neighbor = value.rows[i];
            if (stop) return ERROR_CANCELLED;
            auto entry = object();
            num(entry.get(), "interfaceIndex", neighbor.interface_index);
            put(entry.get(), "ip", neighbor.address);
            put(entry.get(), "mac", neighbor.mac);
            put(entry.get(), "vendor", lookup_vendor(neighbor.mac).name);
            num(entry.get(), "state", neighbor.state);
            yes(entry.get(), "router", neighbor.is_router);
            if (inventory) {
                yes(entry.get(), "observed", true);
                put(entry.get(), "source", "Windows neighbor cache");
            }
            row(entries.get(), std::move(entry));
        }
        add(data.get(), "neighbors", std::move(entries));
        if (request.browse && !stop) {
            if (!code) emit(std::move(data));
            data = object();
            const auto services = browse_local_services(stop);
            auto advertised = array();
            for (const auto& service : services.rows) {
                auto item = object();
                put(item.get(), "label", service.label);
                put(item.get(), "address", service.address);
                put(item.get(), "protocol", service.protocol);
                row(advertised.get(), std::move(item));
            }
            num(data.get(), "interfaceIndex", services.interface_index);
            num(data.get(), "mdnsCode", services.mdns_error);
            num(data.get(), "ssdpCode", services.ssdp_error);
            add(data.get(), "services", std::move(advertised));
            if (!code && services.mdns_error && services.ssdp_error) code = services.mdns_error;
        }
    }
    put(data.get(), "status", code ? "error" : "ok");
    num(data.get(), "code", code);
    if (!stop) emit(std::move(data));
    return stop ? ERROR_CANCELLED : code;
}

Json state_data(bool dark, const std::string& languages, const std::string& chosen) {
    auto obj = object();
    yes(obj.get(), "dark", dark);
    put(obj.get(), "languages", languages);
    if (!chosen.empty()) put(obj.get(), "language", chosen);
    put(obj.get(), "version", WIFI_CLEAR_VERSION);
    put(obj.get(), "os", "Windows");
    return obj;
}

}  // namespace

std::string utf8(std::wstring_view value) {
    if (value.empty() || value.size() > message_limit) return {};
    const int length = static_cast<int>(value.size());
    const int bytes = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, value.data(), length, nullptr, 0, nullptr, nullptr);
    if (!bytes || static_cast<std::size_t>(bytes) > message_limit) return {};
    std::string encoded(bytes, '\0');
    if (!WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, value.data(), length, encoded.data(), bytes, nullptr, nullptr)) return {};
    return encoded;
}

std::wstring wide(std::string_view value) {
    if (value.empty() || value.size() > message_limit) return {};
    const int length = static_cast<int>(value.size());
    const int chars = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), length, nullptr, 0);
    if (!chars) return {};
    std::wstring decoded(chars, L'\0');
    if (!MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value.data(), length, decoded.data(), chars)) return {};
    return decoded;
}

std::string event(const char* name, const std::string& text) {
    return envelope(name, Json(cJSON_CreateString(text.c_str()), cJSON_Delete));
}
std::string state_json(bool dark, const std::string& languages, const std::string& chosen) {
    return print(state_data(dark, languages, chosen).get());
}
std::string state_event(bool dark, const std::string& languages, const std::string& chosen) {
    return envelope("state", state_data(dark, languages, chosen));
}

struct Backend::Job {
    explicit Job(Request config, std::uint64_t sequence) : request(std::move(config)), id("win-" + std::to_string(sequence)) {}
    Request request;
    std::string id;
    std::atomic_bool stop{false};
    std::mutex mutex;
    std::deque<std::string> pending;
    bool done{};

    std::string encode(const char* type, Json data) const {
        put(data.get(), "type", type);
        put(data.get(), "id", id);
        put(data.get(), "kind", request.kind);
        return envelope(request.op == Op::roam ? "onRoamEvent" : request.suite ? "onSuiteEvent" : "onProEvent", std::move(data));
    }
    void push(const char* type, Json data, bool finished = false) {
        auto encoded = encode(type, std::move(data));
        std::lock_guard lock(mutex);
        if (pending.size() == 640) pending.pop_front();
        pending.push_back(std::move(encoded));
        done = finished;
    }
};

Backend::~Backend() { stop(); }

void Backend::refresh(bool scan, const Send& send) {
    if (suspended_) return;
    if (snapshot_.valid()) {
        if (scan && send) {
            if (scanning_ || scan_queued_)
                send(event("onScanProgress", scanning_ ? "running" : "queued"));
            else {
                scan_queued_ = true;
                send(event("onScanProgress", "queued"));
            }
        }
        return;
    }
    const auto now = GetTickCount64();
    if (!scan && now < next_read_) return;
    next_read_ = now + 800;
    try {
        std::packaged_task<Snapshot()> work([scan] { return read_wifi({}, scan); });
        auto result = work.get_future();
        std::thread(std::move(work)).detach();
        snapshot_ = std::move(result);
        scanning_ = scan;
        if (scan && send) {
            if (last_snapshot_) send(serialize_snapshot(*last_snapshot_, true));
            send(event("onScanProgress", "running"));
        }
    } catch (const std::exception&) {
        if (send && scan) send(event("onScanProgress", "failed"));
    }
}

void Backend::start(const Request& request, const std::wstring& executable, const Send& send) {
    const auto reject = [&](const std::string& reason) {
        send(event(request.op == Op::roam ? "onRoamStartFailed" : request.suite ? "onSuiteFailed" : "onProFailed", reason));
        send(event("onNativeError", reason));
    };
    if (job_ || suspended_) { reject("A diagnostic is already active or the window is minimized."); return; }
    if (request.op == Op::benchmark && executable.empty()) {
        reject("Verified iPerf3 3.22.1-1 was not selected. Install it from the official MSYS2 package repository.");
        return;
    }
    try {
        auto job = std::make_shared<Job>(request, ++sequence_);
        auto payload = object();
        put(payload.get(), "target", request.op == Op::public_ip ? "" : request.text);
        num(payload.get(), "total", request.op == Op::tcp ? request.ports.size() : request.count);
        if (request.op == Op::roam) {
            num(payload.get(), "interval", request.interval);
            const auto wall = std::chrono::system_clock::now().time_since_epoch();
            num(payload.get(), "wallTime", std::chrono::duration<double, std::milli>(wall).count());
        }
        const auto started = job->encode("start", std::move(payload));
        std::thread([job, executable] {
            DWORD result = ERROR_GEN_FAILURE;
            try {
                if (job->request.op == Op::roam) result = roam(job->request, job->stop,
                    [&](Json data) { job->push("sample", std::move(data)); },
                    [&](Json data) { job->push("probe", std::move(data)); });
                else result = run(job->request, executable, job->stop, [&](Json data) {
                    if (!job->stop) job->push("row", std::move(data));
                });
            } catch (const std::exception&) {
                // Deliver the failure as the final event.
            }
            auto done = object();
            yes(done.get(), "completed", result == ERROR_SUCCESS);
            yes(done.get(), "error", result && result != ERROR_CANCELLED);
            num(done.get(), "code", result);
            put(done.get(), "reason", !result ? "Completed" : result == ERROR_CANCELLED ? "Stopped" :
                "Windows status " + std::to_string(result));
            job->push(job->request.op == Op::roam ? "stop" : "done", std::move(done), true);
        }).detach();
        job_ = std::move(job);
        send(started);
    } catch (const std::exception&) {
        reject("Windows could not start the diagnostic.");
    }
}

void Backend::tick(const Send& send) {
    using namespace std::chrono_literals;
    if (snapshot_.valid() && snapshot_.wait_for(0ms) == std::future_status::ready) {
        try {
            auto data = snapshot_.get();
            const bool same_adapter = data.selected >= 0 && last_snapshot_ && last_snapshot_->selected >= 0 &&
                IsEqualGUID(data.adapters[data.selected].id, last_snapshot_->adapters[last_snapshot_->selected].id);
            if (same_adapter) {
                if (!scanning_) data.scan_start_filetime = last_snapshot_->scan_start_filetime;
                if (data.bss_error && data.bss_error != ERROR_ACCESS_DENIED && data.bss_error != radio_off && !data.no_radio)
                    data.access_points = last_snapshot_->access_points;
                if (data.bss_error && data.scan == Scan::complete) data.scan = Scan::unconfirmed;
                FILETIME clock{};
                GetSystemTimeAsFileTime(&clock);
                const auto now = (std::uint64_t(clock.dwHighDateTime) << 32) | clock.dwLowDateTime;
                data.scan_observations = 0;
                for (auto& point : data.access_points) {
                    if (point.host_timestamp && point.host_timestamp <= now)
                        point.age_ms = (now - point.host_timestamp) / 10000;
                    point.observed_since_request = point.host_timestamp && data.scan_start_filetime &&
                        !data.scan_error && point.host_timestamp >= data.scan_start_filetime;
                    data.scan_observations += point.observed_since_request;
                }
            }
            if (!suspended_) send(serialize_snapshot(data, false));
            last_snapshot_ = std::move(data);
        } catch (const std::exception&) {
            if (last_snapshot_ && !suspended_) send(serialize_snapshot(*last_snapshot_, false));
            if (!suspended_) send(event("onScanProgress", "failed"));
        }
        scanning_ = false;
        if (std::exchange(scan_queued_, false)) refresh(true, send);
    }
    if (!job_) return;
    std::deque<std::string> rows;
    bool done;
    {
        std::lock_guard lock(job_->mutex);
        rows.swap(job_->pending);
        done = job_->done;
    }
    for (const auto& line : rows) send(line);
    if (done) job_.reset();
}

void Backend::stop(std::optional<bool> suite) {
    if (job_ && (!suite || (job_->request.op != Op::roam && *suite == job_->request.suite))) job_->stop = true;
}

void Backend::stop_roam() {
    if (job_ && job_->request.op == Op::roam) job_->stop = true;
}

void Backend::suspend(bool value) {
    if (suspended_ == value) return;
    suspended_ = value;
    if (value) stop();
    else refresh(false);
}

void Backend::mac(const std::string& address, const Send& send) {
    const auto match = lookup_vendor(wide(address));
    if (match.kind == MacKind::invalid) { send(event("onNativeError", "Enter a valid MAC or OUI prefix.")); return; }
    auto data = object();
    std::wstring digits, normalized;
    for (const auto ch : wide(address))
        if (ch != L':' && ch != L'-' && ch != L'.') digits += std::towupper(ch);
    for (std::size_t i = 0; i < digits.size(); i += 2) {
        if (i) normalized += L':';
        normalized += digits.substr(i, 2);
    }
    put(data.get(), "mac", normalized);
    identity(data.get(), normalized);
    send(envelope("onMacResult", std::move(data)));
}

}  // namespace wifi::bridge
