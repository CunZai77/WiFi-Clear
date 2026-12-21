#pragma once

#include "wlan.h"

#include <atomic>
#include <functional>

namespace wifi {

enum class DnsType : unsigned { a = 1, ns = 2, cname = 5, soa = 6, ptr = 12, mx = 15, txt = 16, aaaa = 28, srv = 33 };
struct DnsRecord {
    std::wstring name;
    unsigned type;
    unsigned ttl;
    std::wstring data;
};
struct DnsReply {
    DWORD error{};
    std::vector<DnsRecord> records;
};

DnsReply query_dns(const std::wstring& name, DnsType type);

struct Probe {
    unsigned sequence{};
    std::uint64_t time_ms{};
    DWORD status{};
    std::optional<unsigned> rtt_ms;
    std::wstring address;
    bool sent{};
};
using ProbeSink = std::function<void(const Probe&)>;

// Count zero runs until cancelled. Trace uses IPv4; ordinary Ping accepts IPv4 and IPv6.
DWORD ping(const std::wstring& target, unsigned interval_ms, unsigned timeout_ms, unsigned count,
           const std::atomic_bool& stop, const ProbeSink& sink, unsigned payload_size = 32,
           std::optional<std::uint32_t> ipv4_source = {});
DWORD trace(const std::wstring& target, unsigned hops, unsigned timeout_ms,
            const std::atomic_bool& stop, const ProbeSink& sink);
struct TcpResult {
    DWORD error{};
    std::wstring address;
    std::optional<unsigned> elapsed_ms;
};
TcpResult check_tcp(const std::wstring& target, unsigned port, unsigned timeout_ms, const std::atomic_bool& stop);

struct InterfaceIp {
    std::wstring name;
    unsigned index;
    bool up;
    std::vector<std::wstring> addresses;
    std::vector<std::wstring> gateways;
    std::vector<std::wstring> dns_servers;
};
struct IpConfiguration {
    DWORD error{};
    std::vector<InterfaceIp> interfaces;
};
IpConfiguration read_ip_configuration();

struct RouteResult {
    DWORD error{};
    unsigned interface_index{};
    std::wstring target, source, next_hop, destination_prefix;
    bool on_link{};
};
RouteResult read_route(const std::wstring& target);

struct Neighbor {
    unsigned interface_index;
    std::wstring address;
    std::wstring mac;
    unsigned state;
    bool is_router;
};
struct Neighbors {
    DWORD error{};
    std::vector<Neighbor> rows;
};
Neighbors read_neighbors();

struct LocalService {
    std::wstring label, address;
    const char* protocol;
};
struct ServiceBrowse {
    unsigned interface_index{};
    DWORD mdns_error{}, ssdp_error{};
    std::vector<LocalService> rows;
};
ServiceBrowse browse_local_services(const std::atomic_bool& stop);
bool is_ssdp_root_advertisement(std::string_view message);

enum class HttpsBody { transfer, address, location };
struct HttpsResult {
    DWORD error{}, status{};
    std::size_t bytes{};
    double seconds{};
    std::optional<double> mbps;
    std::string body;
};
// Only the two fixed lookup endpoints collect a response body. Neither follows redirects.
HttpsResult https_get(const std::wstring& url, std::size_t limit, HttpsBody mode, const std::atomic_bool& stop);
namespace https_policy {
struct Location { std::string country, region, city, isp; };
std::optional<Location> location(const std::string& ip, const std::string& json);
std::optional<std::wstring> redirect_resource(const std::wstring& current, const std::wstring& location);
std::optional<double> body_rate(std::size_t bytes, double seconds);
}

enum class BenchmarkFailure { none, input, unverified, setup, launch, cancelled, timeout, output, exit, result };
const char* benchmark_failure_name(BenchmarkFailure failure);

struct Throughput {
    DWORD error{};
    DWORD exit_code{};
    BenchmarkFailure failure{BenchmarkFailure::none};
    std::string output;
    std::string diagnostics;
    std::optional<double> mbps, seconds, bytes, retransmits;
    std::vector<std::pair<double, double>> intervals; // elapsed seconds and Mbps
};

// executable is a trusted iperf3.exe selected by the native host, never a web argument.
Throughput benchmark(const std::wstring& executable, const std::wstring& target, unsigned port,
                     unsigned seconds, bool reverse, const std::atomic_bool& stop);

bool valid_target(const std::wstring& target);
const wchar_t* probe_status(DWORD code);
std::wstring ping_csv(const std::vector<Probe>& samples);
bool save_utf8(const std::wstring& path, const std::wstring& contents);
bool save_utf8_bytes(const std::wstring& path, std::string_view contents);

}  // namespace wifi
