#pragma once

#include "model.h"

#include <winsock2.h>
#include <windows.h>
#include <wlanapi.h>

#include <optional>

namespace wifi {

struct Adapter {
    GUID id;
    std::wstring name;
    WLAN_INTERFACE_STATE state;
};

struct AccessPoint {
    std::wstring ssid;
    Observation measurement;
    bool privacy;
    DOT11_PHY_TYPE phy;
    std::optional<std::uint64_t> age_ms;
    bool observed_since_request{};
    std::wstring vendor;
    std::uint64_t host_timestamp{};
};

struct Network {
    std::wstring ssid;
    unsigned quality;
    unsigned count;
    bool connected;
    DOT11_AUTH_ALGORITHM auth;
    DOT11_CIPHER_ALGORITHM cipher;
    bool secured;
};

struct Connection {
    std::wstring ssid;
    std::wstring bssid;
    DOT11_PHY_TYPE phy;
    DOT11_AUTH_ALGORITHM auth;
    DOT11_CIPHER_ALGORITHM cipher;
    bool secured;
    unsigned quality;
    unsigned rx_kbps;
    unsigned tx_kbps;
    unsigned channel{};
    std::optional<long> rssi;
};

enum class Scan { cache, complete, failed, unconfirmed };

struct Snapshot {
    std::vector<Adapter> adapters;
    int selected{-1};
    DWORD interface_error{};
    bool no_radio{};
    DWORD connection_error{};
    DWORD network_error{};
    DWORD bss_error{};
    DWORD scan_error{};
    DWORD scan_subscription_error{};
    DWORD scan_reason{};
    DWORD scan_wait_error{};
    std::uint64_t scan_start_filetime{};
    unsigned scan_observations{};
    Scan scan{Scan::cache};
    std::wstring ipv4;
    std::wstring gateways;
    std::vector<std::wstring> dns_servers;
    std::optional<Connection> connection;
    std::vector<Network> networks;
    std::vector<AccessPoint> access_points;
};

Snapshot read_wifi(std::optional<GUID> preferred, bool scan, bool link_only = false);
std::wstring phy_name(DOT11_PHY_TYPE phy);
std::wstring security_name(DOT11_AUTH_ALGORITHM auth, DOT11_CIPHER_ALGORITHM cipher, bool secured);
std::wstring ipv4_text(std::uint32_t address);
std::optional<std::uint32_t> parse_ipv4(const std::wstring& text);
std::vector<std::wstring> resolve_host(const std::wstring& host, int& error);

constexpr DWORD radio_off = 0x80342002;

enum class MacKind { invalid, unknown, registered, local, multicast };
struct MacVendor {
    MacKind kind;
    std::wstring name;
    std::wstring prefix;
};
MacVendor lookup_vendor(const std::wstring& address);

}  // namespace wifi
