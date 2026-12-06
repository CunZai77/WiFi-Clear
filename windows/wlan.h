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
    Scan scan{Scan::cache};
    std::wstring ipv4;
    std::wstring gateways;
    std::optional<Connection> connection;
    std::vector<Network> networks;
    std::vector<AccessPoint> access_points;
};

Snapshot read_wifi(std::optional<GUID> preferred, bool scan);
std::wstring phy_name(DOT11_PHY_TYPE phy);
std::wstring security_name(DOT11_AUTH_ALGORITHM auth, DOT11_CIPHER_ALGORITHM cipher, bool secured);
std::wstring ipv4_text(std::uint32_t address);
std::optional<std::uint32_t> parse_ipv4(const std::wstring& text);
std::vector<std::wstring> resolve_host(const std::wstring& host, int& error);

constexpr DWORD radio_off = 0x80342002;

}  // namespace wifi
