#include "diagnostics.h"

#include <ws2tcpip.h>
#include <iphlpapi.h>
#include <icmpapi.h>
#include <windns.h>
#include <winternl.h>

#include <chrono>
#include <cstdio>
#include <cstring>
#include <memory>
#include <thread>
#include <unordered_map>

namespace wifi {
namespace {

using Clock = std::chrono::steady_clock;

struct Winsock {
    WSADATA data{};
    int error{WSAStartup(MAKEWORD(2, 2), &data)};
    ~Winsock() { if (!error) WSACleanup(); }
};

struct IcmpClose {
    void operator()(void* handle) const { if (handle != INVALID_HANDLE_VALUE) IcmpCloseHandle(handle); }
};

struct Socket {
    SOCKET handle;
    ~Socket() { if (handle != INVALID_SOCKET) closesocket(handle); }
};

std::wstring address_text(const SOCKADDR* address, int length) {
    wchar_t host[NI_MAXHOST];
    if (GetNameInfoW(address, length, host, NI_MAXHOST, nullptr, 0, NI_NUMERICHOST)) return {};
    return host;
}

std::wstring address_text(const SOCKET_ADDRESS& address) {
    return address_text(address.lpSockaddr, address.iSockaddrLength);
}

std::wstring address_text(const SOCKADDR_INET& address) {
    const auto size = address.si_family == AF_INET ? sizeof(SOCKADDR_IN) : sizeof(SOCKADDR_IN6);
    return address_text(reinterpret_cast<const SOCKADDR*>(&address), static_cast<int>(size));
}

std::uint64_t unix_ms() {
    FILETIME now{};
    GetSystemTimeAsFileTime(&now);
    const auto ticks = (std::uint64_t(now.dwHighDateTime) << 32) | now.dwLowDateTime;
    return ticks / 10000 - 11644473600000ULL;
}

using Addresses = std::unique_ptr<ADDRINFOW, decltype(&FreeAddrInfoW)>;

Addresses addresses(const std::wstring& target, int family, DWORD& error, unsigned port = 0) {
    ADDRINFOW hints{};
    hints.ai_family = family;
    hints.ai_socktype = SOCK_STREAM;
    hints.ai_flags = AI_NUMERICSERV;
    ADDRINFOW* data = nullptr;
    const auto service = std::to_wstring(port);
    error = valid_target(target) ? GetAddrInfoW(target.c_str(), service.c_str(), &hints, &data) : ERROR_INVALID_PARAMETER;
    return Addresses(data, FreeAddrInfoW);
}

Probe echo4(HANDLE handle, const SOCKADDR_IN& destination, unsigned sequence, unsigned ttl, unsigned timeout,
            unsigned payload_size, std::optional<std::uint32_t> source = {}) {
    Probe sample{sequence, unix_ms(), ERROR_SUCCESS, {}, {}, true};
    IP_OPTION_INFORMATION options{};
    options.Ttl = static_cast<UCHAR>(ttl);
    char payload[1464]{};
    alignas(ICMP_ECHO_REPLY) alignas(IO_STATUS_BLOCK)
        unsigned char buffer[sizeof(ICMP_ECHO_REPLY) + sizeof(payload) + 8 + sizeof(IO_STATUS_BLOCK)]{};
    const auto replies = source ?
        IcmpSendEcho2Ex(handle, nullptr, nullptr, nullptr, htonl(*source), destination.sin_addr.s_addr,
                       payload, static_cast<WORD>(payload_size), &options, buffer, sizeof(buffer), timeout) :
        IcmpSendEcho(handle, destination.sin_addr.s_addr, payload, static_cast<WORD>(payload_size), &options, buffer, sizeof(buffer), timeout);
    if (!replies) {
        sample.status = GetLastError();
    } else {
        const auto& reply = *reinterpret_cast<const ICMP_ECHO_REPLY*>(buffer);
        sample.status = reply.Status;
        if (reply.Status == IP_SUCCESS || reply.Status == IP_TTL_EXPIRED_TRANSIT) sample.rtt_ms = reply.RoundTripTime;
        if (reply.Address) sample.address = ipv4_text(ntohl(reply.Address));
    }
    sample.sent = sample.status >= IP_STATUS_BASE && sample.status <= IP_STATUS_BASE + 50;
    sample.sent = sample.sent || sample.status == IP_SUCCESS;
    return sample;
}

Probe echo6(HANDLE handle, SOCKADDR_IN6 destination, unsigned sequence, unsigned timeout, unsigned payload_size) {
    Probe sample{sequence, unix_ms(), ERROR_SUCCESS, {}, {}, true};
    SOCKADDR_IN6 source{};
    source.sin6_family = AF_INET6;
    IP_OPTION_INFORMATION options{};
    options.Ttl = 128;
    char payload[1464]{};
    alignas(ICMPV6_ECHO_REPLY) alignas(IO_STATUS_BLOCK)
        unsigned char buffer[sizeof(ICMPV6_ECHO_REPLY) + sizeof(payload) + 8 + sizeof(IO_STATUS_BLOCK)]{};
    if (!Icmp6SendEcho2(handle, nullptr, nullptr, nullptr, &source, &destination, payload, static_cast<WORD>(payload_size),
                       &options, buffer, sizeof(buffer), timeout)) {
        sample.status = GetLastError();
    } else {
        const auto& reply = *reinterpret_cast<const ICMPV6_ECHO_REPLY*>(buffer);
        sample.status = reply.Status;
        if (reply.Status == IP_SUCCESS) {
            sample.rtt_ms = reply.RoundTripTime;
            sample.address = address_text(reinterpret_cast<const SOCKADDR*>(&destination), sizeof(destination));
        }
    }
    sample.sent = sample.status == IP_SUCCESS || (sample.status >= IP_STATUS_BASE && sample.status <= IP_STATUS_BASE + 50);
    return sample;
}

std::wstring dns_value(const DNS_RECORDW& record) {
    const auto& data = record.Data;
    const auto string = [](const wchar_t* value) { return value ? std::wstring(value) : L""; };
    switch (record.wType) {
        case DNS_TYPE_A: return ipv4_text(ntohl(data.A.IpAddress));
        case DNS_TYPE_AAAA: {
            wchar_t value[46]{};
            const auto* address = reinterpret_cast<const IN6_ADDR*>(&data.AAAA.Ip6Address);
            return InetNtopW(AF_INET6, address, value, std::size(value)) ? value : L"";
        }
        case DNS_TYPE_NS:
        case DNS_TYPE_PTR:
        case DNS_TYPE_CNAME: return string(data.PTR.pNameHost);
        case DNS_TYPE_MX: return std::to_wstring(data.MX.wPreference) + L" " + string(data.MX.pNameExchange);
        case DNS_TYPE_SOA: return string(data.SOA.pNamePrimaryServer) + L" " + string(data.SOA.pNameAdministrator) +
            L" " + std::to_wstring(data.SOA.dwSerialNo) + L" " + std::to_wstring(data.SOA.dwRefresh) +
            L" " + std::to_wstring(data.SOA.dwRetry) + L" " + std::to_wstring(data.SOA.dwExpire) +
            L" " + std::to_wstring(data.SOA.dwDefaultTtl);
        case DNS_TYPE_SRV: return std::to_wstring(data.SRV.wPriority) + L" " + std::to_wstring(data.SRV.wWeight) +
            L" " + std::to_wstring(data.SRV.wPort) + L" " + string(data.SRV.pNameTarget);
        case DNS_TYPE_TEXT: {
            std::wstring output;
            for (DWORD i = 0; i < data.TXT.dwStringCount; ++i) {
                if (i) output += L" ";
                output += string(data.TXT.pStringArray[i]);
            }
            return output;
        }
        default: return {};
    }
}

}  // namespace

bool valid_target(const std::wstring& target) {
    if (target.empty() || target.size() > 253 || target.front() == L'-') return false;
    return target.find_first_not_of(L"abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-_%:") == std::wstring::npos;
}

DnsReply query_dns(const std::wstring& name, DnsType type) {
    DnsReply result;
    const auto numeric = static_cast<WORD>(type);
    switch (type) {
        case DnsType::a: case DnsType::aaaa: case DnsType::cname: case DnsType::mx: case DnsType::ns:
        case DnsType::ptr: case DnsType::soa: case DnsType::srv: case DnsType::txt: break;
        default: result.error = ERROR_INVALID_PARAMETER; return result;
    }
    if (!valid_target(name)) {
        result.error = ERROR_INVALID_PARAMETER;
        return result;
    }
    std::wstring owner = name;
    if (type == DnsType::ptr) {
        IN6_ADDR ipv6{};
        if (const auto ipv4 = parse_ipv4(name)) {
            owner.clear();
            for (unsigned shift : {0, 8, 16, 24}) owner += std::to_wstring((*ipv4 >> shift) & 255) + L".";
            owner += L"in-addr.arpa.";
        } else if (InetPtonW(AF_INET6, name.c_str(), &ipv6) == 1) {
            owner.clear();
            constexpr wchar_t hex[] = L"0123456789abcdef";
            for (int i = 15; i >= 0; --i) {
                owner += hex[ipv6.u.Byte[i] & 15];
                owner += L'.';
                owner += hex[ipv6.u.Byte[i] >> 4];
                owner += L'.';
            }
            owner += L"ip6.arpa.";
        }
    }
    PDNS_RECORD raw = nullptr;
    result.error = DnsQuery_W(owner.c_str(), numeric, DNS_QUERY_STANDARD, nullptr, &raw, nullptr);
    const auto release = [](DNS_RECORD* records) { DnsRecordListFree(records, DnsFreeRecordList); };
    const std::unique_ptr<DNS_RECORD, decltype(release)> records(raw, release);
    if (result.error) return result;
    for (auto* row = records.get(); row && result.records.size() < 512; row = row->pNext) {
        // The Windows resolver can synthesize a data-bearing record with section zero,
        // for example localhost. A wire question has no resource data.
        const auto section = row->Flags.S.Section;
        if (!row->wDataLength || (section != DnsSectionAnswer && section != DnsSectionQuestion) ||
            (row->wType != numeric && row->wType != DNS_TYPE_CNAME)) continue;
        result.records.push_back({row->pName ? row->pName : L"", row->wType, row->dwTtl, dns_value(*row)});
    }
    return result;
}

DWORD ping(const std::wstring& target, unsigned interval, unsigned timeout, unsigned count,
           const std::atomic_bool& stop, const ProbeSink& sink, unsigned payload_size,
           std::optional<std::uint32_t> ipv4_source) {
    if (interval < 200 || interval > 60000 || timeout < 100 || timeout > 5000 || count > 10000 ||
        payload_size < 16 || payload_size > 1464)
        return ERROR_INVALID_PARAMETER;
    Winsock ws;
    if (ws.error) return ws.error;
    DWORD error = 0;
    const auto resolved = addresses(target, ipv4_source ? AF_INET : AF_UNSPEC, error);
    if (!resolved) return error ? error : ERROR_NOT_FOUND;
    const bool ipv6 = resolved->ai_family == AF_INET6;
    const std::unique_ptr<void, IcmpClose> icmp(ipv6 ? Icmp6CreateFile() : IcmpCreateFile());
    if (icmp.get() == INVALID_HANDLE_VALUE) return GetLastError();
    for (unsigned i = 1; !stop && (!count || i <= count); ++i) {
        const auto next = Clock::now() + std::chrono::milliseconds(interval);
        const auto sample = ipv6 ?
            echo6(icmp.get(), *reinterpret_cast<const SOCKADDR_IN6*>(resolved->ai_addr), i, timeout, payload_size) :
            echo4(icmp.get(), *reinterpret_cast<const SOCKADDR_IN*>(resolved->ai_addr), i, 128, timeout, payload_size, ipv4_source);
        sink(sample);
        if (!sample.sent) return sample.status;
        if (count && i == count) break;
        while (!stop && Clock::now() < next)
            std::this_thread::sleep_until(std::min(next, Clock::now() + std::chrono::milliseconds(50)));
    }
    return stop ? ERROR_CANCELLED : ERROR_SUCCESS;
}

DWORD trace(const std::wstring& target, unsigned hops, unsigned timeout, const std::atomic_bool& stop, const ProbeSink& sink) {
    if (!hops || hops > 64 || timeout < 100 || timeout > 5000) return ERROR_INVALID_PARAMETER;
    Winsock ws;
    if (ws.error) return ws.error;
    DWORD error = 0;
    const auto resolved = addresses(target, AF_INET, error);
    if (!resolved) return error ? error : ERROR_NOT_FOUND;
    const std::unique_ptr<void, IcmpClose> icmp(IcmpCreateFile());
    if (icmp.get() == INVALID_HANDLE_VALUE) return GetLastError();
    for (unsigned ttl = 1; ttl <= hops && !stop; ++ttl) {
        const auto sample = echo4(icmp.get(), *reinterpret_cast<const SOCKADDR_IN*>(resolved->ai_addr), ttl, ttl, timeout, 32);
        sink(sample);
        if (sample.status == IP_SUCCESS) return ERROR_SUCCESS;
        if (sample.status != IP_TTL_EXPIRED_TRANSIT && sample.status != IP_REQ_TIMED_OUT) return sample.status;
    }
    return stop ? ERROR_CANCELLED : ERROR_HOST_UNREACHABLE;
}

TcpResult check_tcp(const std::wstring& target, unsigned port, unsigned timeout, const std::atomic_bool& stop) {
    if (!port || port > 65535 || timeout < 100 || timeout > 10000) return {ERROR_INVALID_PARAMETER, {}, {}};
    Winsock ws;
    if (ws.error) return {static_cast<DWORD>(ws.error), {}, {}};
    TcpResult result;
    const auto resolved = addresses(target, AF_UNSPEC, result.error, port);
    if (!resolved) return result;
    const auto deadline = Clock::now() + std::chrono::milliseconds(timeout);
    for (const auto* item = resolved.get(); item && !stop && Clock::now() < deadline; item = item->ai_next) {
        Socket socket{::socket(item->ai_family, item->ai_socktype, item->ai_protocol)};
        result.address = address_text(item->ai_addr, static_cast<int>(item->ai_addrlen));
        unsigned long mode = 1;
        if (socket.handle == INVALID_SOCKET || ioctlsocket(socket.handle, FIONBIO, &mode)) {
            result.error = WSAGetLastError();
            continue;
        }
        const auto start = Clock::now();
        result.error = connect(socket.handle, item->ai_addr, static_cast<int>(item->ai_addrlen)) ? WSAGetLastError() : 0;
        while (result.error == WSAEWOULDBLOCK && !stop && Clock::now() < deadline) {
            fd_set writable, failed;
            FD_ZERO(&writable);
            FD_ZERO(&failed);
            FD_SET(socket.handle, &writable);
            FD_SET(socket.handle, &failed);
            timeval wait{0, 50000};
            const int ready = select(0, nullptr, &writable, &failed, &wait);
            if (ready == SOCKET_ERROR) result.error = WSAGetLastError();
            if (ready > 0) {
                int code = 0, size = sizeof(code);
                result.error = getsockopt(socket.handle, SOL_SOCKET, SO_ERROR, reinterpret_cast<char*>(&code), &size) ?
                    WSAGetLastError() : code;
            }
        }
        result.elapsed_ms = static_cast<unsigned>(std::chrono::duration_cast<std::chrono::milliseconds>(Clock::now() - start).count());
        if (!result.error) return result;
    }
    if (stop) result.error = ERROR_CANCELLED;
    else if (!result.error || result.error == WSAEWOULDBLOCK) result.error = WSAETIMEDOUT;
    return result;
}

IpConfiguration read_ip_configuration() {
    IpConfiguration result;
    Winsock ws;
    if (ws.error) { result.error = ws.error; return result; }
    ULONG size = 15 * 1024;
    std::vector<unsigned char> buffer;
    for (int attempt = 0; attempt < 3; ++attempt) {
        buffer.resize(size);
        result.error = GetAdaptersAddresses(AF_UNSPEC, GAA_FLAG_INCLUDE_GATEWAYS | GAA_FLAG_SKIP_ANYCAST |
                                            GAA_FLAG_SKIP_MULTICAST, nullptr,
                                            reinterpret_cast<PIP_ADAPTER_ADDRESSES>(buffer.data()), &size);
        if (result.error != ERROR_BUFFER_OVERFLOW) break;
    }
    if (result.error) return result;
    for (auto* item = reinterpret_cast<PIP_ADAPTER_ADDRESSES>(buffer.data()); item; item = item->Next) {
        InterfaceIp entry{item->FriendlyName ? item->FriendlyName : L"", item->IfIndex ? item->IfIndex : item->Ipv6IfIndex,
                          item->OperStatus == IfOperStatusUp, {}, {}, {}};
        for (auto* ip = item->FirstUnicastAddress; ip; ip = ip->Next) {
            const auto value = address_text(ip->Address);
            if (!value.empty()) entry.addresses.push_back(value + L"/" + std::to_wstring(ip->OnLinkPrefixLength));
        }
        for (auto* gw = item->FirstGatewayAddress; gw; gw = gw->Next) entry.gateways.push_back(address_text(gw->Address));
        for (auto* dns = item->FirstDnsServerAddress; dns; dns = dns->Next) entry.dns_servers.push_back(address_text(dns->Address));
        result.interfaces.push_back(std::move(entry));
    }
    return result;
}

RouteResult read_route(const std::wstring& target) {
    RouteResult result;
    Winsock ws;
    if (ws.error) { result.error = ws.error; return result; }
    const auto resolved = addresses(target, AF_UNSPEC, result.error);
    if (!resolved) return result;
    SOCKADDR_INET endpoint{}, source{};
    std::memcpy(&endpoint, resolved->ai_addr, std::min<std::size_t>(resolved->ai_addrlen, sizeof(endpoint)));
    result.target = address_text(endpoint);
    MIB_IPFORWARD_ROW2 route{};
    result.error = GetBestRoute2(nullptr, 0, nullptr, &endpoint, 0, &route, &source);
    if (result.error) return result;
    result.interface_index = route.InterfaceIndex;
    result.source = address_text(source);
    result.next_hop = address_text(route.NextHop);
    result.on_link = result.next_hop == L"0.0.0.0" || result.next_hop == L"::";
    result.destination_prefix = address_text(route.DestinationPrefix.Prefix) + L"/" +
                                std::to_wstring(route.DestinationPrefix.PrefixLength);
    return result;
}

Neighbors read_neighbors() {
    Neighbors result;
    Winsock ws;
    if (ws.error) { result.error = ws.error; return result; }
    PMIB_IPNET_TABLE2 raw = nullptr;
    result.error = GetIpNetTable2(AF_UNSPEC, &raw);
    const std::unique_ptr<MIB_IPNET_TABLE2, decltype(&FreeMibTable)> table(raw, FreeMibTable);
    if (result.error || !table) return result;
    std::unordered_map<NET_IFINDEX, bool> local_interfaces;
    for (ULONG i = 0; i < table->NumEntries; ++i) {
        const auto& row = table->Table[i];
        if (row.State != NlnsReachable || row.PhysicalAddressLength != 6 || (row.PhysicalAddress[0] & 1) ||
            std::none_of(row.PhysicalAddress, row.PhysicalAddress + 6, [](UCHAR byte) { return byte != 0; })) continue;
        if (row.Address.si_family == AF_INET) {
            const auto ip = ntohl(row.Address.Ipv4.sin_addr.s_addr);
            if (ip < 0x01000000 || (ip >> 24) == 127 || ip >= 0xe0000000) continue;
        } else if (row.Address.si_family != AF_INET6 || IN6_IS_ADDR_MULTICAST(&row.Address.Ipv6.sin6_addr) ||
                   IN6_IS_ADDR_UNSPECIFIED(&row.Address.Ipv6.sin6_addr) || IN6_IS_ADDR_LOOPBACK(&row.Address.Ipv6.sin6_addr)) continue;
        const auto [interface_it, inserted] = local_interfaces.try_emplace(row.InterfaceIndex, false);
        if (inserted) {
            MIB_IF_ROW2 adapter{};
            adapter.InterfaceLuid = row.InterfaceLuid;
            interface_it->second = GetIfEntry2(&adapter) == NO_ERROR &&
                adapter.InterfaceAndOperStatusFlags.HardwareInterface && adapter.OperStatus == IfOperStatusUp &&
                (adapter.Type == IF_TYPE_ETHERNET_CSMACD || adapter.Type == IF_TYPE_IEEE80211);
        }
        if (!interface_it->second) continue;
        const auto address = address_text(row.Address);
        if (address.empty()) continue;
        constexpr wchar_t hex[] = L"0123456789ABCDEF";
        std::wstring mac;
        for (ULONG j = 0; j < std::min<ULONG>(row.PhysicalAddressLength, std::size(row.PhysicalAddress)); ++j) {
            if (j) mac += L':';
            mac += hex[row.PhysicalAddress[j] >> 4];
            mac += hex[row.PhysicalAddress[j] & 15];
        }
        result.rows.push_back({row.InterfaceIndex, address, mac, static_cast<unsigned>(row.State), row.IsRouter != 0});
    }
    return result;
}

const wchar_t* probe_status(DWORD code) {
    switch (code) {
        case IP_SUCCESS: return L"reply";
        case IP_TTL_EXPIRED_TRANSIT: return L"hop";
        case IP_REQ_TIMED_OUT: return L"timeout";
        case IP_DEST_NET_UNREACHABLE: case IP_DEST_HOST_UNREACHABLE: return L"unreachable";
        default: return L"error";
    }
}

std::wstring ping_csv(const std::vector<Probe>& samples) {
    std::wstring output = L"sequence,time_unix_ms,status,code,rtt_ms,address,sent\r\n";
    for (const auto& sample : samples)
        output += std::to_wstring(sample.sequence) + L"," + std::to_wstring(sample.time_ms) + L"," +
            probe_status(sample.status) + L"," + std::to_wstring(sample.status) + L"," +
            (sample.rtt_ms ? std::to_wstring(*sample.rtt_ms) : L"") + L"," + sample.address + L"," +
            (sample.sent ? L"1\r\n" : L"0\r\n");
    return output;
}

bool save_utf8(const std::wstring& path, const std::wstring& contents) {
    if (contents.size() > 10 * 1024 * 1024) return false;
    const int length = static_cast<int>(contents.size());
    const int bytes = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, contents.data(), length, nullptr, 0, nullptr, nullptr);
    if (!bytes && length) return false;
    std::string utf8 = "\xef\xbb\xbf";
    utf8.resize(3 + bytes);
    if (bytes && !WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, contents.data(), length, utf8.data() + 3, bytes,
                                      nullptr, nullptr)) return false;
    return save_utf8_bytes(path, utf8);
}

bool save_utf8_bytes(const std::wstring& path, std::string_view contents) {
    if (contents.size() > 10 * 1024 * 1024 || path.empty()) return false;
    static std::atomic<unsigned> sequence{};
    const auto directory = path.substr(0, path.find_last_of(L"\\/") + 1);
    const auto temporary = directory + L".wifi-clear-" + std::to_wstring(GetCurrentProcessId()) + L"-" +
        std::to_wstring(GetTickCount64()) + L"-" + std::to_wstring(++sequence) + L".tmp";
    const HANDLE file = CreateFileW(temporary.c_str(), GENERIC_WRITE, 0, nullptr, CREATE_NEW, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (file == INVALID_HANDLE_VALUE) return false;
    DWORD written = 0;
    const bool ok = WriteFile(file, contents.empty() ? "" : contents.data(),
                              static_cast<DWORD>(contents.size()), &written, nullptr) &&
                    written == contents.size() && FlushFileBuffers(file);
    CloseHandle(file);
    if (ok && MoveFileExW(temporary.c_str(), path.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH)) return true;
    DeleteFileW(temporary.c_str());
    return false;
}

}  // namespace wifi
