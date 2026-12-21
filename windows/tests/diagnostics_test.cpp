#include "../diagnostics.h"

#include <ws2tcpip.h>

#include <cassert>
#include <cstdio>
#include <thread>

int wmain(int argc, wchar_t** argv) {
    using namespace wifi;
    if (argc != 2) return 2;
    const auto geo = https_policy::location("203.0.113.11",
        R"({"success":true,"ip":"203.0.113.11","country":"Test","city":"Example","connection":{"isp":"Lab"}})");
    assert(geo && geo->city == "Example" && geo->isp == "Lab" && geo->region.empty());
    assert(https_policy::location("2001:db8::2", R"({"success":true,"ip":"2001:db8:0:0:0:0:0:2","city":"Test"})"));
    for (const auto* invalid : {"", "{}", "broken", R"({"success":true,"ip":"203.0.113.11"})",
                               R"({"success":false,"ip":"203.0.113.11","city":"Test"})",
                               R"({"success":true,"ip":"203.0.113.12","city":"Other"})",
                               R"({"success":true,"ip":"203.0.113.11","city":"Test"} extra)"}) {
        assert(!https_policy::location("203.0.113.11", invalid));
    }
    if (std::wstring(argv[1]) == L"--ip-only") return 0;
    std::atomic_bool stop{false};
    const std::wstring target = L"https://example.test:443/source";
    assert(https_policy::redirect_resource(target, L"/next?size=10") == L"/next?size=10");
    assert(https_policy::redirect_resource(target, L"https://EXAMPLE.TEST/next") == L"/next");
    for (const auto* redirect : {L"http://example.test/next", L"https://example.test:444/next",
                                L"https://other.test/next", L"//other.test/next", L"/\\other.test",
                                L"https://user@example.test/next", L"/next#fragment"}) {
        assert(!https_policy::redirect_resource(target, redirect));
    }
    assert(!https_policy::body_rate(1, 0.01) && !https_policy::body_rate(100000, 0));
    assert(https_policy::body_rate(1000001, 1) == 8);
    assert(is_ssdp_root_advertisement("HTTP/1.1 200 OK\r\nsT: upnp:ROOTDEVICE\r\n\r\n"));
    assert(!is_ssdp_root_advertisement("NOTIFY * HTTP/1.1\r\nST: upnp:rootdevice\r\n\r\n"));
    assert(!is_ssdp_root_advertisement("HTTP/1.1 301 Moved\r\nST: upnp:rootdevice\r\n\r\n"));
    assert(!is_ssdp_root_advertisement("HTTP/1.1 200 OK\r\nST: ssdp:all\r\n\r\n"));
    assert(!is_ssdp_root_advertisement("HTTP/1.1 200 OK\r\n\r\nST: upnp:rootdevice\r\n"));
    const auto cancelled_browse = browse_local_services(std::atomic_bool{true});
    assert(cancelled_browse.rows.empty() && cancelled_browse.mdns_error == ERROR_CANCELLED &&
           cancelled_browse.ssdp_error == ERROR_CANCELLED);
    assert(valid_target(L"127.0.0.1") && valid_target(L"::1") && valid_target(L"_service._tcp.example"));
    assert(!valid_target(L"-R") && !valid_target(L"localhost /x") && !valid_target(L"localhost\""));
    assert(query_dns(L"localhost", static_cast<DnsType>(255)).error == ERROR_INVALID_PARAMETER);
    assert(query_dns(L"-R", DnsType::a).error == ERROR_INVALID_PARAMETER);
    const auto host = query_dns(L"localhost", DnsType::a);
    if (!host.error) {
        bool loopback = false;
        for (const auto& record : host.records) loopback |= record.data == L"127.0.0.1";
        assert(loopback);
    }
    std::wprintf(L"Typed localhost A status %lu\n", host.error);

    WSADATA data{};
    assert(WSAStartup(MAKEWORD(2, 2), &data) == 0);
    const auto listener = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    assert(listener != INVALID_SOCKET);
    SOCKADDR_IN local{};
    local.sin_family = AF_INET;
    local.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    assert(bind(listener, reinterpret_cast<SOCKADDR*>(&local), sizeof(local)) == 0);
    assert(listen(listener, 1) == 0);
    int size = sizeof(local);
    assert(getsockname(listener, reinterpret_cast<SOCKADDR*>(&local), &size) == 0);
    const auto port = ntohs(local.sin_port);
    const auto tcp = check_tcp(L"127.0.0.1", port, 1000, stop);
    assert(!tcp.error && tcp.address == L"127.0.0.1" && tcp.elapsed_ms);
    closesocket(listener);
    WSACleanup();

    std::vector<Probe> samples;
    const auto collect = [&](const Probe& probe) { samples.push_back(probe); };
    assert(ping(L"127.0.0.1", 200, 500, 2, stop, collect) == ERROR_SUCCESS);
    assert(samples.size() == 2 && samples[0].sent && samples[0].rtt_ms && samples[0].address == L"127.0.0.1");
    assert(samples[1].sequence == 2 && samples[1].time_ms >= samples[0].time_ms);
    assert(ping_csv(samples).find(L",reply,0,") != std::wstring::npos);
    assert(trace(L"127.0.0.1", 2, 500, stop, collect) == ERROR_SUCCESS && samples.size() == 3);
    assert(ping(L"::1", 200, 500, 1, stop, collect) == ERROR_SUCCESS && samples.back().rtt_ms);
    assert(!read_ip_configuration().error);
    const auto route = read_route(L"127.0.0.1");
    assert(!route.error && route.target == L"127.0.0.1" && route.source == L"127.0.0.1" && route.on_link);
    const auto neighbors = read_neighbors();
    assert(neighbors.error == ERROR_SUCCESS || neighbors.error == ERROR_NOT_FOUND);

    wchar_t temp[MAX_PATH]{}, save_path[MAX_PATH]{};
    const auto temp_length = GetTempPathW(MAX_PATH, temp);
    assert(temp_length && temp_length < MAX_PATH && GetTempFileNameW(temp, L"wfc", 0, save_path));
    const std::string bytes(10 * 1024 * 1024, 'x');
    assert(save_utf8_bytes(save_path, bytes));
    assert(!save_utf8_bytes(save_path, bytes + 'x'));
    WIN32_FILE_ATTRIBUTE_DATA metadata{};
    assert(GetFileAttributesExW(save_path, GetFileExInfoStandard, &metadata) && metadata.nFileSizeLow == bytes.size());
    assert(DeleteFileW(save_path));

    assert(benchmark(argv[1], L"-R", 5201, 1, false, stop).error == ERROR_INVALID_PARAMETER);
    const auto upload = benchmark(argv[1], L"127.0.0.1", 5201, 1, false, stop);
    const auto download = benchmark(argv[1], L"127.0.0.1", 5201, 1, true, stop);
    assert(!upload.error && upload.mbps == 25 && upload.bytes == 3125000 && upload.retransmits == 1);
    assert(upload.diagnostics.find("Fixture diagnostic on stderr") != std::string::npos);
    assert(!download.error && download.mbps == 20 && download.intervals.size() == 1 && !download.retransmits);
    const auto rejected = benchmark(argv[1], L"127.0.0.1", 5202, 1, false, stop);
    assert(rejected.error && rejected.failure == BenchmarkFailure::exit && rejected.exit_code == 2);
    std::thread cancel([&] {
        Sleep(700);
        stop = true;
    });
    const auto stopped = benchmark(argv[1], L"127.0.0.1", 5201, 30, false, stop);
    cancel.join();
    assert(stopped.error == ERROR_CANCELLED && stopped.failure == BenchmarkFailure::cancelled);
    std::puts("Windows loopback, HTTPS policy, local discovery validation, 10 MiB export and iPerf3 fixture passed.");
}
