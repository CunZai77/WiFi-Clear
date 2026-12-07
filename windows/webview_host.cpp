#include "bridge_backend.h"
#include "webview_host.h"
#include "window_icons.h"

#include <commdlg.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <shellapi.h>
#include <wrl/client.h>
#include <WebView2.h>
#include "webview_uuids.inc"

#include <cstring>

namespace wifi {
namespace {

using Microsoft::WRL::ComPtr;
using namespace bridge;
constexpr wchar_t web_class[] = L"WiFiClearWebDesktop";
constexpr UINT fallback_message = WM_APP + 1;
constexpr wchar_t headers[] =
    L"Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    L"font-src 'self'; img-src 'self' data: blob:; connect-src 'none'; frame-src 'none'; worker-src 'none'; "
    L"object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\r\n"
    L"X-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nCache-Control: no-store\r\n";
struct Asset { std::wstring_view path; const wchar_t* mime; WORD id; };
#include "web_assets.inc"

template<class Interface, class Signature = decltype(&Interface::Invoke)> class Handler;

template<class Interface, class... Args>
class Handler<Interface, HRESULT (STDMETHODCALLTYPE Interface::*)(Args...)> final : public Interface {
public:
    explicit Handler(std::function<HRESULT(Args...)> callback) : callback_(std::move(callback)) {}
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID iid, void** object) override {
        if (!object) return E_POINTER;
        *object = nullptr;
        if (iid != __uuidof(Interface) && iid != __uuidof(IUnknown)) return E_NOINTERFACE;
        *object = static_cast<Interface*>(this);
        AddRef();
        return S_OK;
    }
    ULONG STDMETHODCALLTYPE AddRef() override { return ++references_; }
    ULONG STDMETHODCALLTYPE Release() override {
        const auto count = --references_;
        if (!count) delete this;
        return count;
    }
    HRESULT STDMETHODCALLTYPE Invoke(Args... args) override {
        try { return callback_(args...); }
        catch (const std::exception&) { return E_FAIL; }
    }
private:
    std::atomic<ULONG> references_{1};
    std::function<HRESULT(Args...)> callback_;
};

template<class Interface, class Callback>
ComPtr<Interface> handler(Callback callback) {
    ComPtr<Interface> result;
    result.Attach(new Handler<Interface>(std::move(callback)));
    return result;
}

template<class Core, class Interface, class Callback>
bool bind(Core* source, HRESULT (STDMETHODCALLTYPE Core::* add_event)(Interface*, EventRegistrationToken*), Callback callback) {
    EventRegistrationToken token{};
    return SUCCEEDED((source->*add_event)(handler<Interface>(std::move(callback)).Get(), &token));
}

struct FreeWide {
    void operator()(wchar_t* text) const { CoTaskMemFree(text); }
};

template<class Obj>
std::wstring read_string(Obj* obj, HRESULT (STDMETHODCALLTYPE Obj::* method)(LPWSTR*), std::size_t limit = 1024) {
    wchar_t* raw = nullptr;
    const auto status = (obj->*method)(&raw);
    const std::unique_ptr<wchar_t, FreeWide> owned(raw);
    if (FAILED(status) || !raw) return {};
    std::size_t length = 0;
    while (length <= limit && raw[length]) ++length;
    return length <= limit ? std::wstring(raw, length) : L"";
}

std::wstring loader_path() {
    std::wstring path(32768, L'\0');
    const auto size = GetModuleFileNameW(nullptr, path.data(), static_cast<DWORD>(path.size()));
    if (!size || size >= path.size()) return {};
    path.resize(size);
    const auto last = path.find_last_of(L"/\\");
    if (last == path.npos) return {};
    return path.substr(0, last + 1) + L"WebView2Loader.dll";
}

std::wstring profile_path() {
    wchar_t* folder = nullptr;
    const auto status = SHGetKnownFolderPath(FOLDERID_LocalAppData, KF_FLAG_CREATE, nullptr, &folder);
    const std::unique_ptr<wchar_t, FreeWide> root(folder);
    if (FAILED(status) || !root) return {};
    const std::wstring parent = std::wstring(root.get()) + L"\\WiFiClear";
    if (!CreateDirectoryW(parent.c_str(), nullptr) && GetLastError() != ERROR_ALREADY_EXISTS) return {};
    return parent + (fixture_build ? L"\\WebView2Fixture" : L"\\WebView2");
}

bool unsafe_environment() {
    constexpr const wchar_t* names[] = {L"WEBVIEW2_BROWSER_EXECUTABLE_FOLDER", L"WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
        L"WEBVIEW2_USER_DATA_FOLDER", L"WEBVIEW2_RELEASE_CHANNEL_PREFERENCE", L"WEBVIEW2_PIPE_FOR_SCRIPT_DEBUGGER",
        L"WEBVIEW2_WAIT_FOR_SCRIPT_DEBUGGER"};
    for (const auto* name : names) if (GetEnvironmentVariableW(name, nullptr, 0)) return true;
    return false;
}

std::string languages() {
    ULONG count = 0, length = 0;
    if (!GetUserPreferredUILanguages(MUI_LANGUAGE_NAME, &count, nullptr, &length) || length > 4096 || !length) return "en";
    std::wstring list(length, L'\0');
    if (!GetUserPreferredUILanguages(MUI_LANGUAGE_NAME, &count, list.data(), &length)) return "en";
    std::wstring values;
    for (const wchar_t* name = list.c_str(); *name; name += std::wcslen(name) + 1) {
        if (!values.empty()) values += L',';
        values += name;
    }
    return utf8(values);
}

bool system_dark() {
    DWORD use_light = 1, size = sizeof(use_light);
    RegGetValueW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize",
                 L"AppsUseLightTheme", RRF_RT_REG_DWORD, nullptr, &use_light, &size);
    return !use_light;
}

bool clipboard(HWND owner, const std::wstring& text) {
    const auto bytes = (text.size() + 1) * sizeof(wchar_t);
    const HGLOBAL storage = GlobalAlloc(GMEM_MOVEABLE, bytes);
    if (!storage) return false;
    const auto data = GlobalLock(storage);
    if (!data) { GlobalFree(storage); return false; }
    std::memcpy(data, text.c_str(), bytes);
    GlobalUnlock(storage);
    bool success = false;
    if (OpenClipboard(owner)) {
        success = EmptyClipboard() && SetClipboardData(CF_UNICODETEXT, storage);
        CloseClipboard();
    }
    if (!success) GlobalFree(storage);
    return success;
}

std::wstring choose_file(HWND owner, bool save, const wchar_t* extension, const wchar_t* filter) {
    wchar_t path[4096]{};
    if (save) std::wcscpy(path, (std::wstring(L"WiFi-Clear-report.") + extension).c_str());
    OPENFILENAMEW dialog{};
    dialog.lStructSize = sizeof(dialog);
    dialog.hwndOwner = owner;
    dialog.lpstrFile = path;
    dialog.nMaxFile = std::size(path);
    dialog.lpstrFilter = filter;
    dialog.lpstrDefExt = extension;
    dialog.Flags = OFN_EXPLORER | OFN_NOCHANGEDIR | OFN_PATHMUSTEXIST | OFN_DONTADDTORECENT |
        (save ? OFN_OVERWRITEPROMPT : OFN_FILEMUSTEXIST);
    return (save ? GetSaveFileNameW(&dialog) : GetOpenFileNameW(&dialog)) ? path : L"";
}

class Shell : public std::enable_shared_from_this<Shell> {
public:
    bool run(HINSTANCE instance, int show);

private:
    static LRESULT CALLBACK window_proc(HWND, UINT, WPARAM, LPARAM);
    LRESULT window_message(UINT, WPARAM, LPARAM);
    bool initialize();
    bool configure();
    bool hooks();
    HRESULT resource(ICoreWebView2WebResourceRequestedEventArgs* args);
    void message(ICoreWebView2WebMessageReceivedEventArgs* args);
    void dispatch(const Request& request);
    void post(const std::string& json);
    void fail();
    void layout();
    void save(const Request& request);
    void apply_colors();

    HWND window_{};
    int show_{};
    ComPtr<ICoreWebView2Environment> environment_;
    ComPtr<ICoreWebView2Controller> controller_;
    ComPtr<ICoreWebView2> view_;
    Backend backend_;
    bool began_navigation_{}, ready_{}, fallback_{}, modal_{}, dark_{system_dark()};
    std::string language_, appearance_{"system"}, languages_{languages()};
    ULONGLONG deadline_{}, message_window_{}, next_action_{}, next_refresh_{};
    unsigned messages_{};
};

bool Shell::run(HINSTANCE instance, int show) {
    WNDCLASSEXW cls{};
    cls.cbSize = sizeof(cls);
    cls.lpfnWndProc = window_proc;
    cls.hInstance = instance;
    set_class_icons(cls);
    cls.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    cls.hbrBackground = GetSysColorBrush(COLOR_WINDOW);
    cls.lpszClassName = web_class;
    if (!RegisterClassExW(&cls)) return false;
    show_ = show;
    const UINT dpi = GetDpiForSystem();
    const int width = MulDiv(1280, dpi, 96), height = MulDiv(800, dpi, 96);
    if (!CreateWindowExW(0, web_class, L"WiFi Clear", WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN,
                         CW_USEDEFAULT, CW_USEDEFAULT, width, height, nullptr, nullptr, instance, this)) return false;
    if (!initialize()) {
        DestroyWindow(window_);
        // A synchronous failure still posts the private loop's quit message.
        MSG discarded{};
        PeekMessageW(&discarded, nullptr, WM_QUIT, WM_QUIT, PM_REMOVE);
        return false;
    }
    deadline_ = GetTickCount64() + 12000;
    SetTimer(window_, 1, 80, nullptr);
    MSG native{};
    int status;
    while ((status = GetMessageW(&native, nullptr, 0, 0)) > 0) {
        TranslateMessage(&native);
        DispatchMessageW(&native);
    }
    if (window_) DestroyWindow(window_);
    return status == 0 && !fallback_;
}

bool Shell::initialize() {
    const auto path = loader_path(), profile = profile_path();
    if (path.empty() || profile.empty() || unsafe_environment()) return false;
    // Keep the Microsoft loader resident for the process lifetime. It can still
    // hold asynchronous WebView callbacks after a startup timeout.
    const HMODULE loader = LoadLibraryExW(path.c_str(), nullptr, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (!loader) return false;
    using Create = HRESULT (STDAPICALLTYPE*)(PCWSTR, PCWSTR, ICoreWebView2EnvironmentOptions*,
        ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler*);
    Create create{};
    const auto address = GetProcAddress(loader, "CreateCoreWebView2EnvironmentWithOptions");
    static_assert(sizeof(address) == sizeof(create));
    std::memcpy(&create, &address, sizeof(create));
    if (!create) return false;
    const auto weak = weak_from_this();
    const auto callback = handler<ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler>(
        [weak](HRESULT status, ICoreWebView2Environment* environment) -> HRESULT {
            const auto shell = weak.lock();
            if (!shell || !shell->window_) return S_OK;
            if (FAILED(status) || !environment) { shell->fail(); return S_OK; }
            shell->environment_ = environment;
            const auto next = handler<ICoreWebView2CreateCoreWebView2ControllerCompletedHandler>(
                [weak](HRESULT controller_status, ICoreWebView2Controller* controller) -> HRESULT {
                    const auto self = weak.lock();
                    if (!self || !self->window_) return S_OK;
                    if (FAILED(controller_status) || !controller) { self->fail(); return S_OK; }
                    self->controller_ = controller;
                    if (!self->configure()) self->fail();
                    return S_OK;
                });
            if (FAILED(environment->CreateCoreWebView2Controller(shell->window_, next.Get()))) shell->fail();
            return S_OK;
        });
    return SUCCEEDED(create(nullptr, profile.c_str(), nullptr, callback.Get()));
}

bool Shell::configure() {
    if (FAILED(controller_->put_IsVisible(FALSE)) || FAILED(controller_->get_CoreWebView2(&view_)) || !view_) return false;
    ComPtr<ICoreWebView2Settings> settings;
    if (FAILED(view_->get_Settings(&settings)) || !settings ||
        FAILED(settings->put_AreHostObjectsAllowed(FALSE)) ||
        FAILED(settings->put_IsWebMessageEnabled(TRUE)) ||
        FAILED(settings->put_AreDevToolsEnabled(FALSE)) ||
        FAILED(settings->put_AreDefaultContextMenusEnabled(FALSE)) ||
        FAILED(settings->put_AreDefaultScriptDialogsEnabled(FALSE)) ||
        FAILED(settings->put_IsBuiltInErrorPageEnabled(FALSE)) ||
        FAILED(settings->put_IsZoomControlEnabled(FALSE)) ||
        FAILED(settings->put_IsStatusBarEnabled(FALSE))) return false;
    ComPtr<ICoreWebView2Settings3> settings3;
    ComPtr<ICoreWebView2Settings4> settings4;
    if (FAILED(settings.As(&settings3)) || FAILED(settings3->put_AreBrowserAcceleratorKeysEnabled(FALSE)) ||
        FAILED(settings.As(&settings4)) || FAILED(settings4->put_IsPasswordAutosaveEnabled(FALSE)) ||
        FAILED(settings4->put_IsGeneralAutofillEnabled(FALSE)) || !hooks()) return false;
    layout();
    apply_colors();
    const auto seed = L"window.__wificlearHost=Object.freeze(" + wide(state_json(dark_, languages_)) + L");";
    const auto callback = handler<ICoreWebView2AddScriptToExecuteOnDocumentCreatedCompletedHandler>(
        [weak = weak_from_this()](HRESULT status, PCWSTR) -> HRESULT {
            if (const auto self = weak.lock(); self && self->window_)
                if (FAILED(status) || FAILED(self->view_->Navigate(document))) self->fail();
            return S_OK;
        });
    return SUCCEEDED(view_->AddScriptToExecuteOnDocumentCreated(seed.c_str(), callback.Get()));
}

bool Shell::hooks() {
    ComPtr<ICoreWebView2_22> request_sources;
    ComPtr<ICoreWebView2_18> external;
    ComPtr<ICoreWebView2_4> downloads;
    if (FAILED(view_.As(&request_sources)) || FAILED(view_.As(&external)) || FAILED(view_.As(&downloads)) ||
        FAILED(request_sources->AddWebResourceRequestedFilterWithRequestSourceKinds(L"*", COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL,
            COREWEBVIEW2_WEB_RESOURCE_REQUEST_SOURCE_KINDS_ALL))) return false;
    const auto weak = weak_from_this();
    if (fixture_build && !bind(view_.Get(), &ICoreWebView2::add_DocumentTitleChanged, [weak](auto*, auto*) -> HRESULT {
        if (const auto self = weak.lock(); self && self->window_ &&
            read_string(self->view_.Get(), &ICoreWebView2::get_DocumentTitle) == L"WEBVIEW_FIXTURE_PASS")
            SetWindowTextW(self->window_, L"WEBVIEW_FIXTURE_PASS");
        return S_OK;
    })) return false;
    return
        bind(view_.Get(), &ICoreWebView2::add_WebResourceRequested, [weak](auto*, auto* args) -> HRESULT {
            if (const auto self = weak.lock()) return self->resource(args);
            return E_FAIL;
        }) &&
        bind(view_.Get(), &ICoreWebView2::add_NavigationStarting, [weak](auto*, auto* args) -> HRESULT {
            const auto self = weak.lock();
            if (!self || self->began_navigation_ ||
                !document_uri(read_string(args, &ICoreWebView2NavigationStartingEventArgs::get_Uri)))
                return args->put_Cancel(TRUE);
            self->began_navigation_ = true;
            return S_OK;
        }) &&
        bind(view_.Get(), &ICoreWebView2::add_FrameNavigationStarting, [](auto*, auto* args) -> HRESULT {
            return args->put_Cancel(TRUE);
        }) &&
        bind(view_.Get(), &ICoreWebView2::add_SourceChanged, [weak](auto*, auto*) -> HRESULT {
            if (const auto self = weak.lock(); self && self->ready_ &&
                !document_uri(read_string(self->view_.Get(), &ICoreWebView2::get_Source))) self->fail();
            return S_OK;
        }) &&
        bind(view_.Get(), &ICoreWebView2::add_NavigationCompleted, [weak](auto*, auto* args) -> HRESULT {
            const auto self = weak.lock();
            if (!self || !self->window_ || self->ready_) return S_OK;
            BOOL successful = FALSE;
            if (FAILED(args->get_IsSuccess(&successful)) || !successful ||
                !document_uri(read_string(self->view_.Get(), &ICoreWebView2::get_Source))) {
                self->fail();
                return S_OK;
            }
            self->ready_ = true;
            self->layout();
            ShowWindow(self->window_, self->show_);
            self->backend_.refresh(false);
            self->next_refresh_ = GetTickCount64() + 3000;
            return S_OK;
        }) &&
        bind(view_.Get(), &ICoreWebView2::add_WebMessageReceived, [weak](auto*, auto* args) -> HRESULT {
            if (const auto self = weak.lock()) self->message(args);
            return S_OK;
        }) &&
        bind(view_.Get(), &ICoreWebView2::add_NewWindowRequested, [](auto*, auto* args) -> HRESULT {
            return args->put_Handled(TRUE);
        }) &&
        bind(view_.Get(), &ICoreWebView2::add_PermissionRequested, [](auto*, auto* args) -> HRESULT {
            return args->put_State(COREWEBVIEW2_PERMISSION_STATE_DENY);
        }) &&
        bind(downloads.Get(), &ICoreWebView2_4::add_DownloadStarting, [](auto*, auto* args) -> HRESULT {
            args->put_Handled(TRUE);
            return args->put_Cancel(TRUE);
        }) &&
        bind(external.Get(), &ICoreWebView2_18::add_LaunchingExternalUriScheme, [](auto*, auto* args) -> HRESULT {
            return args->put_Cancel(TRUE);
        }) &&
        bind(view_.Get(), &ICoreWebView2::add_ProcessFailed, [weak](auto*, auto*) -> HRESULT {
            if (const auto self = weak.lock()) self->fail();
            return S_OK;
        });
}

HRESULT Shell::resource(ICoreWebView2WebResourceRequestedEventArgs* args) {
    ComPtr<ICoreWebView2WebResourceRequest> request;
    ComPtr<ICoreWebView2WebResourceResponse> response;
    ComPtr<IStream> stream;
    const Asset* asset = nullptr;
    if (SUCCEEDED(args->get_Request(&request)) && request &&
        read_string(request.Get(), &ICoreWebView2WebResourceRequest::get_Method) == L"GET") {
        const auto uri = read_string(request.Get(), &ICoreWebView2WebResourceRequest::get_Uri);
        if (const auto path = resource_path(uri)) {
            const auto found = std::find_if(std::begin(web_assets), std::end(web_assets),
                [&](const Asset& entry) { return entry.path == *path; });
            if (found != std::end(web_assets)) asset = &*found;
        }
    }
    if (asset) {
        const auto resource = FindResourceW(nullptr, MAKEINTRESOURCEW(asset->id), RT_RCDATA);
        if (resource) {
            const auto* bytes = static_cast<const BYTE*>(LockResource(LoadResource(nullptr, resource)));
            if (bytes) stream.Attach(SHCreateMemStream(bytes, SizeofResource(nullptr, resource)));
        }
    }
    const auto response_headers = stream ? std::wstring(headers) + L"Content-Type: " + asset->mime + L"\r\n" : headers;
    const auto status = environment_->CreateWebResourceResponse(stream.Get(), stream ? 200 : 403,
        stream ? L"OK" : L"Forbidden", response_headers.c_str(), &response);
    if (FAILED(status) || !response || FAILED(args->put_Response(response.Get()))) {
        fail();
        return E_FAIL;
    }
    return S_OK;
}

void Shell::message(ICoreWebView2WebMessageReceivedEventArgs* args) {
    if (!ready_ || modal_ || IsIconic(window_) ||
        !document_uri(read_string(args, &ICoreWebView2WebMessageReceivedEventArgs::get_Source)) ||
        !document_uri(read_string(view_.Get(), &ICoreWebView2::get_Source))) return;
    const auto now = GetTickCount64();
    if (now - message_window_ >= 1000) { message_window_ = now; messages_ = 0; }
    if (++messages_ > 96) return;
    const auto request = decode(utf8(read_string(args, &ICoreWebView2WebMessageReceivedEventArgs::get_WebMessageAsJson, message_limit)));
    if (request.request) dispatch(*request.request);
    else if (request.failure_callback) {
        post(event(request.failure_callback, "Unsupported or invalid diagnostic request."));
        post(event("onNativeError", "Unsupported or invalid diagnostic request."));
    }
}

void Shell::post(const std::string& json) {
    if (!ready_ || !view_ || !document_uri(read_string(view_.Get(), &ICoreWebView2::get_Source))) return;
    const auto encoded = wide(json);
    if (!encoded.empty()) view_->PostWebMessageAsJson(encoded.c_str());
}

void Shell::dispatch(const Request& request) {
    const auto send = [this](const std::string& text) { post(text); };
    switch (request.op) {
        case Op::refresh: backend_.refresh(false); return;
        case Op::scan: backend_.refresh(true); return;
        case Op::cancel: backend_.stop(request.suite); return;
        case Op::language: language_ = request.text; post(state_event(dark_, languages_, language_)); return;
        case Op::appearance:
            appearance_ = request.text;
            apply_colors();
            return;
        case Op::mac: backend_.mac(request.text, send); return;
        default: break;
    }
    switch (request.op) {
        case Op::copy: case Op::settings: case Op::export_text: case Op::export_csv: case Op::export_json: case Op::export_html: {
            const auto now = GetTickCount64();
            if (now < next_action_) return;
            next_action_ = now + 500;
            break;
        }
        default: break;
    }
    switch (request.op) {
        case Op::copy:
            if (!clipboard(window_, wide(request.text))) post(event("onNativeError", "Clipboard is unavailable."));
            return;
        case Op::settings: {
            const auto* destination = request.text == "location-settings" ? L"ms-settings:privacy-location" :
                request.text == "wifi-settings" ? L"ms-settings:network-wifi" : L"ms-settings:privacy-location";
            if (reinterpret_cast<INT_PTR>(ShellExecuteW(window_, L"open", destination, nullptr, nullptr, SW_SHOWNORMAL)) <= 32)
                post(event("onNativeError", "Windows could not open Settings."));
            return;
        }
        case Op::export_text: case Op::export_csv: case Op::export_json: case Op::export_html: save(request); return;
        case Op::benchmark: {
            std::wstring executable;
            if (!backend_.busy()) {
                modal_ = true;
                executable = choose_file(window_, false, L"exe", L"iPerf3 (iperf3.exe)\0iperf3.exe\0");
                modal_ = false;
            }
            if (window_ && !fallback_) backend_.start(request, executable, send);
            return;
        }
        default: backend_.start(request, {}, send); return;
    }
}

void Shell::apply_colors() {
    const bool dark = appearance_ == "system" ? dark_ : appearance_ == "dark";
    ComPtr<ICoreWebView2Controller2> colors;
    if (controller_ && SUCCEEDED(controller_.As(&colors))) {
        const COREWEBVIEW2_COLOR color = dark ? COREWEBVIEW2_COLOR{255, 12, 16, 14} : COREWEBVIEW2_COLOR{255, 243, 247, 244};
        colors->put_DefaultBackgroundColor(color);
    }
    static const auto library = LoadLibraryExW(L"dwmapi.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (!library) return;
    using Attribute = HRESULT (WINAPI*)(HWND, DWORD, const void*, DWORD);
    Attribute set{};
    const auto entry = GetProcAddress(library, "DwmSetWindowAttribute");
    static_assert(sizeof(entry) == sizeof(set));
    std::memcpy(&set, &entry, sizeof(set));
    if (!set) return;
    const BOOL immersive = dark;
    const COLORREF caption = dark ? RGB(21, 40, 27) : RGB(216, 240, 214);
    const COLORREF text = dark ? RGB(238, 243, 239) : RGB(20, 28, 23);
    set(window_, 20, &immersive, sizeof(immersive)); // DWMWA_USE_IMMERSIVE_DARK_MODE
    set(window_, 35, &caption, sizeof(caption));     // DWMWA_CAPTION_COLOR
    set(window_, 36, &text, sizeof(text));           // DWMWA_TEXT_COLOR
}

void Shell::save(const Request& request) {
    const wchar_t* ext = L"txt";
    const wchar_t* filter = L"Text (*.txt)\0*.txt\0";
    if (request.op == Op::export_csv) { ext = L"csv"; filter = L"CSV (*.csv)\0*.csv\0"; }
    else if (request.op == Op::export_json) { ext = L"json"; filter = L"JSON (*.json)\0*.json\0"; }
    else if (request.op == Op::export_html) { ext = L"html"; filter = L"HTML (*.html)\0*.html\0"; }
    modal_ = true;
    const auto path = choose_file(window_, true, ext, filter);
    modal_ = false;
    if (path.empty()) return;
    const auto contents = wide(request.text);
    const auto text = request.op == Op::export_html ?
        L"<!doctype html><meta charset=\"utf-8\"><meta http-equiv=\"Content-Security-Policy\" "
        L"content=\"default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'\">" + contents : contents;
    if (!save_utf8(path, text)) post(event("onNativeError", "Windows could not save the report."));
}

void Shell::fail() {
    fallback_ = true;
    ready_ = false;
    backend_.stop();
    if (window_) PostMessageW(window_, fallback_message, 0, 0);
}

void Shell::layout() {
    if (!controller_) return;
    const bool minimized = IsIconic(window_) != FALSE;
    RECT bounds{};
    GetClientRect(window_, &bounds);
    controller_->put_Bounds(bounds);
    controller_->put_IsVisible(ready_ && !minimized);
    backend_.suspend(minimized);
}

LRESULT CALLBACK Shell::window_proc(HWND hwnd, UINT message, WPARAM w, LPARAM l) {
    if (message == WM_NCCREATE) {
        const auto self = static_cast<Shell*>(reinterpret_cast<CREATESTRUCTW*>(l)->lpCreateParams);
        self->window_ = hwnd;
        SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(self));
    }
    const auto self = reinterpret_cast<Shell*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
    return self ? self->window_message(message, w, l) : DefWindowProcW(hwnd, message, w, l);
}

LRESULT Shell::window_message(UINT message, WPARAM w, LPARAM l) {
    switch (message) {
        case WM_CREATE: set_window_icons(window_, GetDpiForWindow(window_)); return 0;
        case WM_GETICON:
            if (const auto icon = icon_for_request(w, l)) return reinterpret_cast<LRESULT>(icon);
            break;
        case WM_TIMER:
            if (!ready_ && GetTickCount64() >= deadline_) fail();
            else if (ready_) {
                const auto now = GetTickCount64();
                if (!IsIconic(window_) && now >= next_refresh_) {
                    next_refresh_ = now + 3000;
                    backend_.refresh(false);
                }
                backend_.tick([this](const std::string& text) { post(text); });
            }
            return 0;
        case WM_SETTINGCHANGE: {
            const auto next_dark = system_dark();
            const auto next_languages = languages();
            if (next_dark != dark_ || next_languages != languages_) {
                dark_ = next_dark;
                languages_ = next_languages;
                apply_colors();
                post(state_event(dark_, languages_, language_));
            }
            break;
        }
        case WM_SIZE: layout(); return 0;
        case WM_MOVE:
            if (controller_) controller_->NotifyParentWindowPositionChanged();
            break;
        case WM_DPICHANGED: {
            set_window_icons(window_, HIWORD(w));
            const auto& rect = *reinterpret_cast<const RECT*>(l);
            SetWindowPos(window_, nullptr, rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top, SWP_NOACTIVATE | SWP_NOZORDER);
            return 0;
        }
        case WM_GETMINMAXINFO: {
            const auto info = reinterpret_cast<MINMAXINFO*>(l);
            auto dpi = GetDpiForWindow(window_);
            if (!dpi) dpi = 96;
            info->ptMinTrackSize.x = MulDiv(480, dpi, 96);
            info->ptMinTrackSize.y = MulDiv(600, dpi, 96);
            return 0;
        }
        case fallback_message:
        case WM_CLOSE: DestroyWindow(window_); return 0;
        case WM_DESTROY:
            KillTimer(window_, 1);
            ready_ = false;
            backend_.stop();
            if (controller_) controller_->Close();
            view_.Reset();
            controller_.Reset();
            environment_.Reset();
            PostQuitMessage(0);
            return 0;
        case WM_NCDESTROY: {
            const auto old = window_;
            window_ = nullptr;
            SetWindowLongPtrW(old, GWLP_USERDATA, 0);
            return DefWindowProcW(old, message, w, l);
        }
    }
    return DefWindowProcW(window_, message, w, l);
}

}  // namespace

bool run_webview(HINSTANCE instance, int show, const wchar_t* args) {
    const std::wstring_view command(args ? args : L"");
    if (fixture_build ? command != L"--webview-fixture" : (!command.empty() && command != L"--webview")) return false;
    const auto status = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
    if (FAILED(status)) return false;
    const auto handled = std::make_shared<Shell>()->run(instance, show);
    CoUninitialize();
    return handled;
}

}  // namespace wifi
