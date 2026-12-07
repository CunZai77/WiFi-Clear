#include "wlan.h"

#include <commctrl.h>
#include <shellapi.h>

#include <chrono>
#include <cwctype>
#include <future>
#include <initializer_list>
#include <thread>

namespace {

using namespace std::chrono_literals;
using wifi::Snapshot;

constexpr wchar_t window_class[] = L"WiFiClearDesktop";
constexpr wchar_t missing[] = L"\u2014";
constexpr COLORREF ink = RGB(20, 28, 23);
constexpr COLORREF muted = RGB(72, 88, 77);
constexpr COLORREF background = RGB(243, 247, 244);
constexpr COLORREF mint = RGB(216, 240, 214);
constexpr COLORREF dark = RGB(28, 40, 32);
constexpr COLORREF light = RGB(239, 248, 239);
constexpr COLORREF green = RGB(111, 224, 154);

enum Id {
    adapter_id = 100, refresh_id, rescan_id, location_id, help_id,
    overview_id, nearby_id, channels_id, tools_id, nearby_mode_id,
    dns_run_id, subnet_run_id, services_id, wifi_settings_id, dns_input_id, subnet_input_id,
    dns_result_id, subnet_result_id, status_id
};

enum class Page { overview, nearby, channels, tools };

enum class Language { english, simplified, traditional };

Language language() {
    const auto lang = GetUserDefaultUILanguage();
    if (PRIMARYLANGID(lang) != LANG_CHINESE) return Language::english;
    return SUBLANGID(lang) == SUBLANG_CHINESE_SIMPLIFIED || SUBLANGID(lang) == SUBLANG_CHINESE_SINGAPORE
               ? Language::simplified : Language::traditional;
}

std::wstring tr(const wchar_t* english, const wchar_t* chinese) {
    static const auto selected = language();
    if (selected == Language::english) return english;
    if (selected == Language::simplified) return chinese;
    wchar_t text[512];
    return LCMapStringW(MAKELCID(MAKELANGID(LANG_CHINESE, SUBLANG_CHINESE_TRADITIONAL), SORT_DEFAULT),
                       LCMAP_TRADITIONAL_CHINESE, chinese, -1, text, static_cast<int>(std::size(text)))
               ? text : chinese;
}

std::wstring number(unsigned long long value) { return std::to_wstring(value); }

std::wstring named_ssid(const std::wstring& name) {
    return name.empty() ? tr(L"(hidden SSID)", L"（隐藏 SSID）") : name;
}

std::wstring band(int value) {
    switch (value) {
        case 24: return L"2.4 GHz";
        case 49: return L"4.9 GHz";
        case 5: return L"5 GHz";
        case 6: return L"6 GHz";
        case 60: return L"60 GHz";
        default: return missing;
    }
}

std::wstring frequency(int khz) {
    if (khz <= 0) return missing;
    return number(static_cast<unsigned>(khz / 1000)) + L" MHz";
}

std::wstring speed(unsigned kbps) {
    if (!kbps) return missing;
    wchar_t text[32];
    std::swprintf(text, std::size(text), L"%.1f Mbps", kbps / 1000.0);
    return text;
}

std::wstring trim(const std::wstring& input) {
    auto first = std::find_if_not(input.begin(), input.end(), [](wchar_t c) { return std::iswspace(c); });
    auto last = std::find_if_not(input.rbegin(), input.rend(), [](wchar_t c) { return std::iswspace(c); }).base();
    return first < last ? std::wstring(first, last) : L"";
}

std::wstring error_code(DWORD code) {
    return L" (" + number(code) + L")";
}

bool service_error(DWORD code) {
    return code == ERROR_SERVICE_NOT_ACTIVE || code == ERROR_SERVICE_DISABLED ||
           code == RPC_S_SERVER_UNAVAILABLE || code == RPC_S_UNKNOWN_IF ||
           code == ERROR_SERVICE_DOES_NOT_EXIST;
}

std::wstring wlan_error(DWORD error) {
    if (error == ERROR_MOD_NOT_FOUND || error == ERROR_PROC_NOT_FOUND || error == ERROR_BAD_EXE_FORMAT ||
        error == ERROR_INVALID_DLL || error == ERROR_DLL_INIT_FAILED)
        return tr(L"Windows could not load its Wi-Fi component. Check Windows Update and the wireless adapter driver. Tools are available.",
                  L"Windows 无法加载 Wi‑Fi 组件。请检查 Windows 更新和无线网卡驱动。工具页仍可使用。") + error_code(error);
    if (error == ERROR_ACCESS_DENIED)
        return tr(L"Wi-Fi access was denied. Open Location settings, turn on Location services and allow desktop app access where shown. Then refresh.",
                  L"Wi‑Fi 访问被拒绝。请打开位置设置，开启位置服务，并在有此选项时允许桌面应用访问，然后刷新。");
    if (service_error(error))
        return tr(L"WLAN AutoConfig is unavailable. Open Services and start WLAN AutoConfig, then refresh.",
                  L"WLAN AutoConfig 服务不可用。请打开服务，启动 WLAN AutoConfig，然后刷新。") + error_code(error);
    if (error == wifi::radio_off)
        return tr(L"The Wi-Fi radio is off. Turn on Wi-Fi, disable Airplane mode and check the adapter’s hardware switch.",
                  L"Wi‑Fi 无线电已关闭。请开启 Wi‑Fi、关闭飞行模式，并检查无线网卡的硬件开关。");
    if (error == ERROR_NOT_SUPPORTED || error == ERROR_CALL_NOT_IMPLEMENTED)
        return tr(L"The WLAN operation is unavailable. Check WLAN AutoConfig in Services and verify the Wi-Fi adapter and driver.",
                  L"WLAN 操作不可用。请在服务中检查 WLAN AutoConfig，并检查无线网卡和驱动。") + error_code(error);
    return tr(L"Windows could not read the WLAN data. Refresh, or check the adapter and driver.",
              L"Windows 无法读取 WLAN 数据。请刷新，或检查无线网卡和驱动。") + error_code(error);
}

template <typename Work>
auto background_job(Work work) {
    std::packaged_task<decltype(work())()> task(std::move(work));
    auto result = task.get_future();
    std::thread(std::move(task)).detach();
    return result;
}

struct DnsResult {
    int error{};
    std::vector<std::wstring> addresses;
};

class Window {
public:
    bool create(HINSTANCE instance, int show);
    static LRESULT CALLBACK dispatch(HWND hwnd, UINT msg, WPARAM wparam, LPARAM lparam);

private:
    LRESULT handle(UINT msg, WPARAM wparam, LPARAM lparam);
    HWND add(const wchar_t* kind, const std::wstring& label, DWORD style = 0, int id = 0,
             DWORD extended = 0) const;
    void controls();
    void fonts();
    void layout();
    void watch_jobs();
    void request(bool scan, std::optional<GUID> preferred = {});
    void render();
    void view_overview();
    void view_nearby();
    void view_channels();
    void command(int id, int event);
    void table_columns(std::initializer_list<std::pair<std::wstring, int>> columns);
    void table_row(std::initializer_list<std::wstring> cells);
    void open_settings(const wchar_t* destination);
    std::wstring global_status() const;
    std::wstring page_status(DWORD error, bool empty) const;

    HWND hwnd_{}, title_{}, adapter_label_{}, adapters_{}, refresh_{}, rescan_{}, location_{}, services_{},
        wifi_settings_{}, help_{}, overview_{}, nearby_{}, channels_{}, tools_{}, status_{}, card_{},
        quality_{}, summary_{}, table_{}, nearby_mode_{}, dns_label_{}, dns_input_{}, dns_run_{}, dns_result_{},
        subnet_label_{}, subnet_input_{}, subnet_run_{}, subnet_result_{};
    HBRUSH bg_{CreateSolidBrush(background)}, header_bg_{CreateSolidBrush(mint)}, card_bg_{CreateSolidBrush(dark)};
    HFONT body_{}, heading_{}, display_{};
    int dpi_{96};
    Snapshot snapshot_;
    Page page_{Page::overview};
    std::future<Snapshot> wifi_job_;
    std::future<DnsResult> dns_job_;
    bool scanning_{};
    bool have_snapshot_{};
};

bool Window::create(HINSTANCE instance, int show) {
    INITCOMMONCONTROLSEX common{sizeof(common), ICC_LISTVIEW_CLASSES};
    InitCommonControlsEx(&common);
    WNDCLASSEXW cls{};
    cls.cbSize = sizeof(cls);
    cls.lpfnWndProc = dispatch;
    cls.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    cls.hIcon = LoadIconW(instance, MAKEINTRESOURCEW(101));
    cls.hbrBackground = bg_;
    cls.hInstance = instance;
    cls.lpszClassName = window_class;
    if (!RegisterClassExW(&cls)) return false;

    const int dpi = GetDpiForSystem();
    const HWND hwnd = CreateWindowExW(WS_EX_CONTROLPARENT, window_class, L"WiFi Clear",
                                      WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN, CW_USEDEFAULT, CW_USEDEFAULT,
                                      MulDiv(1020, dpi, 96), MulDiv(700, dpi, 96),
                                      nullptr, nullptr, instance, this);
    if (!hwnd) return false;
    ShowWindow(hwnd, show);
    UpdateWindow(hwnd);
    return true;
}

HWND Window::add(const wchar_t* kind, const std::wstring& label, DWORD style, int id, DWORD extended) const {
    return CreateWindowExW(extended, kind, label.c_str(), WS_CHILD | style, 0, 0, 0, 0, hwnd_,
                           reinterpret_cast<HMENU>(static_cast<INT_PTR>(id)),
                           reinterpret_cast<HINSTANCE>(GetWindowLongPtrW(hwnd_, GWLP_HINSTANCE)), nullptr);
}

void Window::controls() {
    const auto button = [&](const std::wstring& text, int id) { return add(L"BUTTON", text, WS_TABSTOP, id); };
    title_ = add(L"STATIC", tr(L"WiFi Clear", L"WiFi 明白"));
    adapter_label_ = add(L"STATIC", tr(L"Wi-Fi adapter", L"无线网卡"));
    adapters_ = add(L"COMBOBOX", L"", CBS_DROPDOWNLIST | WS_TABSTOP | WS_VSCROLL, adapter_id);
    refresh_ = button(tr(L"Refresh", L"刷新"), refresh_id);
    rescan_ = button(tr(L"Rescan Wi-Fi", L"重新扫描"), rescan_id);
    location_ = button(tr(L"Location settings", L"位置设置"), location_id);
    services_ = button(tr(L"Services", L"服务"), services_id);
    wifi_settings_ = button(tr(L"Wi-Fi settings", L"Wi‑Fi 设置"), wifi_settings_id);
    help_ = button(tr(L"About", L"关于"), help_id);
    overview_ = button(tr(L"Overview", L"概览"), overview_id);
    nearby_ = button(tr(L"Nearby Wi-Fi", L"附近 Wi‑Fi"), nearby_id);
    channels_ = button(tr(L"Channels", L"信道"), channels_id);
    tools_ = button(tr(L"Tools", L"工具"), tools_id);
    status_ = add(L"STATIC", L"", SS_NOPREFIX, status_id);
    card_ = add(L"STATIC", L"", SS_NOPREFIX | SS_ENDELLIPSIS);
    quality_ = add(L"STATIC", L"", SS_NOPREFIX | SS_ENDELLIPSIS);
    summary_ = add(L"STATIC", L"", SS_NOPREFIX);
    nearby_mode_ = add(L"COMBOBOX", L"", CBS_DROPDOWNLIST | WS_TABSTOP, nearby_mode_id);
    for (const auto& mode : {tr(L"Access points (BSSID)", L"接入点（BSSID）"), tr(L"Available networks (SSID)", L"可用网络（SSID）")})
        SendMessageW(nearby_mode_, CB_ADDSTRING, 0, reinterpret_cast<LPARAM>(mode.c_str()));
    SendMessageW(nearby_mode_, CB_SETCURSEL, 0, 0);
    table_ = add(WC_LISTVIEWW, L"", LVS_REPORT | LVS_SINGLESEL | LVS_SHOWSELALWAYS | LVS_NOSORTHEADER | WS_TABSTOP,
                  0, WS_EX_CLIENTEDGE);
    ListView_SetExtendedListViewStyle(table_, LVS_EX_FULLROWSELECT | LVS_EX_DOUBLEBUFFER);

    dns_label_ = add(L"STATIC", tr(L"DNS lookup · hostname", L"DNS 查询 · 主机名"));
    dns_input_ = add(L"EDIT", L"", ES_AUTOHSCROLL | WS_TABSTOP, dns_input_id, WS_EX_CLIENTEDGE);
    SendMessageW(dns_input_, EM_LIMITTEXT, 253, 0);
    SendMessageW(dns_input_, EM_SETCUEBANNER, FALSE, reinterpret_cast<LPARAM>(L"example.com"));
    dns_run_ = button(tr(L"Look up", L"查询"), dns_run_id);
    dns_result_ = add(L"EDIT", tr(L"Uses Windows name resolution for the hostname you enter.", L"使用 Windows 名称解析查询输入的主机名。"),
                      ES_MULTILINE | ES_AUTOVSCROLL | ES_READONLY | WS_VSCROLL | WS_TABSTOP, dns_result_id, WS_EX_CLIENTEDGE);
    subnet_label_ = add(L"STATIC", tr(L"IPv4 subnet calculator · CIDR", L"IPv4 子网计算器 · CIDR"));
    subnet_input_ = add(L"EDIT", L"", ES_AUTOHSCROLL | WS_TABSTOP, subnet_input_id, WS_EX_CLIENTEDGE);
    SendMessageW(subnet_input_, EM_LIMITTEXT, 30, 0);
    SendMessageW(subnet_input_, EM_SETCUEBANNER, FALSE, reinterpret_cast<LPARAM>(L"192.168.1.42/24"));
    subnet_run_ = button(tr(L"Calculate", L"计算"), subnet_run_id);
    subnet_result_ = add(L"EDIT", L"", ES_MULTILINE | ES_AUTOVSCROLL | ES_READONLY | WS_VSCROLL | WS_TABSTOP,
                         subnet_result_id, WS_EX_CLIENTEDGE);
}

void Window::fonts() {
    const auto scale = [&](int size) { return -MulDiv(size, dpi_, 96); };
    HFONT old_body = body_, old_heading = heading_, old_display = display_;
    body_ = CreateFontW(scale(16), 0, 0, 0, FW_NORMAL, FALSE, FALSE, FALSE, DEFAULT_CHARSET,
                       OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, DEFAULT_PITCH, L"Segoe UI");
    heading_ = CreateFontW(scale(24), 0, 0, 0, FW_SEMIBOLD, FALSE, FALSE, FALSE, DEFAULT_CHARSET,
                          OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, DEFAULT_PITCH, L"Segoe UI");
    display_ = CreateFontW(scale(31), 0, 0, 0, FW_SEMIBOLD, FALSE, FALSE, FALSE, DEFAULT_CHARSET,
                          OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, DEFAULT_PITCH, L"Segoe UI");
    for (auto child = GetWindow(hwnd_, GW_CHILD); child; child = GetWindow(child, GW_HWNDNEXT))
        SendMessageW(child, WM_SETFONT, reinterpret_cast<WPARAM>(body_), TRUE);
    for (auto control : {title_, card_}) SendMessageW(control, WM_SETFONT, reinterpret_cast<WPARAM>(heading_), TRUE);
    SendMessageW(quality_, WM_SETFONT, reinterpret_cast<WPARAM>(display_), TRUE);
    for (auto font : {old_body, old_heading, old_display}) if (font) DeleteObject(font);
}

void Window::layout() {
    RECT client{};
    GetClientRect(hwnd_, &client);
    const auto s = [&](int n) { return MulDiv(n, dpi_, 96); };
    const int w = MulDiv(client.right, 96, dpi_);
    const int h = MulDiv(client.bottom, 96, dpi_);
    const auto move = [&](HWND child, int x, int y, int width, int height) {
        MoveWindow(child, s(x), s(y), s(std::max(0, width)), s(std::max(0, height)), TRUE);
    };
    const auto show = [](HWND child, bool visible) { ShowWindow(child, visible ? SW_SHOW : SW_HIDE); };
    const auto overview = page_ == Page::overview, nearby = page_ == Page::nearby, tools = page_ == Page::tools;
    move(title_, 24, 14, 440, 31);
    move(help_, w - 112, 15, 88, 29);
    move(adapter_label_, 24, 58, 112, 23);
    move(adapters_, 144, 54, w - 396, 260);
    move(refresh_, w - 240, 53, 88, 31);
    move(rescan_, w - 144, 53, 120, 31);
    const int nav_width = (w - 48 - 24) / 4;
    int x = 24;
    for (const auto control : {overview_, nearby_, channels_, tools_}) {
        move(control, x, 101, nav_width, 33);
        x += nav_width + 8;
    }
    move(status_, 24, 149, w - 48, 39);
    const bool denied = snapshot_.interface_error == ERROR_ACCESS_DENIED || snapshot_.connection_error == ERROR_ACCESS_DENIED ||
                        snapshot_.network_error == ERROR_ACCESS_DENIED || snapshot_.bss_error == ERROR_ACCESS_DENIED ||
                        snapshot_.scan_error == ERROR_ACCESS_DENIED;
    const auto service_action = [](DWORD code) { return service_error(code) || code == ERROR_NOT_SUPPORTED; };
    const bool stopped = service_action(snapshot_.interface_error) || service_action(snapshot_.network_error) ||
                         service_action(snapshot_.bss_error) || service_action(snapshot_.connection_error) ||
                         service_action(snapshot_.scan_error);
    const bool radio = snapshot_.no_radio || snapshot_.interface_error == wifi::radio_off ||
                       snapshot_.network_error == wifi::radio_off || snapshot_.bss_error == wifi::radio_off ||
                       snapshot_.scan_error == wifi::radio_off || (have_snapshot_ && snapshot_.selected < 0 && !snapshot_.interface_error);
    int action_x = 24;
    for (auto [control, visible] : {std::pair{location_, denied}, std::pair{services_, stopped},
                                   std::pair{wifi_settings_, radio}}) {
        show(control, visible);
        if (visible) {
            move(control, action_x, 190, 158, 28);
            action_x += 166;
        }
    }
    const int content = action_x == 24 ? 192 : 227;
    show(card_, overview);
    show(quality_, overview);
    show(summary_, !tools);
    show(nearby_mode_, nearby);
    show(table_, !tools && (!overview || snapshot_.connection.has_value()));
    move(card_, 42, content + 13, w - 84, 34);
    move(quality_, 42, content + 49, w - 84, 41);
    if (overview) {
        move(summary_, 24, content + 112, w - 48, 25);
        move(table_, 24, content + 141, w - 48, h - content - 159);
    } else if (nearby) {
        move(nearby_mode_, 24, content, 266, 120);
        move(summary_, 24, content + 39, w - 48, 43);
        move(table_, 24, content + 84, w - 48, h - content - 102);
    } else {
        move(summary_, 24, content + 2, w - 48, 63);
        move(table_, 24, content + 67, w - 48, h - content - 85);
    }
    for (const auto control : {dns_label_, dns_input_, dns_run_, dns_result_, subnet_label_, subnet_input_,
                               subnet_run_, subnet_result_}) show(control, tools);
    if (tools) {
        const int dns_height = std::max(66, (h - content - 179) / 2);
        const int subnet_top = content + 89 + dns_height;
        move(dns_label_, 24, content, w - 48, 23);
        move(dns_input_, 24, content + 25, w - 174, 29);
        move(dns_run_, w - 140, content + 25, 116, 29);
        move(dns_result_, 24, content + 61, w - 48, dns_height);
        move(subnet_label_, 24, subnet_top, w - 48, 23);
        move(subnet_input_, 24, subnet_top + 25, w - 174, 29);
        move(subnet_run_, w - 140, subnet_top + 25, 116, 29);
        move(subnet_result_, 24, subnet_top + 61, w - 48, h - subnet_top - 79);
    }
    RedrawWindow(hwnd_, nullptr, nullptr, RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN);
}

std::wstring Window::global_status() const {
    if (wifi_job_.valid()) {
        return scanning_ ? tr(L"Scanning Wi-Fi on the selected adapter. Waiting for Windows…",
                              L"正在通过所选无线网卡扫描 Wi-Fi，等待 Windows 返回结果…")
                         : tr(L"Reading Windows Wi-Fi data…", L"正在读取 Windows Wi‑Fi 数据…");
    }
    if (snapshot_.interface_error) return wlan_error(snapshot_.interface_error);
    if (snapshot_.selected < 0)
        return tr(L"No enabled Wi-Fi adapter found. Enable the adapter in Windows, or attach a Wi-Fi adapter and install its driver.",
                  L"未找到已启用的无线网卡。请在 Windows 中启用网卡，或接入无线网卡并安装驱动。");
    if (snapshot_.no_radio)
        return wlan_error(wifi::radio_off);
    for (DWORD code : {snapshot_.scan_error, snapshot_.connection_error, snapshot_.bss_error, snapshot_.network_error})
        if (code == ERROR_ACCESS_DENIED || code == wifi::radio_off || service_error(code)) return wlan_error(code);
    if (snapshot_.scan_error) return wlan_error(snapshot_.scan_error);
    if (snapshot_.connection_error && snapshot_.connection_error != ERROR_INVALID_STATE)
        return wlan_error(snapshot_.connection_error);
    if (snapshot_.scan == wifi::Scan::failed)
        return tr(L"Windows reported that the scan failed. Any displayed scan results are from the Windows cache.",
                  L"Windows 报告扫描失败。显示的扫描结果来自 Windows 缓存。");
    if (snapshot_.scan == wifi::Scan::unconfirmed)
        return tr(L"Windows did not confirm scan completion. Displayed scan results are from the Windows cache.",
                  L"Windows 未确认扫描完成。显示的扫描结果来自 Windows 缓存。");
    if (snapshot_.scan == wifi::Scan::complete)
        return tr(L"Windows reported scan completion. Rescan to update the measurements.",
                  L"Windows 已报告扫描完成。可重新扫描以更新数据。");
    return tr(L"Showing the Windows Wi-Fi cache. Select Rescan Wi-Fi for a new scan.",
              L"当前显示 Windows Wi‑Fi 缓存。请选择“重新扫描”发起新扫描。");
}

std::wstring Window::page_status(DWORD error, bool empty) const {
    if (!have_snapshot_) return L"";
    if (snapshot_.selected < 0 || snapshot_.no_radio) return L"";
    if (error) {
        auto message = wlan_error(error);
        return message == global_status() ? L"" : message;
    }
    if (empty) return tr(L"Windows returned no entries for this view.", L"Windows 未返回此视图的数据。");
    return L"";
}

void Window::table_columns(std::initializer_list<std::pair<std::wstring, int>> columns) {
    ListView_DeleteAllItems(table_);
    while (ListView_DeleteColumn(table_, 0)) {}
    int index = 0;
    for (const auto& [heading, width] : columns) {
        LVCOLUMNW col{};
        col.mask = LVCF_TEXT | LVCF_WIDTH;
        col.pszText = const_cast<wchar_t*>(heading.c_str());
        col.cx = MulDiv(width, dpi_, 96);
        ListView_InsertColumn(table_, index++, &col);
    }
}

void Window::table_row(std::initializer_list<std::wstring> cells) {
    LVITEMW row{};
    row.mask = LVIF_TEXT;
    row.iItem = ListView_GetItemCount(table_);
    row.pszText = const_cast<wchar_t*>(cells.begin()->c_str());
    const int index = ListView_InsertItem(table_, &row);
    if (index < 0) return;
    int column = 0;
    for (auto it = cells.begin() + 1; it != cells.end(); ++it)
        ListView_SetItemText(table_, index, ++column, const_cast<wchar_t*>(it->c_str()));
}

void Window::view_overview() {
    table_columns({{tr(L"Connection detail", L"连接详情"), 204}, {tr(L"Value", L"数值"), 510}});
    if (!snapshot_.connection) {
        auto label = tr(L"No active Wi-Fi connection", L"没有活动的 Wi‑Fi 连接");
        if (!have_snapshot_) label = tr(L"Reading current connection…", L"正在读取当前连接…");
        else if (snapshot_.connection_error || snapshot_.interface_error || snapshot_.no_radio || snapshot_.selected < 0)
            label = tr(L"Connection details unavailable", L"无法读取连接详情");
        SetWindowTextW(card_, label.c_str());
        SetWindowTextW(quality_, missing);
        SetWindowTextW(summary_, L"");
        return;
    }
    const auto& link = *snapshot_.connection;
    const auto found = std::find_if(snapshot_.access_points.begin(), snapshot_.access_points.end(), [&](const auto& ap) {
        return ap.measurement.bssid == link.bssid &&
               (!link.channel || !ap.measurement.channel.number || ap.measurement.channel.number == static_cast<int>(link.channel));
    });
    const bool has_bss = found != snapshot_.access_points.end();
    SetWindowTextW(card_, named_ssid(link.ssid).c_str());
    SetWindowTextW(quality_, (number(link.quality) + tr(L"% signal quality", L"% 信号质量")).c_str());
    SetWindowTextW(summary_, tr(L"Current link · RSSI and frequency use the matching Windows scan entry.",
                                L"当前连接 · RSSI 和频率来自匹配的 Windows 扫描记录。").c_str());
    table_row({L"BSSID", link.bssid});
    table_row({L"RSSI", has_bss ? std::to_wstring(found->measurement.rssi) + L" dBm" : missing});
    const auto channel = link.channel ? link.channel : has_bss ? found->measurement.channel.number : 0;
    table_row({tr(L"Channel", L"信道"), channel ? number(channel) : missing});
    table_row({tr(L"Frequency", L"频率"), has_bss ? frequency(found->measurement.channel.khz) : missing});
    table_row({tr(L"Protocol", L"协议"), wifi::phy_name(link.phy)});
    table_row({tr(L"Security", L"安全协议"), wifi::security_name(link.auth, link.cipher, link.secured)});
    table_row({tr(L"Receive link rate", L"接收链路速率"), speed(link.rx_kbps)});
    table_row({tr(L"Transmit link rate", L"发送链路速率"), speed(link.tx_kbps)});
    table_row({L"IPv4", snapshot_.ipv4.empty() ? missing : snapshot_.ipv4});
    table_row({tr(L"Gateway", L"网关"), snapshot_.gateways.empty() ? missing : snapshot_.gateways});
}

void Window::view_nearby() {
    const bool grouped = SendMessageW(nearby_mode_, CB_GETCURSEL, 0, 0) == 1;
    std::wstring note;
    if (grouped) {
        table_columns({{L"SSID", 215}, {tr(L"Signal", L"信号"), 84}, {tr(L"APs", L"接入点数"), 76},
                       {tr(L"Security", L"安全协议"), 200}, {tr(L"Status", L"状态"), 104}});
        note = page_status(snapshot_.network_error, snapshot_.networks.empty());
        if (note.empty() && !snapshot_.networks.empty())
            note = number(snapshot_.networks.size()) + tr(L" networks from Windows", L" 个 Windows 可用网络");
        for (const auto& row : snapshot_.networks)
            table_row({named_ssid(row.ssid), number(row.quality) + L"%", number(row.count),
                       wifi::security_name(row.auth, row.cipher, row.secured),
                       row.connected ? tr(L"Connected", L"已连接") : L""});
    } else {
        table_columns({{L"SSID", 160}, {L"BSSID", 159}, {L"RSSI", 84}, {tr(L"Channel", L"信道"), 106},
                       {tr(L"Frequency", L"频率"), 104}, {tr(L"Privacy flag", L"加密标志"), 97},
                       {tr(L"Protocol", L"协议"), 162}});
        note = page_status(snapshot_.bss_error, snapshot_.access_points.empty());
        if (note.empty() && !snapshot_.access_points.empty())
            note = number(snapshot_.access_points.size()) + tr(L" access point entries from Windows", L" 条 Windows 接入点记录");
        for (const auto& row : snapshot_.access_points) {
            const auto& measurement = row.measurement;
            table_row({named_ssid(row.ssid), measurement.bssid, std::to_wstring(measurement.rssi) + L" dBm",
                       measurement.channel.number ? band(measurement.channel.band) + L" / " + number(measurement.channel.number) : missing,
                       frequency(measurement.channel.khz), row.privacy ? tr(L"Set", L"已设置") : tr(L"Clear", L"未设置"),
                       wifi::phy_name(row.phy)});
        }
    }
    SetWindowTextW(summary_, note.c_str());
}

void Window::view_channels() {
    table_columns({{tr(L"Band", L"频段"), 123}, {tr(L"Channel", L"信道"), 94},
                   {tr(L"Frequency", L"频率"), 133}, {tr(L"Observed APs", L"观测到的接入点"), 136},
                   {tr(L"Strongest RSSI", L"最强 RSSI"), 140}});
    auto note = page_status(snapshot_.bss_error, snapshot_.access_points.empty());
    if (note.empty() && !snapshot_.access_points.empty()) {
        std::vector<wifi::Observation> observations;
        for (const auto& row : snapshot_.access_points) observations.push_back(row.measurement);
        const auto grouped = wifi::occupancy(observations);
        if (grouped.empty()) {
            note = tr(L"The adapter returned no channel frequencies.", L"无线网卡未返回信道频率。");
        } else {
            note = tr(L"Access-point counts by reported frequency. Channel width, airtime and noise are unavailable.",
                      L"按报告频率统计接入点。无法读取信道宽度、空口占用率和噪声。");
            if (std::any_of(observations.begin(), observations.end(), [](const auto& ap) { return ap.channel.band == 24; })) {
                note += tr(L"\n2.4 GHz overlap estimate (~22 MHz): ", L"\n2.4 GHz 重叠估计（约 22 MHz）：");
                for (const auto& [channel, count] : wifi::overlap_24(observations))
                    note += L"  " + number(channel) + L" → " + number(count);
            }
        }
        for (const auto& [key, value] : grouped) {
            const auto& [khz, band_id, channel] = key;
            table_row({band(band_id), channel ? number(channel) : missing, frequency(khz), number(value.count),
                       std::to_wstring(value.strongest) + L" dBm"});
        }
    }
    SetWindowTextW(summary_, note.c_str());
}

void Window::render() {
    SetWindowTextW(status_, global_status().c_str());
    for (auto [control, active] : {std::pair{overview_, page_ == Page::overview}, std::pair{nearby_, page_ == Page::nearby},
                                  std::pair{channels_, page_ == Page::channels}, std::pair{tools_, page_ == Page::tools}})
        SendMessageW(control, BM_SETSTYLE, active ? BS_DEFPUSHBUTTON : BS_PUSHBUTTON, TRUE);
    if (page_ == Page::overview) view_overview();
    if (page_ == Page::nearby) view_nearby();
    if (page_ == Page::channels) view_channels();
    layout();
}

void Window::request(bool scan, std::optional<GUID> preferred) {
    if (wifi_job_.valid()) return;
    if (!preferred && snapshot_.selected >= 0) preferred = snapshot_.adapters[snapshot_.selected].id;
    try {
        wifi_job_ = background_job([preferred, scan] { return wifi::read_wifi(preferred, scan); });
    } catch (const std::exception&) {
        snapshot_.interface_error = ERROR_NOT_ENOUGH_MEMORY;
        render();
        return;
    }
    scanning_ = scan;
    EnableWindow(refresh_, FALSE);
    EnableWindow(rescan_, FALSE);
    EnableWindow(adapters_, FALSE);
    SetWindowTextW(status_, global_status().c_str());
}

void Window::watch_jobs() {
    if (wifi_job_.valid() && wifi_job_.wait_for(0ms) == std::future_status::ready) {
        try {
            snapshot_ = wifi_job_.get();
        } catch (const std::exception&) {
            snapshot_ = Snapshot{};
            snapshot_.interface_error = ERROR_GEN_FAILURE;
        }
        have_snapshot_ = true;
        SendMessageW(adapters_, CB_RESETCONTENT, 0, 0);
        for (const auto& row : snapshot_.adapters)
            SendMessageW(adapters_, CB_ADDSTRING, 0, reinterpret_cast<LPARAM>(row.name.c_str()));
        SendMessageW(adapters_, CB_SETCURSEL, static_cast<WPARAM>(snapshot_.selected), 0);
        EnableWindow(adapters_, !snapshot_.adapters.empty());
        EnableWindow(refresh_, TRUE);
        EnableWindow(rescan_, TRUE);
        render();
    }
    if (dns_job_.valid() && dns_job_.wait_for(0ms) == std::future_status::ready) {
        DnsResult result;
        try {
            result = dns_job_.get();
        } catch (const std::exception&) {
            result.error = ERROR_GEN_FAILURE;
        }
        std::wstring text;
        if (result.error)
            text = tr(L"Windows could not resolve that name.", L"Windows 无法解析此名称。") + error_code(result.error);
        else if (result.addresses.empty())
            text = tr(L"Windows returned no IPv4 or IPv6 addresses.", L"Windows 未返回 IPv4 或 IPv6 地址。");
        else for (const auto& address : result.addresses) text += address + L"\r\n";
        SetWindowTextW(dns_result_, text.c_str());
        EnableWindow(dns_run_, TRUE);
    }
}

void Window::open_settings(const wchar_t* destination) {
    if (reinterpret_cast<INT_PTR>(ShellExecuteW(hwnd_, L"open", destination, nullptr, nullptr, SW_SHOWNORMAL)) <= 32)
        MessageBoxW(hwnd_, tr(L"Windows could not open that settings page. Open it from Start.", L"无法打开此 Windows 设置页面。请从“开始”打开。").c_str(),
                    L"WiFi Clear", MB_OK | MB_ICONINFORMATION);
}

void Window::command(int id, int event) {
    if (id == adapter_id && event == CBN_SELCHANGE) {
        const auto index = SendMessageW(adapters_, CB_GETCURSEL, 0, 0);
        if (!wifi_job_.valid() && index >= 0 && index != snapshot_.selected &&
            static_cast<std::size_t>(index) < snapshot_.adapters.size()) {
            Snapshot pending;
            pending.adapters = std::move(snapshot_.adapters);
            pending.selected = static_cast<int>(index);
            snapshot_ = std::move(pending);
            have_snapshot_ = false;
            request(false);
            render();
        }
        return;
    }
    if (id == nearby_mode_id && event == CBN_SELCHANGE) {
        view_nearby();
        return;
    }
    if (event != BN_CLICKED) return;
    if (id >= overview_id && id <= tools_id) {
        page_ = static_cast<Page>(id - overview_id);
        render();
        return;
    }
    switch (id) {
        case refresh_id: request(false); break;
        case rescan_id: request(true); break;
        case location_id: open_settings(L"ms-settings:privacy-location"); break;
        case services_id: open_settings(L"services.msc"); break;
        case wifi_settings_id: open_settings(L"ms-settings:network-wifi"); break;
        case help_id:
            MessageBoxW(hwnd_, tr(L"WiFi Clear 1.2.0 · Windows preview 2\n\nOverview reads the current Wi-Fi link. Nearby Wi-Fi and Channels display the selected adapter’s scan data. Refresh reads Windows’ cache. Rescan requests a new scan.\n\nCopyright 2026 CunZai77\nPolyForm Noncommercial License 1.0.0\nhttps://github.com/CunZai77/WiFi-Clear",
                                   L"WiFi 明白 1.2.0 · Windows 预览版 2\n\n概览读取当前 Wi‑Fi 连接。附近 Wi‑Fi 和信道显示所选无线网卡的扫描数据。“刷新”读取 Windows 缓存，“重新扫描”发起新扫描。\n\nCopyright 2026 CunZai77\nPolyForm Noncommercial License 1.0.0\nhttps://github.com/CunZai77/WiFi-Clear").c_str(),
                        L"WiFi Clear", MB_OK | MB_ICONINFORMATION);
            break;
        case dns_run_id: {
            if (dns_job_.valid()) break;
            wchar_t value[254];
            GetWindowTextW(dns_input_, value, static_cast<int>(std::size(value)));
            const auto name = trim(value);
            if (name.empty() || name.find_first_of(L"/\\ \t\r\n") != std::wstring::npos) {
                SetWindowTextW(dns_result_, tr(L"Enter a hostname or IP address.", L"请输入主机名或 IP 地址。").c_str());
                break;
            }
            try {
                dns_job_ = background_job([name] {
                    DnsResult result;
                    result.addresses = wifi::resolve_host(name, result.error);
                    return result;
                });
            } catch (const std::exception&) {
                SetWindowTextW(dns_result_, tr(L"Could not start the lookup.", L"无法开始查询。").c_str());
                break;
            }
            EnableWindow(dns_run_, FALSE);
            SetWindowTextW(dns_result_, tr(L"Looking up…", L"正在查询…").c_str());
            break;
        }
        case subnet_run_id: {
            wchar_t input[32];
            GetWindowTextW(subnet_input_, input, static_cast<int>(std::size(input)));
            const auto text = trim(input);
            const auto slash = text.find(L'/');
            const auto ip = wifi::parse_ipv4(text.substr(0, slash));
            const auto prefix_text = slash == std::wstring::npos ? L"" : text.substr(slash + 1);
            unsigned prefix = 33;
            if (!prefix_text.empty() && prefix_text.size() <= 2 &&
                prefix_text.find_first_not_of(L"0123456789") == std::wstring::npos)
                prefix = static_cast<unsigned>(std::stoul(prefix_text));
            if (!ip || prefix > 32) {
                SetWindowTextW(subnet_result_, tr(L"Enter an IPv4 address and a prefix from /0 through /32, for example 192.168.1.42/24.",
                                                 L"请输入 IPv4 地址和 /0 至 /32 的前缀，例如 192.168.1.42/24。").c_str());
                break;
            }
            const auto result = wifi::subnet(*ip, prefix);
            const auto output = tr(L"Network  ", L"网络  ") + wifi::ipv4_text(result.network) + L"/" + number(prefix) +
                tr(L"\r\nSubnet mask  ", L"\r\n子网掩码  ") + wifi::ipv4_text(result.mask) +
                tr(L"\r\nBroadcast  ", L"\r\n广播地址  ") + (prefix < 31 ? wifi::ipv4_text(result.last) : missing) +
                tr(L"\r\nUsable range  ", L"\r\n可用范围  ") + wifi::ipv4_text(result.first_host) + L" – " + wifi::ipv4_text(result.last_host) +
                tr(L"\r\nUsable addresses  ", L"\r\n可用地址数  ") + number(result.hosts);
            SetWindowTextW(subnet_result_, output.c_str());
            break;
        }
    }
}

LRESULT CALLBACK Window::dispatch(HWND hwnd, UINT msg, WPARAM wparam, LPARAM lparam) {
    if (msg == WM_NCCREATE) {
        auto self = static_cast<Window*>(reinterpret_cast<CREATESTRUCTW*>(lparam)->lpCreateParams);
        self->hwnd_ = hwnd;
        SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(self));
    }
    auto self = reinterpret_cast<Window*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
    return self ? self->handle(msg, wparam, lparam) : DefWindowProcW(hwnd, msg, wparam, lparam);
}

LRESULT Window::handle(UINT msg, WPARAM wparam, LPARAM lparam) {
    switch (msg) {
        case WM_CREATE:
            dpi_ = GetDpiForWindow(hwnd_);
            controls();
            fonts();
            for (const auto control : {title_, adapter_label_, adapters_, refresh_, rescan_, help_, overview_,
                                       nearby_, channels_, tools_, status_}) ShowWindow(control, SW_SHOW);
            SetTimer(hwnd_, 1, 100, nullptr);
            request(false);
            render();
            return 0;
        case WM_COMMAND: command(LOWORD(wparam), HIWORD(wparam)); return 0;
        case WM_TIMER: watch_jobs(); return 0;
        case WM_GETMINMAXINFO: {
            auto& info = *reinterpret_cast<MINMAXINFO*>(lparam);
            info.ptMinTrackSize.x = MulDiv(758, dpi_, 96);
            info.ptMinTrackSize.y = MulDiv(568, dpi_, 96);
            return 0;
        }
        case WM_SIZE:
            if (title_ && wparam != SIZE_MINIMIZED) layout();
            return 0;
        case WM_DPICHANGED: {
            dpi_ = HIWORD(wparam);
            const auto& bounds = *reinterpret_cast<RECT*>(lparam);
            SetWindowPos(hwnd_, nullptr, bounds.left, bounds.top, bounds.right - bounds.left,
                         bounds.bottom - bounds.top, SWP_NOZORDER | SWP_NOACTIVATE);
            fonts();
            render();
            return 0;
        }
        case WM_ERASEBKGND: {
            auto dc = reinterpret_cast<HDC>(wparam);
            RECT client{};
            GetClientRect(hwnd_, &client);
            FillRect(dc, &client, bg_);
            RECT header{0, 0, client.right, MulDiv(91, dpi_, 96)};
            FillRect(dc, &header, header_bg_);
            if (page_ == Page::overview && IsWindowVisible(card_)) {
                RECT card{};
                GetWindowRect(card_, &card);
                MapWindowPoints(nullptr, hwnd_, reinterpret_cast<POINT*>(&card), 2);
                card.top -= MulDiv(13, dpi_, 96);
                card.left -= MulDiv(18, dpi_, 96);
                card.right += MulDiv(18, dpi_, 96);
                card.bottom = card.top + MulDiv(100, dpi_, 96);
                FillRect(dc, &card, card_bg_);
            }
            return 1;
        }
        case WM_CTLCOLORSTATIC: {
            const auto dc = reinterpret_cast<HDC>(wparam);
            const auto child = reinterpret_cast<HWND>(lparam);
            if (child == dns_result_ || child == subnet_result_) return DefWindowProcW(hwnd_, msg, wparam, lparam);
            const bool in_card = child == card_ || child == quality_;
            const bool in_header = child == title_ || child == adapter_label_;
            SetTextColor(dc, child == quality_ ? green : in_card ? light : child == status_ || child == summary_ ? muted : ink);
            SetBkMode(dc, OPAQUE);
            SetBkColor(dc, in_card ? dark : in_header ? mint : background);
            return reinterpret_cast<LRESULT>(in_card ? card_bg_ : in_header ? header_bg_ : bg_);
        }
        case WM_DESTROY:
            KillTimer(hwnd_, 1);
            for (auto resource : {body_, heading_, display_}) DeleteObject(resource);
            for (auto resource : {bg_, header_bg_, card_bg_}) DeleteObject(resource);
            PostQuitMessage(0);
            return 0;
    }
    return DefWindowProcW(hwnd_, msg, wparam, lparam);
}

}  // namespace

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE, PWSTR, int show) {
    Window window;
    if (!window.create(instance, show)) return 1;
    MSG message{};
    int status = 0;
    while ((status = GetMessageW(&message, nullptr, 0, 0)) > 0) {
        if (message.message == WM_KEYDOWN && message.wParam == VK_RETURN) {
            const int control = GetDlgCtrlID(GetFocus());
            if (control == dns_input_id || control == subnet_input_id) {
                SendMessageW(GetAncestor(message.hwnd, GA_ROOT), WM_COMMAND,
                             control == dns_input_id ? dns_run_id : subnet_run_id, 0);
                continue;
            }
        }
        if (IsDialogMessageW(GetAncestor(message.hwnd, GA_ROOT), &message)) continue;
        TranslateMessage(&message);
        DispatchMessageW(&message);
    }
    return status < 0 ? 1 : static_cast<int>(message.wParam);
}
