# Android application

The [WebView interface](assets/index.html) opens the connection overview, channel analysis and diagnostic tools. Start in [assets](assets/) for charts, screen layout and styles. Start in [MainActivity.java](java/cn/wificlear/app/MainActivity.java) for the Android side of the WebView bridge and Wi-Fi access.

The [Java package](java/cn/wificlear/app/) also contains roaming, terminal and survey code. The native traceroute and iPerf3 implementations live in [cpp](cpp/), with prebuilt libraries for each supported ABI in [jniLibs](jniLibs/). See the [build guide](../../../BUILD.md) for APK packaging.
