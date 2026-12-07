#pragma once

#include <cmath>
#include <optional>
#include <cstdint>

namespace wifi {

inline std::optional<unsigned> mask_prefix(std::uint32_t mask) {
    unsigned prefix = 0;
    for (; mask & 0x80000000U; mask <<= 1) ++prefix;
    if (mask) return {};
    return prefix;
}

enum class IpClass { unspecified, loopback, private_use, link_local, multicast, broadcast, reserved, shared, documentation, benchmark, global };

inline IpClass classify_ipv4(std::uint32_t address) {
    if (!address) return IpClass::unspecified;
    if (address == UINT32_MAX) return IpClass::broadcast;
    const auto a = address >> 24;
    if (a == 127) return IpClass::loopback;
    if (a == 10 || address >> 20 == 0xAC1 || address >> 16 == 0xC0A8) return IpClass::private_use;
    if (address >> 16 == 0xA9FE) return IpClass::link_local;
    if (address >> 22 == 0x191) return IpClass::shared;
    if (a >= 224 && a < 240) return IpClass::multicast;
    if (!a || a >= 240) return IpClass::reserved;
    const auto prefix = address >> 8;
    if (prefix == 0xC00002 || prefix == 0xC63364 || prefix == 0xCB0071) return IpClass::documentation;
    if (address >> 17 == 0x6309) return IpClass::benchmark;
    if (prefix == 0xC00000) return IpClass::reserved;
    return IpClass::global;
}

struct PoeBudget { double required, available; bool pass; };

inline std::optional<PoeBudget> poe_budget(unsigned standard, double watts, unsigned count,
                                           double budget, unsigned ports, double reserve) {
    const double source[] = {15.4, 30, 60, 90};
    const double device[] = {12.95, 25.5, 51, 71.3};
    if (standard >= 4 || !std::isfinite(watts) || watts < .1 || watts > 200 || !count || count > 96 ||
        !std::isfinite(budget) || budget < 1 || budget > 10000 || !ports || ports > 96 ||
        !std::isfinite(reserve) || reserve < 0 || reserve > 50) return {};
    const double required = watts * count * source[standard] / device[standard];
    const double available = budget * (1 - reserve / 100);
    return PoeBudget{required, available, watts <= device[standard] && count <= ports && required <= available};
}

struct BridgePath { double radius, clearance, curvature, height, free_space_loss; };

inline std::optional<BridgePath> bridge_path(double km, double ghz, double obstacle, double factor, double clearance) {
    if (!std::isfinite(km) || km < .01 || km > 100 || !std::isfinite(ghz) || ghz < .1 || ghz > 100 ||
        !std::isfinite(obstacle) || obstacle < 0 || obstacle > 1000 || !std::isfinite(factor) || factor < .5 || factor > 3 ||
        !std::isfinite(clearance) || clearance < 60 || clearance > 100) return {};
    const double radius = 8.66 * std::sqrt(km / ghz);
    const double margin = radius * clearance / 100;
    const double curvature = km * km / (51 * factor);
    return BridgePath{radius, margin, curvature, obstacle + margin + curvature,
                      92.45 + 20 * std::log10(km) + 20 * std::log10(ghz)};
}

inline std::optional<double> recording_gb(double mbps, unsigned count, double days, double reserve) {
    if (!std::isfinite(mbps) || mbps < .001 || mbps > 1000 || !count || count > 1000000 ||
        !std::isfinite(days) || days < .001 || days > 1000000 || !std::isfinite(reserve) || reserve < 0 || reserve > 90) return {};
    return mbps * count * days * 86400 / 8000 / (1 - reserve / 100);
}

struct Optics { double focal_mm, horizontal_degrees; };

inline std::optional<Optics> focal_length(double sensor_mm, double distance_m, double width_m) {
    if (!std::isfinite(sensor_mm) || sensor_mm < .01 || sensor_mm > 100 ||
        !std::isfinite(distance_m) || distance_m < .01 || distance_m > 100000 ||
        !std::isfinite(width_m) || width_m < .01 || width_m > 100000) return {};
    const double focal = sensor_mm * distance_m / width_m;
    return Optics{focal, 360 * std::atan(sensor_mm / (2 * focal)) / std::acos(-1)};
}

inline std::optional<double> link_budget(double main_mbps, unsigned main_count, double sub_mbps,
                                         unsigned sub_count, double overhead) {
    if (!std::isfinite(main_mbps) || main_mbps < 0 || main_mbps > 1000 || main_count > 1000000 ||
        !std::isfinite(sub_mbps) || sub_mbps < 0 || sub_mbps > 1000 || sub_count > 1000000 ||
        !(main_count || sub_count) || !std::isfinite(overhead) || overhead < 0 || overhead > 100) return {};
    return (main_mbps * main_count + sub_mbps * sub_count) * (1 + overhead / 100);
}

}  // namespace wifi
