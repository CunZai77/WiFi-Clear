#pragma once

#include <windows.h>

#include <map>
#include <utility>

namespace wifi {

inline HICON app_icon(UINT dpi, bool small) {
    const auto width = GetSystemMetricsForDpi(small ? SM_CXSMICON : SM_CXICON, dpi);
    const auto height = GetSystemMetricsForDpi(small ? SM_CYSMICON : SM_CYICON, dpi);
    if (width <= 0 || height <= 0) return nullptr;

    // Class and window icons can refer to the same handle. Keep each loaded
    // size alive until process shutdown, after both windows have closed.
    struct Icons {
        std::map<std::pair<int, int>, HICON> handles;
        ~Icons() { for (const auto& entry : handles) DestroyIcon(entry.second); }
    };
    static Icons cache;
    const auto size = std::pair{width, height};
    const auto found = cache.handles.find(size);
    if (found != cache.handles.end()) return found->second;
    const auto icon = static_cast<HICON>(LoadImageW(GetModuleHandleW(nullptr), MAKEINTRESOURCEW(101),
                                                    IMAGE_ICON, width, height, LR_DEFAULTCOLOR));
    if (icon) cache.handles.emplace(size, icon);
    return icon;
}

inline void set_class_icons(WNDCLASSEXW& window) {
    const auto dpi = GetDpiForSystem();
    window.hIcon = app_icon(dpi, false);
    window.hIconSm = app_icon(dpi, true);
}

inline void set_window_icons(HWND window, UINT dpi) {
    if (!dpi) dpi = GetDpiForSystem();
    if (const auto icon = app_icon(dpi, true))
        SendMessageW(window, WM_SETICON, ICON_SMALL, reinterpret_cast<LPARAM>(icon));
    if (const auto icon = app_icon(dpi, false))
        SendMessageW(window, WM_SETICON, ICON_BIG, reinterpret_cast<LPARAM>(icon));
}

inline HICON icon_for_request(WPARAM kind, LPARAM dpi) {
    if (dpi < 48 || dpi > 768 || (kind != ICON_SMALL && kind != ICON_BIG && kind != ICON_SMALL2)) return nullptr;
    return app_icon(static_cast<UINT>(dpi), kind != ICON_BIG);
}

}  // namespace wifi
