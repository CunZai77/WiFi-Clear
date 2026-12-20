// Test-only stand-in for the process and JSON boundary. It performs no network activity.
#include <windows.h>

#include <cstdio>
#include <cwchar>

int wmain(int argc, wchar_t** argv) {
    if (argc < 8 || std::wcscmp(argv[1], L"-c") || std::wcscmp(argv[2], L"127.0.0.1") ||
        std::wcscmp(argv[3], L"-p") || std::wcscmp(argv[4], L"5201") || std::wcscmp(argv[5], L"-t") ||
        std::wcscmp(argv[7], L"-J") || (argc == 9 && std::wcscmp(argv[8], L"-R"))) return 2;
    if (std::wcscmp(argv[6], L"30") == 0) Sleep(30000);
    std::fputs("Fixture diagnostic on stderr\n", stderr);
    std::puts(R"({"intervals":[{"sum":{"end":1,"bits_per_second":22000000}}],"end":{"sum_sent":{"bits_per_second":25000000,"seconds":1,"bytes":3125000,"retransmits":1},"sum_received":{"bits_per_second":20000000,"seconds":1,"bytes":2500000}}})");
}
