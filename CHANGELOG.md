# Changelog

## 1.2.1

- Android, Windows and OpenWrt now show the estimated location and ISP for the exit address reported by ipify. The IP remains visible if ipwho.is is unavailable or reports a different address.
- On Android the lookup follows the system network, including VPN routing when applicable. You can still enter a public IPv4 address or classify a private address offline. Wi-Fi diagnostics keep their original network binding.
- Windows 1.2.1.0 and LuCI 1.2.1-1 share the result view with Android. Split routing can give other websites different exit addresses.

### OpenWrt 1.2.1-2

- Without an active wireless interface, Channels and Nearby Wi-Fi stay in the navigation and show an empty state.
- Nearby Wi-Fi no longer goes blank when a wireless interface appears or disappears while it is open.

## 1.2.0

- A new interface: overview, channels, networks and the toolbox use one data-dashboard layout with a floating tab bar, and every tool page follows the same pattern. The launcher icon is new.
- The interface is available in 简体中文, 繁體中文, English, 日本語, 한국어, Türkçe, Русский and Deutsch. It follows the phone's language and can be changed in settings; native screens and dialogs use the same language.
- The app draws edge to edge on every screen and keeps its content clear of the status bar, navigation bar and display cutout.
- Refresh scan always asks Android at once; the app no longer adds a cooldown. When Android refuses or returns nothing new, the last results stay with their age and a short note says so. Settings explain how to turn off Android's own scan limit in developer options.
- The offline manufacturer table is rebuilt from the current IEEE registries and now includes 28-bit (MA-M) and 36-bit (MA-S) blocks. Locally administered addresses are named as such and point to the likely same device; more Chinese CPE, ONT, hotspot and module makers have local names; a separate line guesses the brand or operator from default network names.
- Every sheet and dialog opens centred with equal margins; the details tab bar no longer lets content show above it; the 6 GHz chart no longer cuts a channel label at its edge.
- Drop-down lists and confirmations open in the app's own style instead of the system's; checkboxes, the survey and camera screens and native dialogs use the app's colours in light and dark.

## 1.1.5

- The mobile navigation has four main destinations. The glossary and roaming test are accessible from the toolbox.
- Channel analysis compares up to two candidates with the observed overlap, nearby AP count and signal levels.
- The foreground ping test can run until stopped. Each response is plotted, and errors and timeouts remain visible.
- Network health checks report gateway latency, DNS and web results. A configured LAN iPerf3 server enables throughput measurements.
- The camera hints view uses local DNS names, service advertisements and common ports. Devices with insufficient identifying information are shown as unknown.
