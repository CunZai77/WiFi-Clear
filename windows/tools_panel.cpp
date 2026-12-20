#include "tools_panel.h"

#include "calculators.h"

#include <commdlg.h>
#include <iphlpapi.h>

#include <array>
#include <cwchar>
#include <sstream>
#include <thread>

namespace wifi {
namespace {

enum Tool {
    ping_tool, trace_tool, tcp_tool, dns_tool, ip_tool, neighbors_tool, ip_class_tool, mac_tool,
    throughput_up, throughput_down, poe_tool, bridge_tool, storage_tool, focal_tool, bandwidth_tool, route_tool
};

struct Label { const wchar_t* en; const wchar_t* zh; };
struct ToolText { Label name; Label help; };
constexpr ToolText tools[] = {
    {{L"Continuous Ping", L"连续 Ping"}, {L"Hostname or IPv4 / IPv6 address", L"主机名或 IPv4 / IPv6 地址"}},
    {{L"Traceroute (IPv4)", L"路由跟踪（IPv4）"}, {L"Hostname or IPv4 address", L"主机名或 IPv4 地址"}},
    {{L"TCP connectivity", L"TCP 连通性"}, {L"Host, port · example 192.168.1.1,443", L"主机、端口，例如 192.168.1.1,443"}},
    {{L"DNS records", L"DNS 记录"}, {L"Name, record type · A, AAAA, CNAME, MX, TXT, NS, SOA, SRV or PTR", L"名称、记录类型 · A、AAAA、CNAME、MX、TXT、NS、SOA、SRV 或 PTR"}},
    {{L"IP configuration", L"IP 配置"}, {L"Read Windows adapters, gateways and DNS servers.", L"读取 Windows 网卡、网关和 DNS 服务器。"}},
    {{L"Local neighbor cache", L"本地邻居缓存"}, {L"Read cached entries and Windows neighbor state.", L"读取缓存记录和 Windows 邻居状态。"}},
    {{L"IPv4 classification", L"IPv4 地址分类"}, {L"IPv4 address", L"IPv4 地址"}},
    {{L"MAC manufacturer", L"MAC 厂商"}, {L"MAC address or 6-digit prefix", L"MAC 地址或 6 位前缀"}},
    {{L"iPerf3 upload", L"iPerf3 上传"}, {L"Server, port · select your local iperf3.exe when starting", L"服务器、端口 · 开始时选择本地 iperf3.exe"}},
    {{L"iPerf3 download", L"iPerf3 下载"}, {L"Server, port · select your local iperf3.exe when starting", L"服务器、端口 · 开始时选择本地 iperf3.exe"}},
    {{L"PoE budget", L"PoE 功率预算"}, {L"Type (1–4), device W, count, switch W, ports, reserve %", L"类型（1–4）、设备瓦数、数量、交换机瓦数、端口数、预留百分比"}},
    {{L"Bridge clearance", L"无线桥接净空"}, {L"Distance km, GHz, obstacle m, K factor, clearance %", L"距离公里、GHz、障碍高度米、K 因子、净空百分比"}},
    {{L"Recording storage", L"录像存储"}, {L"Mbps per camera, camera count, days, disk reserve %", L"单台摄像机 Mbps、摄像机数、天数、磁盘预留百分比"}},
    {{L"Camera focal length", L"摄像机焦距"}, {L"Sensor width mm, object distance m, scene width m", L"传感器宽度毫米、物距米、场景宽度米"}},
    {{L"Stream bandwidth", L"视频流带宽"}, {L"Main Mbps, main count, sub Mbps, sub count, overhead %", L"主码流 Mbps、主码流数、子码流 Mbps、子码流数、开销百分比"}},
    {{L"Windows route selection", L"Windows 路由选择"}, {L"Hostname or IPv4 / IPv6 address", L"主机名或 IPv4 / IPv6 地址"}}
};

constexpr std::pair<const wchar_t*, DnsType> dns_types[] = {
    {L"A", DnsType::a}, {L"AAAA", DnsType::aaaa}, {L"CNAME", DnsType::cname}, {L"MX", DnsType::mx},
    {L"TXT", DnsType::txt}, {L"NS", DnsType::ns}, {L"SOA", DnsType::soa}, {L"SRV", DnsType::srv}, {L"PTR", DnsType::ptr}
};

std::wstring trim(std::wstring input) {
    constexpr wchar_t whitespace[] = L" \t\r\n";
    const auto first = input.find_first_not_of(whitespace);
    if (first == input.npos) return {};
    return input.substr(first, input.find_last_not_of(whitespace) - first + 1);
}

std::vector<std::wstring> fields(std::wstring input) {
    std::replace(input.begin(), input.end(), L'，', L',');
    std::vector<std::wstring> values;
    for (std::size_t start = 0;;) {
        const auto end = input.find(L',', start);
        values.push_back(trim(input.substr(start, end == input.npos ? input.npos : end - start)));
        if (end == input.npos) return values;
        start = end + 1;
    }
}

std::optional<double> decimal(const std::wstring& value) {
    if (value.empty() || value.find_first_not_of(L"0123456789.") != value.npos) return {};
    std::wistringstream input(value);
    input.imbue(std::locale::classic());
    double parsed = 0;
    if (!(input >> parsed) || !input.eof() || !std::isfinite(parsed)) return {};
    return parsed;
}

unsigned integer(double value) {
    return value >= 0 && value <= 1000000 && std::floor(value) == value ? static_cast<unsigned>(value) : UINT_MAX;
}

std::wstring format(double value) {
    wchar_t text[64];
    std::swprintf(text, std::size(text), L"%.2f", value);
    return text;
}

std::wstring failure(ToolsPanel::Translate tr, DWORD error) {
    if (error == ERROR_CANCELLED) return tr(L"Stopped.", L"已停止。");
    return tr(L"Windows status ", L"Windows 状态 ") + std::to_wstring(error);
}

std::wstring join(const std::vector<std::wstring>& entries) {
    std::wstring result;
    for (const auto& entry : entries) {
        if (!result.empty()) result += L", ";
        result += entry;
    }
    return result;
}

std::wstring calculate(int tool, const std::vector<std::wstring>& input, ToolsPanel::Translate tr) {
    std::vector<double> values;
    const auto bad = tr(L"Check the number and range of the comma-separated fields.", L"请检查逗号分隔字段的数量和范围。");
    for (const auto& field : input) {
        const auto value = decimal(field);
        if (!value) return bad;
        values.push_back(*value);
    }
    const auto n = values.size();
    const auto* v = values.data();
    if (tool == poe_tool && n == 6) {
        if (const auto r = poe_budget(integer(v[0]) - 1, v[1], integer(v[2]), v[3], integer(v[4]), v[5]))
            return tr(L"Required switch power  ", L"所需交换机功率  ") + format(r->required) + L" W\r\n" +
                tr(L"Available after reserve  ", L"预留后可用功率  ") + format(r->available) + L" W\r\n" +
                (r->pass ? tr(L"Within budget and port limits", L"符合预算和端口限制") :
                           tr(L"Exceeds a budget or port limit", L"超出预算或端口限制"));
    }
    if (tool == bridge_tool && n == 5) {
        if (const auto r = bridge_path(v[0], v[1], v[2], v[3], v[4]))
            return tr(L"First Fresnel radius  ", L"第一菲涅耳区半径  ") + format(r->radius) + L" m\r\n" +
                tr(L"Clearance margin  ", L"净空余量  ") + format(r->clearance) + L" m\r\n" +
                tr(L"Midpoint path height  ", L"中点路径高度  ") + format(r->height) + L" m\r\n" +
                tr(L"Free-space path loss  ", L"自由空间路径损耗  ") + format(r->free_space_loss) + L" dB";
    }
    if (tool == storage_tool && n == 4) {
        if (const auto r = recording_gb(v[0], integer(v[1]), v[2], v[3]))
            return tr(L"Disk capacity with reserve  ", L"含预留的磁盘容量  ") + format(*r) + L" GB";
    }
    if (tool == focal_tool && n == 3) {
        if (const auto r = focal_length(v[0], v[1], v[2]))
            return tr(L"Focal length  ", L"焦距  ") + format(r->focal_mm) + L" mm\r\n" +
                tr(L"Horizontal field of view  ", L"水平视场角  ") + format(r->horizontal_degrees) + L"°";
    }
    if (tool == bandwidth_tool && n == 5) {
        if (const auto r = link_budget(v[0], integer(v[1]), v[2], integer(v[3]), v[4]))
            return tr(L"Bandwidth with overhead  ", L"含开销的带宽  ") + format(*r) + L" Mbps";
    }
    return bad;
}

std::wstring run_tool(int tool, const std::wstring& input, const std::wstring& executable,
                      ToolsPanel::Translate tr, const std::atomic_bool& stop) {
    const auto args = fields(input);
    if (tool >= poe_tool && tool <= bandwidth_tool) return calculate(tool, args, tr);
    if (tool == route_tool) {
        const auto route = read_route(input);
        if (route.error) return failure(tr, route.error);
        return tr(L"Resolved target  ", L"解析所得目标  ") + route.target +
            tr(L"\r\nSource address  ", L"\r\n源地址  ") + route.source +
            tr(L"\r\nInterface index  ", L"\r\n网卡索引  ") + std::to_wstring(route.interface_index) +
            tr(L"\r\nRoute prefix  ", L"\r\n路由前缀  ") + route.destination_prefix +
            tr(L"\r\nNext hop  ", L"\r\n下一跳  ") + (route.on_link ? tr(L"On-link", L"在链路上") : route.next_hop);
    }
    if (tool == mac_tool) {
        const auto vendor = lookup_vendor(input);
        switch (vendor.kind) {
            case MacKind::registered: return vendor.name + L" · " + vendor.prefix;
            case MacKind::local: return tr(L"Locally administered address", L"本地管理地址");
            case MacKind::multicast: return tr(L"Multicast address", L"组播地址");
            case MacKind::unknown: return tr(L"No registered prefix in the offline table", L"离线表中没有已注册的前缀");
            default: return tr(L"Enter a MAC address or a 6-digit prefix.", L"请输入 MAC 地址或 6 位前缀。");
        }
    }
    if (tool == ip_class_tool) {
        const auto address = parse_ipv4(input);
        if (!address) return tr(L"Enter an IPv4 address.", L"请输入 IPv4 地址。");
        constexpr Label labels[] = {{L"Unspecified", L"未指定"}, {L"Loopback", L"环回"},
            {L"Private use", L"私有地址"}, {L"Link local", L"链路本地"}, {L"Multicast", L"组播"},
            {L"Limited broadcast", L"受限广播"}, {L"Reserved or special purpose", L"保留或特殊用途"},
            {L"Shared address space (CGNAT)", L"共享地址空间（CGNAT）"}, {L"Documentation", L"文档示例"},
            {L"Benchmark network", L"基准测试网络"}, {L"Global unicast range", L"全局单播范围"}};
        const auto label = labels[static_cast<unsigned>(classify_ipv4(*address))];
        return tr(label.en, label.zh);
    }
    if (tool == ip_tool) {
        const auto result = read_ip_configuration();
        if (result.error) return failure(tr, result.error);
        std::wstring text;
        for (const auto& row : result.interfaces)
            text += row.name + L" [" + std::to_wstring(row.index) + L"] " + (row.up ? tr(L"Up", L"已启用") : tr(L"Down", L"未启用")) +
                L"\r\n  IP  " + join(row.addresses) + tr(L"\r\n  Gateway  ", L"\r\n  网关  ") + join(row.gateways) +
                L"\r\n  DNS  " + join(row.dns_servers) + L"\r\n\r\n";
        return text.empty() ? tr(L"No adapters returned.", L"未返回网卡。") : text;
    }
    if (tool == neighbors_tool) {
        const auto result = read_neighbors();
        if (result.error) return failure(tr, result.error);
        std::wstring text;
        constexpr Label states[] = {{L"Unreachable", L"不可达"}, {L"Incomplete", L"未完成"}, {L"Probe", L"探测中"},
            {L"Delay", L"延迟"}, {L"Stale", L"陈旧"}, {L"Reachable", L"可达"}, {L"Permanent", L"永久"}};
        for (const auto& row : result.rows) {
            const auto label = row.state < std::size(states) ? states[row.state] : Label{L"Unknown", L"未知"};
            const auto vendor = lookup_vendor(row.mac);
            text += L"[" + std::to_wstring(row.interface_index) + L"] " + row.address + L"  " + row.mac + L"  " +
                    tr(label.en, label.zh) + (row.is_router ? tr(L"  Router", L"  路由器") : L"") +
                    L"  " + vendor.name + L"\r\n";
        }
        return text.empty() ? tr(L"The neighbor cache is empty.", L"邻居缓存为空。") : text;
    }
    if (tool == dns_tool) {
        const auto found = std::find_if(std::begin(dns_types), std::end(dns_types), [&](const auto& type) {
            return args.size() == 2 && _wcsicmp(type.first, args[1].c_str()) == 0;
        });
        if (found == std::end(dns_types)) return tr(L"Enter a name and DNS record type.", L"请输入名称和 DNS 记录类型。");
        const auto result = query_dns(args[0], found->second);
        if (result.error) return failure(tr, result.error);
        std::wstring text;
        for (const auto& row : result.records) {
            const auto type = row.type == static_cast<unsigned>(DnsType::cname) ? L"CNAME" : found->first;
            text += row.name + L"  " + type + L"  TTL " + std::to_wstring(row.ttl) + L"  " + row.data + L"\r\n";
        }
        return text.empty() ? tr(L"No matching answers.", L"没有匹配的应答。") : text;
    }
    const auto port = args.size() == 2 ? decimal(args[1]) : std::nullopt;
    if (!port || integer(*port) > 65535 || !integer(*port) || !valid_target(args[0]))
        return tr(L"Enter a hostname or address and a port from 1 to 65535.", L"请输入主机名或地址以及 1 至 65535 的端口。");
    if (tool == tcp_tool) {
        const auto result = check_tcp(args[0], integer(*port), 3000, stop);
        const auto elapsed = result.elapsed_ms ? L" · " + std::to_wstring(*result.elapsed_ms) + L" ms" : L"";
        return (result.error ? failure(tr, result.error) : tr(L"Connected  ", L"已连接  ")) +
            L"  " + result.address + elapsed;
    }
    const auto result = benchmark(executable, args[0], integer(*port), 10, tool == throughput_down, stop);
    if (result.failure == BenchmarkFailure::unverified)
        return tr(L"The selected iPerf3 client or its runtime files did not match the verified MSYS2 packages.",
                  L"所选 iPerf3 客户端或运行库与经过验证的 MSYS2 软件包不匹配。");
    std::wstring text = result.mbps ? format(*result.mbps) + L" Mbps" : failure(tr, result.error);
    if (result.seconds) text += L"  ·  " + format(*result.seconds) + L" s";
    if (result.bytes) text += L"  ·  " + format(*result.bytes / 1e6) + L" MB";
    if (result.retransmits) text += tr(L"\r\nRetransmits  ", L"\r\n重传  ") + format(*result.retransmits);
    for (const auto& [seconds, mbps] : result.intervals) text += L"\r\n" + format(seconds) + L" s  " + format(mbps) + L" Mbps";
    if (result.error && !result.output.empty()) {
        const int size = static_cast<int>(std::min<std::size_t>(result.output.size(), 16384));
        const int chars = MultiByteToWideChar(CP_UTF8, 0, result.output.data(), size, nullptr, 0);
        std::wstring detail(chars, L'\0');
        if (chars) MultiByteToWideChar(CP_UTF8, 0, result.output.data(), size, detail.data(), chars);
        text += L"\r\n" + detail;
    }
    return text;
}

std::wstring dialog_path(HWND owner, bool save, bool csv) {
    wchar_t path[4096]{};
    if (save) std::wcscpy(path, csv ? L"wifi-clear-probes.csv" : L"wifi-clear-diagnostic.txt");
    OPENFILENAMEW dialog{};
    dialog.lStructSize = sizeof(dialog);
    dialog.hwndOwner = owner;
    dialog.lpstrFile = path;
    dialog.nMaxFile = std::size(path);
    dialog.Flags = OFN_EXPLORER | OFN_NOCHANGEDIR | OFN_PATHMUSTEXIST |
                   (save ? OFN_OVERWRITEPROMPT : (OFN_FILEMUSTEXIST | OFN_DONTADDTORECENT));
    dialog.lpstrFilter = !save ? L"iPerf3 (iperf3.exe)\0iperf3.exe\0" :
        csv ? L"CSV (*.csv)\0*.csv\0" : L"Text (*.txt)\0*.txt\0";
    dialog.lpstrDefExt = csv ? L"csv" : L"txt";
    return (save ? GetSaveFileNameW(&dialog) : GetOpenFileNameW(&dialog)) ? path : L"";
}

}  // namespace

void ToolsPanel::create(HWND parent, Translate translate) {
    parent_ = parent;
    tr_ = translate;
    const auto make = [&](const wchar_t* type, const std::wstring& text, DWORD style, int id, DWORD ext = 0) {
        return CreateWindowExW(ext, type, text.c_str(), WS_CHILD | style, 0, 0, 0, 0, parent_,
                               reinterpret_cast<HMENU>(static_cast<INT_PTR>(id)),
                               reinterpret_cast<HINSTANCE>(GetWindowLongPtrW(parent_, GWLP_HINSTANCE)), nullptr);
    };
    toggle_ = make(L"BUTTON", L"", WS_TABSTOP, toggle_id);
    picker_ = make(L"COMBOBOX", L"", CBS_DROPDOWNLIST | WS_TABSTOP | WS_VSCROLL, picker_id);
    for (const auto& item : tools) {
        const auto label = tr_(item.name.en, item.name.zh);
        SendMessageW(picker_, CB_ADDSTRING, 0, reinterpret_cast<LPARAM>(label.c_str()));
    }
    SendMessageW(picker_, CB_SETCURSEL, 0, 0);
    label_ = make(L"STATIC", L"", SS_NOPREFIX, 0);
    input_ = make(L"EDIT", L"", ES_AUTOHSCROLL | WS_TABSTOP, input_id, WS_EX_CLIENTEDGE);
    SendMessageW(input_, EM_LIMITTEXT, 500, 0);
    run_ = make(L"BUTTON", tr_(L"Run", L"运行"), WS_TABSTOP, run_id);
    stop_ = make(L"BUTTON", tr_(L"Stop", L"停止"), WS_TABSTOP, stop_id);
    save_ = make(L"BUTTON", tr_(L"Export…", L"导出…"), WS_TABSTOP, export_id);
    result_ = make(L"EDIT", L"", ES_MULTILINE | ES_AUTOVSCROLL | ES_READONLY | WS_VSCROLL | WS_TABSTOP,
                   result_id, WS_EX_CLIENTEDGE);
    chart_ = make(L"STATIC", L"", SS_OWNERDRAW, chart_id);
    EnableWindow(stop_, FALSE);
    EnableWindow(save_, FALSE);
    select();
}

void ToolsPanel::layout(bool visible, bool active, int y, int w, int h, int dpi) {
    const auto move = [&](HWND child, int x, int top, int width, int height) {
        MoveWindow(child, MulDiv(x, dpi, 96), MulDiv(top, dpi, 96), MulDiv(width, dpi, 96),
                   MulDiv(std::max(0, height), dpi, 96), TRUE);
    };
    SetWindowTextW(toggle_, (active ? tr_(L"DNS and subnet", L"DNS 和子网") : tr_(L"More diagnostics", L"更多诊断")).c_str());
    ShowWindow(toggle_, visible ? SW_SHOW : SW_HIDE);
    for (auto control : {picker_, label_, input_, run_, stop_, save_, result_, chart_})
        ShowWindow(control, visible && active && (control != chart_ || probe_run_) ? SW_SHOW : SW_HIDE);
    if (!visible) return;
    move(toggle_, w - 190, y, 166, 28);
    if (!active) return;
    move(picker_, 24, y, w - 222, 340);
    move(label_, 24, y + 38, w - 48, 23);
    move(input_, 24, y + 66, w - 324, 28);
    move(run_, w - 292, y + 66, 82, 28);
    move(stop_, w - 202, y + 66, 82, 28);
    move(save_, w - 112, y + 66, 88, 28);
    move(chart_, 24, y + 103, w - 48, 70);
    const int output_y = y + (probe_run_ ? 178 : 103);
    move(result_, 24, output_y, w - 48, h - output_y - 18);
}

void ToolsPanel::select() {
    const auto item = SendMessageW(picker_, CB_GETCURSEL, 0, 0);
    if (item < 0 || static_cast<std::size_t>(item) >= std::size(tools)) return;
    const auto& help = tools[item].help;
    SetWindowTextW(label_, tr_(help.en, help.zh).c_str());
    EnableWindow(input_, item != ip_tool && item != neighbors_tool);
    EnableWindow(run_, TRUE);
}

bool ToolsPanel::command(int id, int event) {
    if (id == picker_id && event == CBN_SELCHANGE) { select(); return true; }
    if (event != BN_CLICKED) return false;
    switch (id) {
        case run_id: run(); return true;
        case stop_id: cancel(); return true;
        case export_id: save(); return true;
        default: return false;
    }
}

void ToolsPanel::run() {
    if (work_.valid()) return;
    const int tool = static_cast<int>(SendMessageW(picker_, CB_GETCURSEL, 0, 0));
    if (tool < 0 || static_cast<std::size_t>(tool) >= std::size(tools)) return;
    wchar_t value[501]{};
    GetWindowTextW(input_, value, std::size(value));
    const auto input = trim(value);
    std::wstring executable;
    if (tool == throughput_up || tool == throughput_down) {
        executable = dialog_path(parent_, false, false);
        if (executable.empty()) return;
    }
    probe_run_ = tool == ping_tool || tool == trace_tool;
    path_run_ = tool == trace_tool;
    probes_.clear();
    replies_ = sent_ = min_ = max_ = 0;
    probe_error_ = 0;
    total_ = 0;
    active_input_ = input;
    result_text_.clear();
    state_ = std::make_shared<Job>();
    try {
        std::packaged_task<std::wstring()> task([state = state_, tool, input, executable = std::move(executable), tr = tr_] {
            if (tool != ping_tool && tool != trace_tool) return run_tool(tool, input, executable, tr, state->stop);
            const auto sink = [&](const Probe& sample) {
                std::lock_guard lock(state->mutex);
                if (state->pending.size() == 2048) state->pending.pop_front();
                state->pending.push_back(sample);
            };
            const auto code = tool == trace_tool ? trace(input, 30, 800, state->stop, sink) :
                                                  ping(input, 1000, 900, 0, state->stop, sink);
            return std::to_wstring(code);
        });
        work_ = task.get_future();
        std::thread(std::move(task)).detach();
    } catch (const std::exception&) {
        work_ = {};
        state_.reset();
        SetWindowTextW(result_, tr_(L"Could not start the diagnostic.", L"无法启动诊断。").c_str());
        return;
    }
    EnableWindow(picker_, FALSE);
    EnableWindow(run_, FALSE);
    EnableWindow(stop_, probe_run_ || tool == throughput_up || tool == throughput_down || tool == tcp_tool);
    EnableWindow(save_, FALSE);
    SetWindowTextW(result_, tr_(L"Running…", L"正在运行…").c_str());
}

void ToolsPanel::cancel() {
    if (state_) state_->stop = true;
    if (stop_) EnableWindow(stop_, FALSE);
}

void ToolsPanel::update() {
    if (!work_.valid()) return;
    const bool done = work_.wait_for(std::chrono::milliseconds(0)) == std::future_status::ready;
    bool changed = false;
    if (probe_run_) {
        std::deque<Probe> pending;
        {
            std::lock_guard lock(state_->mutex);
            pending.swap(state_->pending);
        }
        for (auto& sample : pending) {
            sent_ += sample.sent;
            if (sample.status == IP_SUCCESS && sample.rtt_ms) {
                if (!replies_) min_ = *sample.rtt_ms;
                ++replies_;
                min_ = std::min(min_, *sample.rtt_ms);
                max_ = std::max(max_, *sample.rtt_ms);
                total_ += *sample.rtt_ms;
            }
            if (probes_.size() == 2048) probes_.pop_front();
            probes_.push_back(std::move(sample));
            changed = true;
        }
    }
    if (done) {
        try {
            auto reply = work_.get();
            if (!probe_run_) result_text_ = std::move(reply);
            else probe_error_ = static_cast<DWORD>(std::stoul(reply));
        } catch (const std::exception&) {
            probe_error_ = ERROR_GEN_FAILURE;
            result_text_ = failure(tr_, probe_error_);
        }
        state_.reset();
        EnableWindow(picker_, TRUE);
        EnableWindow(run_, TRUE);
        EnableWindow(stop_, FALSE);
        if (!probe_run_) {
            EnableWindow(save_, !result_text_.empty());
            SetWindowTextW(result_, result_text_.c_str());
        }
    }
    if (probe_run_ && (changed || done)) show_probes(done, probe_error_);
}

void ToolsPanel::show_probes(bool done, DWORD error) {
    std::wstring text = active_input_ + L"\r\n";
    if (!path_run_) {
        text += tr_(L"Sent / replies  ", L"已发送 / 应答  ") + std::to_wstring(sent_) + L" / " + std::to_wstring(replies_);
        if (sent_) text += tr_(L"   Unanswered  ", L"   未应答  ") + format(100.0 * (sent_ - replies_) / sent_) + L"%";
        if (replies_) text += tr_(L"\r\nRTT min / avg / max  ", L"\r\nRTT 最小 / 平均 / 最大  ") + std::to_wstring(min_) +
            L" / " + format(static_cast<double>(total_) / replies_) + L" / " + std::to_wstring(max_) + L" ms";
    } else {
        text += done && !error ? tr_(L"Destination replied", L"目标已应答") : tr_(L"IPv4 hops", L"IPv4 跳点");
    }
    if (done && error) text += L"\r\n" + failure(tr_, error);
    text += L"\r\n\r\n";
    for (auto it = probes_.rbegin(); it != probes_.rend() && it - probes_.rbegin() < 100; ++it) {
        text += std::to_wstring(it->sequence) + L"  " + it->address + L"  " + probe_status(it->status);
        if (it->rtt_ms) text += L"  " + std::to_wstring(*it->rtt_ms) + L" ms";
        if (it->status && it->status != IP_TTL_EXPIRED_TRANSIT) text += L"  [" + std::to_wstring(it->status) + L"]";
        text += L"\r\n";
    }
    EnableWindow(save_, !probes_.empty());
    SetWindowTextW(result_, text.c_str());
    InvalidateRect(chart_, nullptr, FALSE);
}

void ToolsPanel::draw(const DRAWITEMSTRUCT& item) const {
    const auto rect = item.rcItem;
    FillRect(item.hDC, &rect, GetSysColorBrush(COLOR_WINDOW));
    SetBkMode(item.hDC, TRANSPARENT);
    const auto used = std::min<std::size_t>(120, probes_.size());
    auto first = probes_.end() - used;
    unsigned ceiling = 10;
    for (auto it = first; it != probes_.end(); ++it) if (it->rtt_ms) ceiling = std::max(ceiling, *it->rtt_ms);
    RECT label = rect;
    label.left += 6;
    label.top += 4;
    const auto title = L"RTT  0–" + std::to_wstring(ceiling) + L" ms";
    DrawTextW(item.hDC, title.c_str(), -1, &label, DT_SINGLELINE | DT_NOPREFIX);
    const int left = rect.left + 8, base = rect.bottom - 5, w = rect.right - left - 8;
    const auto pen = CreatePen(PS_SOLID, 2, RGB(35, 128, 76));
    const auto old = SelectObject(item.hDC, pen);
    bool previous = false;
    for (std::size_t i = 0; i < used; ++i) {
        const auto& sample = first[i];
        const int x = left + static_cast<int>(i) * w / 119;
        if (!sample.rtt_ms) {
            RECT marker{x, base - 5, x + 2, base};
            FillRect(item.hDC, &marker, GetSysColorBrush(COLOR_GRAYTEXT));
            previous = false;
            continue;
        }
        const int y = base - MulDiv(*sample.rtt_ms, std::max(0, base - static_cast<int>(rect.top) - 22), ceiling);
        if (previous) LineTo(item.hDC, x, y);
        else { MoveToEx(item.hDC, x, y, nullptr); LineTo(item.hDC, x + 1, y); }
        MoveToEx(item.hDC, x, y, nullptr);
        previous = true;
    }
    SelectObject(item.hDC, old);
    DeleteObject(pen);
}

void ToolsPanel::save() {
    const auto path = dialog_path(parent_, true, probe_run_);
    if (path.empty()) return;
    const auto text = probe_run_ ? ping_csv(std::vector<Probe>(probes_.begin(), probes_.end())) : result_text_;
    if (!save_utf8(path, text)) MessageBoxW(parent_, tr_(L"Could not save the diagnostic.", L"无法保存诊断。").c_str(),
                                          L"WiFi Clear", MB_OK | MB_ICONERROR);
}

}  // namespace wifi
