#include "bridge_backend.h"

#include "../libs/iperf/src/cjson.h"
#include <iphlpapi.h>
#include <chrono>
#include <cwctype>
#include <deque>
#include <mutex>
#include <thread>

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
    add(result.get(), "windowsScan", std::move(status));
    if (snapshot.scan == Scan::unconfirmed) put(result.get(), "message", "Windows did not confirm scan completion. Showing available observations.");
    else if (snapshot.scan == Scan::failed) put(result.get(), "message", "Windows reported a scan failure. Showing available observations.");
    else if (snapshot.interface_error && permission) put(result.get(), "message", "Windows WLAN is unavailable.");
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

DWORD run(const Request& request, const std::wstring& executable, const std::atomic_bool& stop, const Emit& emit) {
    const auto host = wide(request.text);
    if (request.op == Op::ping || request.op == Op::trace) {
        const bool site = request.kind == "sitecheck";
        const auto sink = [&](const Probe& sample) {
            auto data = object();
            const bool trace_job = request.op == Op::trace;
            num(data.get(), trace_job ? "ttl" : "index", sample.sequence);
            if (site) put(data.get(), "stage", "ping");
            num(data.get(), "time", static_cast<double>(sample.time_ms));
            num(data.get(), "code", sample.status);
            yes(data.get(), "sent", sample.sent);
            if (sample.rtt_ms) num(data.get(), "ms", *sample.rtt_ms);
            if (!sample.address.empty()) put(data.get(), "ip", sample.address);
            put(data.get(), "status", sample.status == IP_SUCCESS ? trace_job ? "reached" : "ok" :
                sample.status == IP_REQ_TIMED_OUT ? "timeout" : sample.status == IP_TTL_EXPIRED_TRANSIT ? "hop" : "error");
            emit(std::move(data));
        };
        const auto status = request.op == Op::ping ? ping(host, request.interval, request.timeout, request.count, stop, sink, request.payload) :
            trace(host, request.count, request.timeout, stop, sink);
        if (site && !stop) {
            for (const auto* stage : {"web", "speed"}) {
                auto item = object();
                put(item.get(), "stage", stage);
                put(item.get(), "status", "skip");
                emit(std::move(item));
            }
        }
        return status;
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
            if (measured.error) put(raw.get(), "error", "Windows status " + std::to_string(measured.error));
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
        const auto value = check_tcp(host, request.port, request.timeout, stop);
        code = value.error;
        num(data.get(), "port", request.port);
        put(data.get(), "ip", value.address);
        if (value.elapsed_ms) num(data.get(), "ms", *value.elapsed_ms);
        put(data.get(), "status", !code ? "open" : code == WSAECONNREFUSED ? "closed" : code == WSAETIMEDOUT ? "timeout" : "error");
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
        auto entries = array();
        for (std::size_t i = 0; i < std::min<std::size_t>(value.rows.size(), 512); ++i) {
            const auto& neighbor = value.rows[i];
            auto entry = object();
            num(entry.get(), "interfaceIndex", neighbor.interface_index);
            put(entry.get(), "ip", neighbor.address);
            put(entry.get(), "mac", neighbor.mac);
            put(entry.get(), "vendor", lookup_vendor(neighbor.mac).name);
            num(entry.get(), "state", neighbor.state);
            yes(entry.get(), "router", neighbor.is_router);
            row(entries.get(), std::move(entry));
        }
        add(data.get(), "neighbors", std::move(entries));
    }
    if (request.op != Op::tcp) put(data.get(), "status", code ? "error" : "ok");
    num(data.get(), "code", code);
    if (!stop) emit(std::move(data));
    return stop ? ERROR_CANCELLED : code;
}

Json state_data(bool dark, const std::string& languages, const std::string& chosen) {
    auto obj = object();
    yes(obj.get(), "dark", dark);
    put(obj.get(), "languages", languages);
    if (!chosen.empty()) put(obj.get(), "language", chosen);
    put(obj.get(), "version", "1.2.0");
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
        return envelope(request.suite ? "onSuiteEvent" : "onProEvent", std::move(data));
    }
    void push(const char* type, Json data, bool finished = false) {
        auto encoded = encode(type, std::move(data));
        std::lock_guard lock(mutex);
        if (pending.size() == 64) pending.pop_front();
        pending.push_back(std::move(encoded));
        done = finished;
    }
};

Backend::~Backend() { stop(); }

void Backend::refresh(bool scan) {
    if (suspended_ || snapshot_.valid()) return;
    const auto now = GetTickCount64();
    if (scan ? now < next_scan_ : now < next_read_) return;
    next_read_ = now + 800;
    if (scan) next_scan_ = now + 5000;
    try {
        std::packaged_task<Snapshot()> work([scan] { return read_wifi({}, scan); });
        auto result = work.get_future();
        std::thread(std::move(work)).detach();
        snapshot_ = std::move(result);
        announce_scan_ = scanning_ = scan;
    } catch (const std::exception&) {
        // A later refresh can retry.
    }
}

void Backend::start(const Request& request, const std::wstring& executable, const Send& send) {
    const auto reject = [&](const std::string& reason) {
        send(event(request.suite ? "onSuiteFailed" : "onProFailed", reason));
        send(event("onNativeError", reason));
    };
    if (job_ || suspended_) { reject("A diagnostic is already active or the window is minimized."); return; }
    if (request.op == Op::benchmark && executable.empty()) { reject("iPerf3 client selection was cancelled."); return; }
    try {
        auto job = std::make_shared<Job>(request, ++sequence_);
        auto payload = object();
        put(payload.get(), "target", request.text);
        num(payload.get(), "total", request.count);
        const auto started = job->encode("start", std::move(payload));
        std::thread([job, executable] {
            DWORD result = ERROR_GEN_FAILURE;
            try {
                result = run(job->request, executable, job->stop, [&](Json data) {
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
            job->push("done", std::move(done), true);
        }).detach();
        job_ = std::move(job);
        send(started);
    } catch (const std::exception&) {
        reject("Windows could not start the diagnostic.");
    }
}

void Backend::tick(const Send& send) {
    using namespace std::chrono_literals;
    if (announce_scan_ && last_snapshot_ && !suspended_) send(serialize_snapshot(*last_snapshot_, true));
    announce_scan_ = false;
    if (snapshot_.valid() && snapshot_.wait_for(0ms) == std::future_status::ready) {
        try {
            auto data = snapshot_.get();
            if (!scanning_ && last_snapshot_) {
                data.scan = last_snapshot_->scan;
                data.scan_error = last_snapshot_->scan_error;
                data.scan_subscription_error = last_snapshot_->scan_subscription_error;
                data.scan_wait_error = last_snapshot_->scan_wait_error;
                data.scan_reason = last_snapshot_->scan_reason;
                data.scan_observations = last_snapshot_->scan_observations;
            }
            if (!suspended_) send(serialize_snapshot(data, false));
            last_snapshot_ = std::move(data);
        } catch (const std::exception&) {
            send(event("onNativeError", "Windows could not read Wi-Fi data."));
        }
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
    if (job_ && (!suite || *suite == job_->request.suite)) job_->stop = true;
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
