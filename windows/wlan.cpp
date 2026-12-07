#include "wlan.h"
#include "system_path.h"

#include <ws2tcpip.h>
#include <iphlpapi.h>
#include <netioapi.h>

#include <atomic>
#include <cstddef>
#include <cstring>
#include <cwchar>
#include <memory>
#include <string_view>
#include <unordered_map>

namespace wifi {
namespace {

std::uint64_t filetime_now() {
    FILETIME now{};
    GetSystemTimeAsFileTime(&now);
    return (std::uint64_t(now.dwHighDateTime) << 32) | now.dwLowDateTime;
}

auto load_vendors() {
    std::unordered_map<std::wstring, std::wstring> result;
    const auto resource = FindResourceW(nullptr, MAKEINTRESOURCEW(102), RT_RCDATA);
    if (!resource) return result;
    const auto data = LoadResource(nullptr, resource);
    const auto* bytes = static_cast<const char*>(LockResource(data));
    if (!bytes) return result;
    const std::string_view file(bytes, SizeofResource(nullptr, resource));
    for (std::size_t start = 0; start < file.size();) {
        const auto end = file.find('\n', start);
        auto line = file.substr(start, end == file.npos ? file.npos : end - start);
        start = end == file.npos ? file.size() : end + 1;
        if (line.empty() || line.front() == '#') continue;
        if (line.back() == '\r') line.remove_suffix(1);
        const auto tab = line.rfind('\t');
        if (tab == line.npos || !tab) continue;
        const auto length = static_cast<int>(tab);
        const int wide = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, line.data(), length, nullptr, 0);
        if (!wide) continue;
        std::wstring name(wide, L'\0');
        MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, line.data(), length, name.data(), wide);
        line.remove_prefix(tab + 1);
        while (!line.empty()) {
            const auto space = line.find(' ');
            const auto prefix = line.substr(0, space);
            if (prefix.size() == 6 || prefix.size() == 7 || prefix.size() == 9)
                result.emplace(std::wstring(prefix.begin(), prefix.end()), name);
            if (space == line.npos) break;
            line.remove_prefix(space + 1);
        }
    }
    return result;
}

struct WlanApi {
    DWORD error{};
    decltype(&WlanOpenHandle) open_handle{};
    decltype(&WlanCloseHandle) close_handle{};
    decltype(&WlanFreeMemory) free_memory{};
    decltype(&WlanEnumInterfaces) enum_interfaces{};
    decltype(&WlanQueryInterface) query_interface{};
    decltype(&WlanRegisterNotification) register_notification{};
    decltype(&WlanScan) scan{};
    decltype(&WlanGetAvailableNetworkList) get_networks{};
    decltype(&WlanGetNetworkBssList) get_bss_list{};

    WlanApi() {
        // Keep the DLL loaded for the process lifetime. Work may still be running when the UI closes.
        const HMODULE module = load_system_library(L"wlanapi.dll");
        if (!module) {
            error = GetLastError();
            return;
        }
        const auto bind = [module](auto& target, const char* name) {
            const auto address = GetProcAddress(module, name);
            static_assert(sizeof(address) == sizeof(target));
            std::memcpy(&target, &address, sizeof(target));
            return address != nullptr;
        };
        if (!bind(open_handle, "WlanOpenHandle") ||
            !bind(close_handle, "WlanCloseHandle") ||
            !bind(free_memory, "WlanFreeMemory") ||
            !bind(enum_interfaces, "WlanEnumInterfaces") ||
            !bind(query_interface, "WlanQueryInterface") ||
            !bind(register_notification, "WlanRegisterNotification") ||
            !bind(scan, "WlanScan") ||
            !bind(get_networks, "WlanGetAvailableNetworkList") ||
            !bind(get_bss_list, "WlanGetNetworkBssList")) error = ERROR_PROC_NOT_FOUND;
    }
};

const WlanApi& wlan() {
    static const WlanApi api;
    return api;
}

struct WlanClose {
    void operator()(void* handle) const { wlan().close_handle(handle, nullptr); }
};

struct WlanFree {
    void operator()(void* data) const { wlan().free_memory(data); }
};

template <typename T> using WlanData = std::unique_ptr<T, WlanFree>;
using WlanHandle = std::unique_ptr<void, WlanClose>;

template <typename T>
WlanData<T> query(HANDLE handle, const GUID& id, WLAN_INTF_OPCODE opcode, DWORD& error) {
    void* raw = nullptr;
    DWORD bytes = 0;
    error = wlan().query_interface(handle, &id, opcode, nullptr, &bytes, &raw, nullptr);
    WlanData<T> data(static_cast<T*>(raw));
    if (error != ERROR_SUCCESS) return {};
    if (!data || bytes < sizeof(T)) {
        error = ERROR_INVALID_DATA;
        return {};
    }
    return data;
}

std::wstring ssid_text(const DOT11_SSID& ssid) {
    const auto length = std::min<std::size_t>(ssid.uSSIDLength, sizeof(ssid.ucSSID));
    if (!length) return {};
    const auto* bytes = reinterpret_cast<const char*>(ssid.ucSSID);
    wchar_t decoded[DOT11_SSID_MAX_LENGTH];
    const auto count = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, bytes,
                                          static_cast<int>(length), decoded, DOT11_SSID_MAX_LENGTH);
    std::wstring result;
    const auto append_hex = [&](unsigned char byte) {
        constexpr wchar_t digits[] = L"0123456789ABCDEF";
        result += L"\\x";
        result += digits[byte >> 4];
        result += digits[byte & 15];
    };
    if (!count) {
        for (std::size_t i = 0; i < length; ++i) {
            unsigned char byte = ssid.ucSSID[i];
            if (byte < 32 || byte >= 127) append_hex(byte);
            else result += byte;
        }
        return result;
    }
    for (int i = 0; i < count; ++i) {
        const wchar_t c = decoded[i];
        if (c < 32 || (c >= 127 && c < 160)) append_hex(static_cast<unsigned char>(c));
        else if ((c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069)) result += L'\ufffd';
        else result += c;
    }
    return result;
}

std::wstring mac_text(const DOT11_MAC_ADDRESS& mac) {
    wchar_t text[18];
    std::swprintf(text, std::size(text), L"%02X:%02X:%02X:%02X:%02X:%02X",
                  unsigned(mac[0]), unsigned(mac[1]), unsigned(mac[2]),
                  unsigned(mac[3]), unsigned(mac[4]), unsigned(mac[5]));
    return text;
}

std::wstring socket_address(const SOCKADDR* address, int length) {
    wchar_t host[NI_MAXHOST];
    if (GetNameInfoW(address, length, host, NI_MAXHOST, nullptr, 0, NI_NUMERICHOST) != 0) return {};
    return host;
}

void append_address(std::wstring& list, const SOCKET_ADDRESS& address) {
    auto text = socket_address(address.lpSockaddr, address.iSockaddrLength);
    if (text.empty()) return;
    if (!list.empty()) list += L", ";
    list += text;
}

void read_ip(const GUID& id, Snapshot& result) {
    NET_LUID luid{};
    if (ConvertInterfaceGuidToLuid(&id, &luid) != NO_ERROR) return;
    WSADATA ws{};
    if (WSAStartup(MAKEWORD(2, 2), &ws) != 0) return;
    ULONG size = 15 * 1024;
    std::vector<unsigned char> buffer(size);
    ULONG error = ERROR_BUFFER_OVERFLOW;
    for (int attempt = 0; attempt < 3 && error == ERROR_BUFFER_OVERFLOW; ++attempt) {
        buffer.resize(size);
        error = GetAdaptersAddresses(AF_UNSPEC, GAA_FLAG_INCLUDE_GATEWAYS | GAA_FLAG_SKIP_ANYCAST |
                                     GAA_FLAG_SKIP_MULTICAST,
                                     nullptr, reinterpret_cast<PIP_ADAPTER_ADDRESSES>(buffer.data()), &size);
    }
    if (error == NO_ERROR) {
        for (auto* adapter = reinterpret_cast<PIP_ADAPTER_ADDRESSES>(buffer.data()); adapter; adapter = adapter->Next) {
            if (adapter->Luid.Value != luid.Value) continue;
            for (auto* ip = adapter->FirstUnicastAddress; ip; ip = ip->Next) {
                if (ip->Address.lpSockaddr->sa_family == AF_INET) append_address(result.ipv4, ip->Address);
            }
            for (auto* gw = adapter->FirstGatewayAddress; gw; gw = gw->Next)
                append_address(result.gateways, gw->Address);
            for (auto* dns = adapter->FirstDnsServerAddress; dns; dns = dns->Next) {
                auto address = socket_address(dns->Address.lpSockaddr, dns->Address.iSockaddrLength);
                if (!address.empty()) result.dns_servers.push_back(std::move(address));
            }
            break;
        }
    }
    WSACleanup();
}

struct ScanEvent {
    HANDLE complete;
    GUID adapter;
    std::atomic<std::uint64_t> outcome{0};
    std::atomic_bool accepting{false};
};

void WINAPI scan_notification(PWLAN_NOTIFICATION_DATA message, void* context) {
    auto& event = *static_cast<ScanEvent*>(context);
    if (!event.accepting || message->NotificationSource != WLAN_NOTIFICATION_SOURCE_ACM ||
        !IsEqualGUID(message->InterfaceGuid, event.adapter)) return;
    auto code = message->NotificationCode;
    if (code == wlan_notification_acm_scan_complete || code == wlan_notification_acm_scan_fail) {
        WLAN_REASON_CODE reason{};
        if (code == wlan_notification_acm_scan_fail && message->pData && message->dwDataSize >= sizeof(reason))
            std::memcpy(&reason, message->pData, sizeof(reason));
        std::uint64_t expected = 0;
        const auto outcome = (std::uint64_t(reason) << 32) | code;
        if (event.outcome.compare_exchange_strong(expected, outcome)) SetEvent(event.complete);
    }
}

void run_scan(const GUID& id, Snapshot& result) {
    std::unique_ptr<void, decltype(&CloseHandle)> signal(CreateEventW(nullptr, TRUE, FALSE, nullptr), CloseHandle);
    if (!signal) result.scan_subscription_error = GetLastError();
    ScanEvent event{signal.get(), id};
    HANDLE raw = nullptr;
    DWORD version = 0;
    result.scan = Scan::failed;
    result.scan_error = wlan().open_handle(2, nullptr, &version, &raw);
    if (result.scan_error != ERROR_SUCCESS) return;
    // Close the notification handle before its callback context or event is destroyed.
    WlanHandle handle(raw);
    if (signal)
        result.scan_subscription_error = wlan().register_notification(handle.get(), WLAN_NOTIFICATION_SOURCE_ACM, FALSE,
                                                                      scan_notification, &event, nullptr, nullptr);
    const bool subscribed = signal && !result.scan_subscription_error;
    result.scan_start_filetime = filetime_now();
    event.accepting = true;
    result.scan_error = wlan().scan(handle.get(), &id, nullptr, nullptr, nullptr);
    if (result.scan_error == ERROR_SUCCESS) {
        constexpr DWORD scan_wait_ms = 10000;
        if (!subscribed) Sleep(scan_wait_ms);
        const auto wait = subscribed ? WaitForSingleObject(signal.get(), scan_wait_ms) : WAIT_TIMEOUT;
        if (wait == WAIT_FAILED) result.scan_wait_error = GetLastError();
        if (wait == WAIT_TIMEOUT) result.scan_wait_error = ERROR_TIMEOUT;
        result.scan = Scan::unconfirmed;
        if (wait == WAIT_OBJECT_0) {
            const auto outcome = event.outcome.load();
            result.scan = static_cast<DWORD>(outcome) == wlan_notification_acm_scan_complete ? Scan::complete : Scan::failed;
            result.scan_reason = static_cast<DWORD>(outcome >> 32);
        }
    }
    event.accepting = false;
    if (subscribed)
        wlan().register_notification(handle.get(), WLAN_NOTIFICATION_SOURCE_NONE, FALSE, nullptr, nullptr, nullptr, nullptr);
}

void read_connection(HANDLE handle, const Adapter& adapter, Snapshot& result) {
    if (adapter.state != wlan_interface_state_connected &&
        adapter.state != wlan_interface_state_ad_hoc_network_formed) return;
    auto current = query<WLAN_CONNECTION_ATTRIBUTES>(handle, adapter.id, wlan_intf_opcode_current_connection,
                                                     result.connection_error);
    if (!current) return;
    const auto& link = current->wlanAssociationAttributes;
    const auto& auth = current->wlanSecurityAttributes;
    DWORD channel_error = 0;
    const auto channel = query<ULONG>(handle, adapter.id, wlan_intf_opcode_channel_number, channel_error);
    DWORD rssi_error = 0;
    const auto rssi = query<LONG>(handle, adapter.id, wlan_intf_opcode_rssi, rssi_error);
    result.connection = Connection{ssid_text(link.dot11Ssid), mac_text(link.dot11Bssid), link.dot11PhyType,
                                   auth.dot11AuthAlgorithm, auth.dot11CipherAlgorithm, auth.bSecurityEnabled != FALSE,
                                   link.wlanSignalQuality, link.ulRxRate, link.ulTxRate, channel ? *channel : 0,
                                   rssi && *rssi < 0 && *rssi >= -127 ? std::optional<long>(*rssi) : std::nullopt};
}

}  // namespace

MacVendor lookup_vendor(const std::wstring& address) {
    std::wstring mac;
    for (wchar_t c : address) {
        if (c == L':' || c == L'-' || c == L'.') continue;
        if (c >= L'a' && c <= L'f') c -= L'a' - L'A';
        if (!(c >= L'0' && c <= L'9') && !(c >= L'A' && c <= L'F')) return {MacKind::invalid, {}, {}};
        mac += c;
    }
    if (mac.size() != 12 && mac.size() != 6) return {MacKind::invalid, {}, {}};
    const auto low = mac[1] >= L'A' ? mac[1] - L'A' + 10 : mac[1] - L'0';
    if (low & 1) return {MacKind::multicast, {}, {}};
    if (low & 2) return {MacKind::local, {}, {}};
    static const auto vendors = load_vendors();
    for (std::size_t digits : {9, 7, 6}) {
        if (mac.size() < digits) continue;
        auto prefix = mac.substr(0, digits);
        const auto row = vendors.find(prefix);
        if (row != vendors.end()) return {MacKind::registered, row->second, std::move(prefix)};
    }
    return {MacKind::unknown, {}, {}};
}

Snapshot read_wifi(std::optional<GUID> preferred, bool scan, bool link_only) {
    Snapshot result;
    result.interface_error = wlan().error;
    if (result.interface_error) return result;

    HANDLE raw_handle = nullptr;
    DWORD version = 0;
    result.interface_error = wlan().open_handle(2, nullptr, &version, &raw_handle);
    if (result.interface_error) return result;
    WlanHandle handle(raw_handle);
    PWLAN_INTERFACE_INFO_LIST raw_interfaces = nullptr;
    result.interface_error = wlan().enum_interfaces(handle.get(), nullptr, &raw_interfaces);
    WlanData<WLAN_INTERFACE_INFO_LIST> interfaces(raw_interfaces);
    if (result.interface_error || !interfaces) return result;

    for (DWORD i = 0; i < interfaces->dwNumberOfItems; ++i) {
        const auto& row = interfaces->InterfaceInfo[i];
        result.adapters.push_back({row.InterfaceGuid, row.strInterfaceDescription, row.isState});
    }
    if (result.adapters.empty()) return result;
    auto selected = result.adapters.end();
    if (preferred) {
        selected = std::find_if(result.adapters.begin(), result.adapters.end(), [&](const Adapter& item) {
            return IsEqualGUID(item.id, *preferred);
        });
    }
    if (selected == result.adapters.end()) {
        selected = std::find_if(result.adapters.begin(), result.adapters.end(), [](const Adapter& item) {
            return item.state == wlan_interface_state_connected ||
                   item.state == wlan_interface_state_ad_hoc_network_formed;
        });
    }
    if (selected == result.adapters.end()) selected = result.adapters.begin();
    result.selected = static_cast<int>(selected - result.adapters.begin());

    DWORD ignored = 0;
    const auto radio = query<WLAN_RADIO_STATE>(handle.get(), selected->id, wlan_intf_opcode_radio_state, ignored);
    if (radio && radio->dwNumberOfPhys && radio->dwNumberOfPhys <= std::size(radio->PhyRadioState)) {
        const auto* begin = radio->PhyRadioState;
        result.no_radio = std::all_of(begin, begin + radio->dwNumberOfPhys, [](const WLAN_PHY_RADIO_STATE& phy) {
            return phy.dot11SoftwareRadioState == dot11_radio_state_off ||
                   phy.dot11HardwareRadioState == dot11_radio_state_off;
        });
    }
    if (result.no_radio) return result;

    if (scan) run_scan(selected->id, result);
    // Enumeration before scanning chose the adapter. Recheck link state after the wait.
    auto state = query<WLAN_INTERFACE_STATE>(handle.get(), selected->id, wlan_intf_opcode_interface_state, ignored);
    if (state) selected->state = *state;
    read_connection(handle.get(), *selected, result);
    if (link_only) return result;
    if (selected->state == wlan_interface_state_connected || selected->state == wlan_interface_state_ad_hoc_network_formed)
        read_ip(selected->id, result);

    PWLAN_AVAILABLE_NETWORK_LIST raw_networks = nullptr;
    result.network_error = wlan().get_networks(handle.get(), &selected->id, 0, nullptr, &raw_networks);
    WlanData<WLAN_AVAILABLE_NETWORK_LIST> networks(raw_networks);
    if (networks && !result.network_error) {
        for (DWORD i = 0; i < networks->dwNumberOfItems; ++i) {
            const auto& row = networks->Network[i];
            result.networks.push_back({ssid_text(row.dot11Ssid), row.wlanSignalQuality, row.uNumberOfBssids,
                                       (row.dwFlags & WLAN_AVAILABLE_NETWORK_CONNECTED) != 0,
                                       row.dot11DefaultAuthAlgorithm, row.dot11DefaultCipherAlgorithm,
                                       row.bSecurityEnabled != FALSE});
        }
        std::stable_sort(result.networks.begin(), result.networks.end(), [](const Network& a, const Network& b) {
            return std::tie(a.connected, a.quality) > std::tie(b.connected, b.quality);
        });
    }

    PWLAN_BSS_LIST raw_bss = nullptr;
    result.bss_error = wlan().get_bss_list(handle.get(), &selected->id, nullptr, dot11_BSS_type_any,
                                          FALSE, nullptr, &raw_bss);
    WlanData<WLAN_BSS_LIST> bss(raw_bss);
    if (bss && !result.bss_error) {
        const auto header = offsetof(WLAN_BSS_LIST, wlanBssEntries);
        const auto bytes = bss->dwTotalSize;
        if (bytes < header || bss->dwNumberOfItems > (bytes - header) / sizeof(WLAN_BSS_ENTRY)) {
            result.bss_error = ERROR_INVALID_DATA;
            return result;
        }
        const auto now = filetime_now();
        for (DWORD i = 0; i < bss->dwNumberOfItems; ++i) {
            const auto& row = bss->wlanBssEntries[i];
            const auto channel = channel_from_frequency(static_cast<int>(row.ulChCenterFrequency));
            const auto mac = mac_text(row.dot11Bssid);
            const bool dated = row.ullHostTimestamp && row.ullHostTimestamp <= now;
            const bool recent = dated && result.scan_start_filetime && !result.scan_error &&
                                row.ullHostTimestamp >= result.scan_start_filetime;
            const auto age = dated ? std::optional<std::uint64_t>((now - row.ullHostTimestamp) / 10000) : std::nullopt;
            result.scan_observations += recent;
            result.access_points.push_back({ssid_text(row.dot11Ssid), {mac, channel, row.lRssi},
                                            (row.usCapabilityInformation & 0x10) != 0, row.dot11BssPhyType,
                                            age, recent, lookup_vendor(mac).name, dated ? row.ullHostTimestamp : 0});
        }
        std::stable_sort(result.access_points.begin(), result.access_points.end(), [](const auto& a, const auto& b) {
            return a.measurement.rssi > b.measurement.rssi;
        });
    }
    return result;
}

std::wstring phy_name(DOT11_PHY_TYPE phy) {
    switch (static_cast<unsigned>(phy)) {
        case 1: return L"FHSS";
        case 2: return L"DSSS";
        case 3: return L"802.11 IR";
        case 4: return L"802.11a";
        case 5: return L"802.11b";
        case 6: return L"802.11g";
        case 7: return L"Wi-Fi 4 (802.11n)";
        case 8: return L"Wi-Fi 5 (802.11ac)";
        case 9: return L"802.11ad";
        case 10: return L"Wi-Fi 6 / 6E (802.11ax)";
        case 11: return L"Wi-Fi 7 (802.11be)";
        default: return L"\u2014";
    }
}

std::wstring security_name(DOT11_AUTH_ALGORITHM auth, DOT11_CIPHER_ALGORITHM cipher, bool secured) {
    switch (static_cast<unsigned>(auth)) {
        case 1:
        case 2:
            if (!secured) return L"Open";
            if (cipher == DOT11_CIPHER_ALGO_WEP || cipher == DOT11_CIPHER_ALGO_WEP40 ||
                cipher == DOT11_CIPHER_ALGO_WEP104) return L"WEP";
            return L"Secured";
        case 3: return L"WPA Enterprise";
        case 4: return L"WPA Personal";
        case 5: return L"WPA-None";
        case 6: return L"WPA2 Enterprise";
        case 7: return L"WPA2 Personal";
        case 8: return L"WPA3 Enterprise 192-bit";
        case 9: return L"WPA3 Personal";
        case 10: return L"Enhanced Open (OWE)";
        case 11: return L"WPA3 Enterprise";
        default: return secured ? L"Secured" : L"Open";
    }
}

std::wstring ipv4_text(std::uint32_t address) {
    IN_ADDR ip{};
    ip.s_addr = htonl(address);
    wchar_t text[INET_ADDRSTRLEN];
    const auto* written = InetNtopW(AF_INET, &ip, text, std::size(text));
    return written ? written : L"";
}

std::optional<std::uint32_t> parse_ipv4(const std::wstring& text) {
    IN_ADDR ip{};
    if (InetPtonW(AF_INET, text.c_str(), &ip) != 1) return {};
    return ntohl(ip.s_addr);
}

std::vector<std::wstring> resolve_host(const std::wstring& host, int& error) {
    WSADATA ws{};
    error = WSAStartup(MAKEWORD(2, 2), &ws);
    std::vector<std::wstring> result;
    if (error) return result;
    ADDRINFOW hints{};
    hints.ai_family = AF_UNSPEC;
    hints.ai_socktype = SOCK_STREAM;
    PADDRINFOW entries = nullptr;
    error = GetAddrInfoW(host.c_str(), nullptr, &hints, &entries);
    if (!error) {
        std::set<std::wstring> seen;
        for (auto* entry = entries; entry; entry = entry->ai_next) {
            auto address = socket_address(entry->ai_addr, static_cast<int>(entry->ai_addrlen));
            if (!address.empty() && seen.insert(address).second) result.push_back(std::move(address));
        }
        FreeAddrInfoW(entries);
    }
    WSACleanup();
    return result;
}

}  // namespace wifi
