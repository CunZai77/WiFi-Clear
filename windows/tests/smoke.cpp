// Run against the packaged GUI in an English Windows session or Wine.
#include <windows.h>
#include <commctrl.h>
#include <shellapi.h>

#include <cstdio>
#include <cwchar>
#include <iterator>
#include <string>

namespace {

struct AppWindow {
    DWORD pid;
    const wchar_t* class_name;
    HWND window{};
};

BOOL CALLBACK find_window(HWND window, LPARAM context) {
    auto& target = *reinterpret_cast<AppWindow*>(context);
    DWORD pid = 0;
    GetWindowThreadProcessId(window, &pid);
    wchar_t name[64];
    if (pid == target.pid && GetClassNameW(window, name, 64) && std::wcscmp(name, target.class_name) == 0) {
        target.window = window;
        return FALSE;
    }
    return TRUE;
}

template <typename Predicate> bool wait_until(Predicate predicate, DWORD timeout = 12000) {
    const auto end = GetTickCount64() + timeout;
    do {
        if (predicate()) return true;
        Sleep(30);
    } while (GetTickCount64() < end);
    return false;
}

std::wstring text(HWND control) {
    wchar_t value[1024]{};
    SendMessageW(control, WM_GETTEXT, std::size(value), reinterpret_cast<LPARAM>(value));
    return value;
}

void set_text(HWND control, const wchar_t* value) {
    SendMessageW(control, WM_SETTEXT, 0, reinterpret_cast<LPARAM>(value));
}

void click(HWND app, int id) {
    SendMessageW(app, WM_COMMAND, MAKEWPARAM(id, BN_CLICKED),
                 reinterpret_cast<LPARAM>(GetDlgItem(app, id)));
}

void select(HWND app, int id, int index) {
    const auto control = GetDlgItem(app, id);
    SendMessageW(control, CB_SETCURSEL, index, 0);
    SendMessageW(app, WM_COMMAND, MAKEWPARAM(id, CBN_SELCHANGE), reinterpret_cast<LPARAM>(control));
}

bool check(HWND app, const wchar_t* resolver_input) {
    const HWND refresh = GetDlgItem(app, 101);
    const HWND rescan = GetDlgItem(app, 102);
    if (!wait_until([&] { return IsWindowEnabled(refresh); })) return false;
    click(app, 101);
    if (!wait_until([&] { return IsWindowEnabled(refresh); })) return false;
    click(app, 102);
    if (!wait_until([&] { return IsWindowEnabled(rescan); })) return false;
    std::wprintf(L"WLAN status: %ls\n", text(GetDlgItem(app, 118)).c_str());
    click(app, 106);
    const HWND nearby = GetDlgItem(app, 109);
    if (!IsWindowVisible(nearby) || SendMessageW(nearby, CB_GETCOUNT, 0, 0) != 2) return false;
    SendMessageW(nearby, CB_SETCURSEL, 1, 0);
    SendMessageW(app, WM_COMMAND, MAKEWPARAM(109, CBN_SELCHANGE), reinterpret_cast<LPARAM>(nearby));
    click(app, 107);
    if (IsWindowVisible(nearby)) return false;
    click(app, 108);

    const HWND dns = GetDlgItem(app, 110);
    const HWND subnet = GetDlgItem(app, 111);
    if (!IsWindowVisible(dns) || !IsWindowVisible(subnet)) return false;
    set_text(GetDlgItem(app, 114), resolver_input);
    click(app, 110);
    if (!wait_until([&] { return IsWindowEnabled(dns); })) return false;
    const auto dns_result = text(GetDlgItem(app, 116));
    if (dns_result.find(L"127.0.0.1") == std::wstring::npos &&
        dns_result.find(L"::1") == std::wstring::npos) {
        std::fwprintf(stderr, L"Unexpected DNS result: %ls\n", dns_result.c_str());
        return false;
    }

    set_text(GetDlgItem(app, 115), L"192.168.1.42/24");
    click(app, 111);
    const auto result = text(GetDlgItem(app, 117));
    if (result.find(L"192.168.1.0/24") == std::wstring::npos ||
        result.find(L"255.255.255.0") == std::wstring::npos ||
        result.find(L"254") == std::wstring::npos) {
        std::fwprintf(stderr, L"Unexpected subnet result: %ls\n", result.c_str());
        return false;
    }
    set_text(GetDlgItem(app, 115), L"192.168.1.42/33");
    click(app, 111);
    if (text(GetDlgItem(app, 117)).find(L"/32") == std::wstring::npos) return false;
    set_text(GetDlgItem(app, 115), L"192.168.1.42/255.255.255.0");
    click(app, 111);
    if (text(GetDlgItem(app, 117)).find(L"192.168.1.0/24") == std::wstring::npos) return false;
    click(app, 119);
    const auto run = GetDlgItem(app, 122);
    const auto output = GetDlgItem(app, 125);
    const auto input = GetDlgItem(app, 121);
    if (!IsWindowVisible(run) || IsWindowVisible(dns)) return false;
    set_text(input, L"127.0.0.1");
    click(app, 122);
    if (!wait_until([&] { return text(output).find(L"reply") != std::wstring::npos; })) return false;
    click(app, 123);
    if (!wait_until([&] { return IsWindowEnabled(run); }) || text(output).find(L"Stopped") == std::wstring::npos) return false;
    select(app, 120, 1);
    click(app, 122);
    if (!wait_until([&] { return IsWindowEnabled(run); }) ||
        text(output).find(L"Destination replied") == std::wstring::npos) return false;
    select(app, 120, 3);
    set_text(input, L"localhost,UNSUPPORTED");
    click(app, 122);
    if (!wait_until([&] { return IsWindowEnabled(run); }) || text(output).find(L"record type") == std::wstring::npos) return false;
    select(app, 120, 7);
    set_text(input, L"00:00:0C:00:00:00");
    click(app, 122);
    if (!wait_until([&] { return IsWindowEnabled(run); }) || text(output).find(L"Cisco") == std::wstring::npos) return false;
    select(app, 120, 12);
    set_text(input, L"8,1,1,20");
    click(app, 122);
    if (!wait_until([&] { return IsWindowEnabled(run); }) || text(output).find(L"108.00 GB") == std::wstring::npos) return false;
    click(app, 105);
    return !IsWindowVisible(dns) && !IsWindowVisible(run);
}

bool icon_size(HICON icon, int width, int height, bool require_32 = true) {
    ICONINFO info{};
    if (!icon || !GetIconInfo(icon, &info)) return false;
    BITMAP bitmap{};
    const bool matches = info.hbmColor && GetObjectW(info.hbmColor, sizeof(bitmap), &bitmap) &&
                         bitmap.bmWidth == width && bitmap.bmHeight == height && (!require_32 || bitmap.bmBitsPixel == 32);
    if (info.hbmColor) DeleteObject(info.hbmColor);
    if (info.hbmMask) DeleteObject(info.hbmMask);
    return matches;
}

bool check_icon_group(const wchar_t* exe) {
    const auto image = LoadLibraryExW(exe, nullptr, LOAD_LIBRARY_AS_DATAFILE | LOAD_LIBRARY_AS_IMAGE_RESOURCE);
    if (!image) return false;
    const auto group = FindResourceW(image, MAKEINTRESOURCEW(101), RT_GROUP_ICON);
    const auto size = group ? SizeofResource(image, group) : 0;
    auto* data = group ? static_cast<BYTE*>(LockResource(LoadResource(image, group))) : nullptr;
    bool valid = data && size >= 6 && (size - 6) % 14 == 0;
    for (const int requested : {16, 20, 24, 32, 48, 256}) {
        if (!valid) break;
        const auto id = LookupIconIdFromDirectoryEx(data, TRUE, requested, requested, LR_DEFAULTCOLOR);
        const auto dimension = requested == 256 ? 0 : requested;
        bool exact = false;
        for (DWORD offset = 6; offset < size; offset += 14) {
            const auto frame = data + offset;
            if (frame[0] == dimension && frame[1] == dimension && (frame[12] | (frame[13] << 8)) == id) {
                exact = true;
                break;
            }
        }
        valid = exact;
    }
    FreeLibrary(image);
    if (valid) std::wprintf(L"Windows icon group selected exact 16/20/24/32/48/256 px frames.\n");
    return valid;
}

bool check_icons(HWND app, const wchar_t* exe) {
    const auto check_window = [&](WPARAM kind, UINT dpi, UINT actual_dpi) {
        const bool small = kind != ICON_BIG;
        const auto width = GetSystemMetricsForDpi(small ? SM_CXSMICON : SM_CXICON, actual_dpi);
        const auto height = GetSystemMetricsForDpi(small ? SM_CYSMICON : SM_CYICON, actual_dpi);
        const auto icon = reinterpret_cast<HICON>(SendMessageW(app, WM_GETICON, kind, dpi));
        return icon_size(icon, width, height);
    };
    const auto dpi = GetDpiForWindow(app);
    if (!dpi || !check_window(ICON_SMALL, 0, dpi) || !check_window(ICON_BIG, 0, dpi)) return false;
    for (const UINT requested : {96, 120, 144, 192}) {
        if (!check_window(ICON_SMALL, requested, requested) || !check_window(ICON_BIG, requested, requested)) return false;
    }
    std::wprintf(L"Native small and large caption icon handles passed at window DPI and at 96/120/144/192 DPI.\n");
    if (!check_icon_group(exe)) return false;
    HICON large = nullptr, small = nullptr;
    SetLastError(ERROR_SUCCESS);
    const UINT count = ExtractIconExW(exe, 0, &large, &small, 1);
    const auto error = GetLastError();
    const bool shell = count && count != UINT_MAX && icon_size(small, GetSystemMetrics(SM_CXSMICON), GetSystemMetrics(SM_CYSMICON), false) &&
                       icon_size(large, GetSystemMetrics(SM_CXICON), GetSystemMetrics(SM_CYICON), false);
    if (large) DestroyIcon(large);
    if (small) DestroyIcon(small);
    if (shell) std::wprintf(L"Windows shell extracted small and large icons from the packaged EXE.\n");
    else std::wprintf(L"Shell icon extraction failed. Count %u, Windows error %lu.\n", count, error);
    return shell;
}

}  // namespace

int wmain(int argc, wchar_t** argv) {
    if (argc < 2 || argc > 5) {
        std::fputs("Usage: smoke.exe path-to-WiFi-Clear.exe [localhost|127.0.0.1] [--expect-webview|--expect-fallback|--expect-preview-fallback] [--check-icons]\n", stderr);
        return 2;
    }
    const bool icons = argc >= 4 && std::wcscmp(argv[argc - 1], L"--check-icons") == 0;
    const std::wstring mode = argc >= 4 && !(argc == 4 && icons) ? argv[3] : L"";
    if (argc == 5 && !icons) return 2;
    const bool web = mode == L"--expect-webview";
    if (!mode.empty() && !web && mode != L"--expect-fallback" && mode != L"--expect-preview-fallback") return 2;
    SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX);
    const HANDLE image = CreateFileW(argv[1], GENERIC_READ, FILE_SHARE_READ, nullptr,
                                     OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
    if (image == INVALID_HANDLE_VALUE) {
        std::fprintf(stderr, "Could not open the EXE. Win32 error: %lu.\n", GetLastError());
        return 1;
    }
    const HANDLE mapped = CreateFileMappingW(image, nullptr, PAGE_READONLY | SEC_IMAGE, 0, 0, nullptr);
    const DWORD mapping_error = mapped ? ERROR_SUCCESS : GetLastError();
    if (mapped) CloseHandle(mapped);
    CloseHandle(image);
    if (mapping_error) {
        std::fprintf(stderr, "Windows rejected the executable image. Win32 error: %lu.\n", mapping_error);
        return 1;
    }
    std::wprintf(L"SEC_IMAGE mapping succeeded.\n");
    std::fflush(stdout);
    STARTUPINFOW startup{};
    startup.cb = sizeof(startup);
    PROCESS_INFORMATION process{};
    auto command = L"\"" + std::wstring(argv[1]) + L"\"";
    if (web || mode == L"--expect-fallback") command += L" --webview-fixture";
    if (!CreateProcessW(argv[1], command.data(), nullptr, nullptr, FALSE, 0, nullptr, nullptr, &startup, &process)) {
        std::fprintf(stderr, "Launch failed with Windows error %lu.\n", GetLastError());
        return 1;
    }
    CloseHandle(process.hThread);

    AppWindow target{process.dwProcessId, web ? L"WiFiClearWebDesktop" : L"WiFiClearDesktop"};
    wait_until([&] {
        EnumWindows(find_window, reinterpret_cast<LPARAM>(&target));
        return (target.window && IsWindowVisible(target.window)) ||
               WaitForSingleObject(process.hProcess, 0) == WAIT_OBJECT_0;
    }, 22000);
    const bool appeared = target.window && IsWindowVisible(target.window);
    const bool passed = appeared && (!icons || check_icons(target.window, argv[1])) &&
        (web ? wait_until([&] { return text(target.window) == L"WEBVIEW_FIXTURE_PASS"; }, 22000)
                                         : check(target.window, argc >= 3 ? argv[2] : L"localhost"));
    if (appeared) SendMessageW(target.window, WM_CLOSE, 0, 0);
    if (WaitForSingleObject(process.hProcess, 4000) != WAIT_OBJECT_0) TerminateProcess(process.hProcess, 1);
    DWORD exit_code = 1;
    GetExitCodeProcess(process.hProcess, &exit_code);
    CloseHandle(process.hProcess);
    if (!passed || exit_code != 0) {
        std::fprintf(stderr, "GUI smoke test failed. Window appeared: %d. Process exit code: 0x%08lx.\n", appeared, exit_code);
        return 1;
    }
    if (web) std::wprintf(L"WebView2 host fixture completed successfully.\n");
    else std::wprintf(L"GUI startup, refresh/rescan, navigation, resolver, subnet masks, continuous Ping and Stop, IPv4 trace, DNS validation, embedded OUI and storage calculator passed.\n");
    return 0;
}
