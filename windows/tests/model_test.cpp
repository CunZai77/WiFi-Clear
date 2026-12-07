#include "../model.h"
#include "../calculators.h"

#include <cassert>
#include <iostream>

int main() {
    using namespace wifi;

    assert(channel_from_frequency(2412000).number == 1);
    assert(channel_from_frequency(2484000).number == 14);
    assert(channel_from_frequency(5180000).band == 5);
    assert(channel_from_frequency(5180000).number == 36);
    assert(channel_from_frequency(5935000).number == 2);
    assert(channel_from_frequency(5955000).band == 6);
    assert(channel_from_frequency(7115000).number == 233);
    assert(channel_from_frequency(69120000).number == 6);
    assert(channel_from_frequency(5182300).number == 0);

    const std::vector<Observation> observations{
        {L"A", channel_from_frequency(2412000), -69},
        {L"A", channel_from_frequency(2412000), -56},
        {L"B", channel_from_frequency(2412000), -72},
        {L"C", channel_from_frequency(2437000), -60},
        {L"D", channel_from_frequency(5180000), -33},
        {L"E", channel_from_frequency(0), -48},
    };
    const auto groups = occupancy(observations);
    assert(groups.size() == 3);
    const auto channel_one = groups.at({2412000, 24, 1});
    assert(channel_one.count == 2);
    assert(channel_one.strongest == -56);
    const auto ranked = overlap_24(observations);
    assert(ranked.size() == 3);
    assert((ranked[0] == std::pair{11, 0u}));
    assert((ranked[1] == std::pair{6, 1u}));
    assert((ranked[2] == std::pair{1, 2u}));

    const auto typical = subnet(0xc0a8012a, 24);
    assert(typical.network == 0xc0a80100 && typical.last == 0xc0a801ff);
    assert(typical.mask == 0xffffff00 && typical.hosts == 254);
    assert(typical.first_host == 0xc0a80101 && typical.last_host == 0xc0a801fe);
    const auto internet = subnet(0xc0a8012a, 0);
    assert(internet.hosts == 4294967294 && internet.network == 0 && internet.last == UINT32_MAX);
    const auto point_to_point = subnet(UINT32_MAX, 31);
    assert(point_to_point.hosts == 2 && point_to_point.first_host == UINT32_MAX - 1);
    const auto host = subnet(UINT32_MAX, 32);
    assert(host.hosts == 1 && host.first_host == UINT32_MAX && host.last_host == UINT32_MAX);

    assert(mask_prefix(0) == 0 && mask_prefix(0xffffffff) == 32 && mask_prefix(0xffffff00) == 24);
    assert(!mask_prefix(0xff00ff00));
    assert(classify_ipv4(0xc0000201) == IpClass::documentation);
    assert(classify_ipv4(0xc6120001) == IpClass::benchmark);
    assert(classify_ipv4(0x64400001) == IpClass::shared);
    assert(classify_ipv4(0xac100001) == IpClass::private_use);
    assert(classify_ipv4(0xac200001) == IpClass::global);
    assert(!poe_budget(4, 8, 3, 60, 4, 10));
    assert(poe_budget(0, 8, 3, 60, 4, 10)->pass);
    assert(!poe_budget(0, 14, 1, 120, 4, 10)->pass);
    assert(std::abs(bridge_path(1, 5, 0, 4.0 / 3, 60)->free_space_loss - 106.43) < .02);
    assert(std::abs(*recording_gb(8, 1, 1, 20) - 108) < .01);
    assert(focal_length(6.4, 10, 5)->focal_mm == 12.8);
    assert(std::abs(*link_budget(8, 2, 1, 2, 20) - 21.6) < .01);
    assert(!link_budget(8, 0, 1, 0, 20));
    std::cout << "Channel mapping, overlap, occupancy, IPv4 and engineering calculators passed.\n";
}
