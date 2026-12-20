#include "diagnostics.h"
#include "system_path.h"

#include <ws2tcpip.h>
#include <iphlpapi.h>
#include <windns.h>
#include <chrono>
#include <cstring>
#include <iterator>
#include <memory>
#include <mutex>
#include <thread>

namespace wifi {
namespace {

using Clock = std::chrono::steady_clock;
using namespace std::chrono_literals;

struct Interface {
    ULONG index;
    IN_ADDR address;
    unsigned prefix;
};

std::optional<Interface> local_interface() {
    const auto wifi = read_wifi({}, false, true);
    NET_LUID preferred{};
    if (wifi.selected >= 0 && wifi.connection)
        ConvertInterfaceGuidToLuid(&wifi.adapters[wifi.selected].id, &preferred);
    ULONG size = 16384;
    std::vector<unsigned char> buffer(size);
    DWORD status = ERROR_BUFFER_OVERFLOW;
    for (int attempt = 0; attempt < 3 && status == ERROR_BUFFER_OVERFLOW; ++attempt) {
        if (size > 1024 * 1024) return {};
        buffer.resize(size);
        status = GetAdaptersAddresses(AF_INET, GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER,
                                      nullptr, reinterpret_cast<PIP_ADAPTER_ADDRESSES>(buffer.data()), &size);
    }
    if (status) return {};
    std::optional<Interface> sole;
    bool multiple = false;
    for (auto* item = reinterpret_cast<PIP_ADAPTER_ADDRESSES>(buffer.data()); item; item = item->Next) {
        if (!item->IfIndex || item->OperStatus != IfOperStatusUp ||
            (item->IfType != IF_TYPE_IEEE80211 && item->IfType != IF_TYPE_ETHERNET_CSMACD)) continue;
        MIB_IF_ROW2 info{};
        info.InterfaceLuid = item->Luid;
        if (GetIfEntry2(&info) || !info.InterfaceAndOperStatusFlags.HardwareInterface) continue;
        for (auto* ip = item->FirstUnicastAddress; ip; ip = ip->Next) {
            if (ip->DadState != IpDadStatePreferred || ip->OnLinkPrefixLength < 8 || ip->OnLinkPrefixLength > 31 ||
                ip->Address.iSockaddrLength < static_cast<int>(sizeof(SOCKADDR_IN)) ||
                !ip->Address.lpSockaddr || ip->Address.lpSockaddr->sa_family != AF_INET) continue;
            const auto& address = reinterpret_cast<const SOCKADDR_IN*>(ip->Address.lpSockaddr)->sin_addr;
            const auto host = ntohl(address.s_addr);
            const bool private_ip = host >> 24 == 10 || host >> 20 == 0xac1 || host >> 16 == 0xc0a8 || host >> 16 == 0xa9fe;
            if (!private_ip) continue;
            const Interface candidate{item->IfIndex, address, ip->OnLinkPrefixLength};
            if (preferred.Value == item->Luid.Value) return candidate;
            if (!sole) sole = candidate;
            else if (sole->index != candidate.index) multiple = true;
            break;
        }
    }
    return multiple ? std::nullopt : sole;
}

using StartBrowse = decltype(&DnsServiceBrowse);
using CancelBrowse = decltype(&DnsServiceBrowseCancel);
template<typename Function>
Function resolve(HMODULE module, const char* name) {
    Function result{};
    if (module) {
        const auto symbol = GetProcAddress(module, name);
        static_assert(sizeof(result) == sizeof(symbol));
        std::memcpy(&result, &symbol, sizeof(result));
    }
    return result;
}

struct BrowseSlot {
    explicit BrowseSlot(const wchar_t* query) : name(query) {}
    const wchar_t* name;
    std::mutex mutex;
    DNS_SERVICE_CANCEL cancel{};
    DNS_SERVICE_BROWSE_REQUEST request{};
    std::vector<LocalService> rows;
    DWORD error{};
    bool pending{}, collecting{};
};

std::wstring dns_name(const wchar_t* source) {
    if (!source) return {};
    std::size_t length = 0;
    while (length <= 255 && source[length]) ++length;
    if (!length || length > 255) return {};
    std::wstring result(source, length);
    if (result.back() == L'.') result.pop_back();
    return result;
}

void WINAPI mdns_callback(DWORD status, void* context, PDNS_RECORD records) {
    const auto release = [](PDNS_RECORD value) { DnsRecordListFree(value, DnsFreeRecordList); };
    const std::unique_ptr<DNS_RECORD, decltype(release)> owned(records, release);
    auto& slot = *static_cast<BrowseSlot*>(context);
    std::lock_guard lock(slot.mutex);
    if (status == ERROR_CANCELLED) { slot.pending = false; slot.collecting = false; return; }
    if (!slot.collecting) return;
    if (status) {
        if (status != DNS_INFO_NO_RECORDS) slot.error = status;
        return;
    }
    try {
        unsigned parsed = 0;
        for (const auto* record = records; record && ++parsed <= 64 && slot.rows.size() < 16; record = record->pNext) {
            if (record->wType != DNS_TYPE_PTR || !record->dwTtl ||
                _wcsicmp(dns_name(record->pName).c_str(), slot.name)) continue;
            const auto target = dns_name(record->Data.PTR.pNameHost);
            const auto suffix = L"." + std::wstring(slot.name);
            if (target.size() <= suffix.size() || _wcsicmp(target.c_str() + target.size() - suffix.size(), suffix.c_str())) continue;
            auto label = target.substr(0, target.size() - suffix.size());
            if (std::any_of(label.begin(), label.end(), [](wchar_t ch) {
                return ch < 0x20 || ch == 0x7f || (ch >= 0x202a && ch <= 0x202e) || (ch >= 0x2066 && ch <= 0x2069);
            })) continue;
            label += L" (" + std::wstring(slot.name) + L")";
            if (std::none_of(slot.rows.begin(), slot.rows.end(), [&](const auto& row) { return row.label == label; }))
                slot.rows.push_back({std::move(label), {}, "mDNS"});
        }
    } catch (const std::exception&) {
        slot.error = ERROR_NOT_ENOUGH_MEMORY;
    }
}

struct MdnsBrowse {
    // A cancelled slot is reusable only after Windows delivers the terminal callback.
    static inline auto* slots = new BrowseSlot[3]{
        BrowseSlot(L"_ipp._tcp.local"), BrowseSlot(L"_airplay._tcp.local"), BrowseSlot(L"_onvif._tcp.local")
    };
    const HMODULE library = load_system_library(L"dnsapi.dll");
    const StartBrowse start = resolve<StartBrowse>(library, "DnsServiceBrowse");
    const CancelBrowse cancel = resolve<CancelBrowse>(library, "DnsServiceBrowseCancel");
    bool begun[3]{};

    DWORD begin(ULONG index) {
        if (!start || !cancel) return ERROR_CALL_NOT_IMPLEMENTED;
        DWORD error = 0;
        for (unsigned i = 0; i < std::size(begun); ++i) {
            auto& slot = slots[i];
            {
                std::lock_guard lock(slot.mutex);
                if (slot.pending) { error = ERROR_BUSY; continue; }
                slot.pending = slot.collecting = true;
                slot.rows.clear();
                slot.error = 0;
                slot.cancel = {};
                slot.request = {};
                slot.request.Version = DNS_QUERY_REQUEST_VERSION1;
                slot.request.InterfaceIndex = index;
                slot.request.QueryName = slot.name;
                slot.request.pBrowseCallback = mdns_callback;
                slot.request.pQueryContext = &slot;
            }
            const auto status = static_cast<DWORD>(start(&slot.request, &slot.cancel));
            if (status == DNS_REQUEST_PENDING) begun[i] = true;
            else {
                std::lock_guard lock(slot.mutex);
                slot.pending = slot.collecting = false;
                error = status ? status : ERROR_GEN_FAILURE;
            }
        }
        return error;
    }

    void finish(ServiceBrowse& result) {
        for (unsigned i = 0; i < std::size(begun); ++i) {
            if (!begun[i]) continue;
            begun[i] = false;
            auto& slot = slots[i];
            {
                std::lock_guard lock(slot.mutex);
                slot.collecting = false;
                if (slot.error && !result.mdns_error) result.mdns_error = slot.error;
            }
            const auto status = static_cast<DWORD>(cancel(&slot.cancel));
            if (status && !result.mdns_error) result.mdns_error = status;
            std::lock_guard lock(slot.mutex);
            result.rows.insert(result.rows.end(), std::make_move_iterator(slot.rows.begin()), std::make_move_iterator(slot.rows.end()));
            slot.rows.clear();
        }
    }

    ~MdnsBrowse() {
        for (unsigned i = 0; i < std::size(begun); ++i)
            if (begun[i]) cancel(&slots[i].cancel);
        if (library) FreeLibrary(library);
    }
};

}  // namespace

bool is_ssdp_root_advertisement(std::string_view message) {
    const auto header_end = message.find("\r\n\r\n");
    if (message.substr(0, 13) != "HTTP/1.1 200 " || message.find('\0') != message.npos || header_end == message.npos)
        return false;
    message = message.substr(0, header_end + 2);
    const auto line_end = message.find("\r\n");
    if (line_end == message.npos) return false;
    message.remove_prefix(line_end + 2);
    while (!message.empty()) {
        const auto end = message.find("\r\n");
        if (!end || end == message.npos) return false;
        const auto line = message.substr(0, end);
        auto name = line.substr(0, line.find(':'));
        if (name.size() == 2 && (name[0] == 'S' || name[0] == 's') && (name[1] == 'T' || name[1] == 't')) {
            if (line.size() < 4 || line[2] != ':') return false;
            auto value = line.substr(3);
            while (!value.empty() && (value.front() == ' ' || value.front() == '\t')) value.remove_prefix(1);
            while (!value.empty() && (value.back() == ' ' || value.back() == '\t')) value.remove_suffix(1);
            constexpr auto token = "upnp:rootdevice";
            return value.size() == std::strlen(token) && !_strnicmp(value.data(), token, value.size());
        }
        message.remove_prefix(end + 2);
    }
    return false;
}

namespace {

DWORD browse_ssdp(const Interface& adapter, const std::atomic_bool& stop, Clock::time_point deadline,
                  std::vector<LocalService>& rows) {
    struct Socket { SOCKET handle; ~Socket() { if (handle != INVALID_SOCKET) closesocket(handle); } };
    const Socket socket{::socket(AF_INET, SOCK_DGRAM, IPPROTO_UDP)};
    if (socket.handle == INVALID_SOCKET) return WSAGetLastError();
    SOCKADDR_IN source{};
    source.sin_family = AF_INET;
    source.sin_addr = adapter.address;
    const auto multicast_index = htonl(adapter.index);
    const DWORD ttl = 1;
    if (setsockopt(socket.handle, IPPROTO_IP, IP_MULTICAST_IF, reinterpret_cast<const char*>(&multicast_index), sizeof(multicast_index)) ||
        setsockopt(socket.handle, IPPROTO_IP, IP_MULTICAST_TTL, reinterpret_cast<const char*>(&ttl), sizeof(ttl)) ||
        bind(socket.handle, reinterpret_cast<const SOCKADDR*>(&source), sizeof(source))) return WSAGetLastError();
    if (stop) return ERROR_CANCELLED;
    SOCKADDR_IN group{};
    group.sin_family = AF_INET;
    group.sin_port = htons(1900);
    group.sin_addr.s_addr = htonl(0xeffffffa);
    constexpr char search[] = "M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\n"
                              "MAN: \"ssdp:discover\"\r\nMX: 1\r\nST: upnp:rootdevice\r\n\r\n";
    if (sendto(socket.handle, search, sizeof(search) - 1, 0, reinterpret_cast<const SOCKADDR*>(&group), sizeof(group)) == SOCKET_ERROR)
        return WSAGetLastError();
    const auto local = ntohl(adapter.address.s_addr);
    const std::uint32_t mask = 0xffffffffu << (32 - adapter.prefix);
    unsigned received = 0;
    while (!stop && received < 64 && rows.size() < 32 && Clock::now() < deadline) {
        fd_set sockets;
        FD_ZERO(&sockets);
        FD_SET(socket.handle, &sockets);
        timeval timeout{0, 80000};
        const auto ready = select(0, &sockets, nullptr, nullptr, &timeout);
        if (ready < 0) return WSAGetLastError();
        if (!ready) continue;
        ++received;
        SOCKADDR_IN peer{};
        int size = sizeof(peer);
        char packet[4096];
        const auto bytes = recvfrom(socket.handle, packet, sizeof(packet), 0, reinterpret_cast<SOCKADDR*>(&peer), &size);
        if (bytes <= 0 || peer.sin_family != AF_INET || !is_ssdp_root_advertisement({packet, static_cast<std::size_t>(bytes)})) continue;
        const auto address = ntohl(peer.sin_addr.s_addr);
        if ((address & mask) != (local & mask) || address == local ||
            (adapter.prefix != 31 && ((address & ~mask) == 0 || (address & ~mask) == ~mask))) continue;
        const auto text = ipv4_text(address);
        if (std::none_of(rows.begin(), rows.end(), [&](const auto& row) { return row.address == text; }))
            rows.push_back({L"UPnP root device", text, "SSDP"});
    }
    return stop ? ERROR_CANCELLED : ERROR_SUCCESS;
}

}  // namespace

ServiceBrowse browse_local_services(const std::atomic_bool& stop) {
    ServiceBrowse result;
    if (stop) { result.mdns_error = result.ssdp_error = ERROR_CANCELLED; return result; }
    WSADATA winsock{};
    const auto status = WSAStartup(MAKEWORD(2, 2), &winsock);
    if (status) { result.mdns_error = result.ssdp_error = status; return result; }
    struct WinsockCleanup { ~WinsockCleanup() { WSACleanup(); } } cleanup;
    const auto adapter = local_interface();
    if (!adapter || stop) {
        result.mdns_error = result.ssdp_error = stop ? ERROR_CANCELLED : ERROR_NETWORK_UNREACHABLE;
        return result;
    }
    result.interface_index = adapter->index;
    const auto deadline = Clock::now() + 2s;
    MdnsBrowse mdns;
    result.mdns_error = mdns.begin(adapter->index);
    result.ssdp_error = browse_ssdp(*adapter, stop, deadline, result.rows);
    while (!stop && !result.mdns_error && Clock::now() < deadline) std::this_thread::sleep_for(80ms);
    mdns.finish(result);
    return result;
}

}  // namespace wifi
