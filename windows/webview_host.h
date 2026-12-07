#pragma once

#include <windows.h>

namespace wifi {

// Returns true when the desktop web window ran and the user closed it.
// False lets the caller start the ordinary Win32 window.
bool run_webview(HINSTANCE instance, int show, const wchar_t* command_line);

}  // namespace wifi
