#pragma once

#include <windows.h>
#include <string>

namespace wifi {

// Only call with a constant Windows component name or subdirectory.
inline std::wstring system_path(const wchar_t* component) {
    wchar_t directory[MAX_PATH]{};
    const auto size = GetSystemDirectoryW(directory, MAX_PATH);
    if (!size || size >= MAX_PATH) return {};
    return std::wstring(directory, size) + L"\\" + component;
}

inline HMODULE load_system_library(const wchar_t* component) {
    const auto path = system_path(component);
    return path.empty() ? nullptr : LoadLibraryExW(path.c_str(), nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
}

}
