#pragma once

#include <algorithm>
#include <cstdint>
#include <map>
#include <set>
#include <string>
#include <tuple>
#include <vector>

namespace wifi {

struct Channel {
    int band{};
    int number{};
    int khz{};
};

inline Channel channel_from_frequency(int khz) {
    if (khz == 2484000) return {24, 14, khz};
    if (khz == 5935000) return {6, 2, khz};
    if (khz >= 2412000 && khz <= 2472000 && (khz - 2407000) % 5000 == 0)
        return {24, (khz - 2407000) / 5000, khz};
    if (khz >= 4910000 && khz <= 4980000 && (khz - 4000000) % 5000 == 0)
        return {49, (khz - 4000000) / 5000, khz};
    if (khz >= 5005000 && khz <= 5895000 && (khz - 5000000) % 5000 == 0)
        return {5, (khz - 5000000) / 5000, khz};
    if (khz >= 5955000 && khz <= 7115000 && (khz - 5950000) % 5000 == 0)
        return {6, (khz - 5950000) / 5000, khz};
    if (khz >= 58320000 && khz <= 69120000 && (khz - 56160000) % 2160000 == 0)
        return {60, (khz - 56160000) / 2160000, khz};
    return {0, 0, khz};
}

struct Observation {
    std::wstring bssid;
    Channel channel;
    int rssi;
};

struct Occupancy {
    unsigned count{};
    int strongest{};
};

inline std::map<std::tuple<int, int, int>, Occupancy> occupancy(const std::vector<Observation>& observations) {
    std::map<std::tuple<int, int, int>, std::map<std::wstring, int>> signals;
    for (const auto& observation : observations) {
        if (!observation.channel.khz) continue;
        const auto& ch = observation.channel;
        auto& group = signals[{ch.khz, ch.band, ch.number}];
        auto [entry, added] = group.emplace(observation.bssid, observation.rssi);
        if (!added) entry->second = std::max(entry->second, observation.rssi);
    }
    std::map<std::tuple<int, int, int>, Occupancy> result;
    for (const auto& [channel, group] : signals) {
        auto strongest = std::max_element(group.begin(), group.end(), [](const auto& a, const auto& b) {
            return a.second < b.second;
        });
        result[channel] = {static_cast<unsigned>(group.size()), strongest->second};
    }
    return result;
}

inline std::vector<std::pair<int, unsigned>> overlap_24(const std::vector<Observation>& observations) {
    std::vector<std::pair<int, unsigned>> candidates;
    for (int candidate : {1, 6, 11}) {
        std::set<std::wstring> overlapping;
        const int center = 2407000 + 5000 * candidate;
        for (const auto& observation : observations) {
            const int delta = observation.channel.khz - center;
            if (observation.channel.band == 24 && delta > -22000 && delta < 22000)
                overlapping.insert(observation.bssid);
        }
        candidates.emplace_back(candidate, static_cast<unsigned>(overlapping.size()));
    }
    std::stable_sort(candidates.begin(), candidates.end(), [](const auto& a, const auto& b) {
        return a.second < b.second;
    });
    return candidates;
}

struct Subnet {
    std::uint32_t network;
    std::uint32_t last;
    std::uint32_t mask;
    std::uint32_t first_host;
    std::uint32_t last_host;
    std::uint64_t hosts;
};

inline Subnet subnet(std::uint32_t address, unsigned prefix) {
    const std::uint32_t mask = prefix ? UINT32_MAX << (32 - prefix) : 0;
    const std::uint32_t network = address & mask;
    const std::uint32_t last = network | ~mask;
    const std::uint32_t reserved = prefix < 31 ? 1 : 0;
    return {network, last, mask, network + reserved, last - reserved,
            static_cast<std::uint64_t>(last) - network + 1 - 2 * reserved};
}

}  // namespace wifi
