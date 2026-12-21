# Interface previews

| Screen | What to look for |
| --- | --- |
| [Connection overview](screenshots/connection-overview.png) | Signal strength and link speed for the current connection |
| [Channel recommendations](screenshots/channel-recommendations.png) | Suggested channels and the nearby access points that overlap them |
| [Continuous ping](screenshots/continuous-ping.png) | Changes in latency across individual probes, including timeouts |
| [Windows overview](screenshots/windows-overview.png) | Signal history and connection details on the desktop |
| [Windows network details](screenshots/windows-network-details.png) | An access point selected in the nearby network list |
| [OpenWrt overview](screenshots/router-overview.png) | Radio selection and the signal received from each client |
| [OpenWrt public IP](screenshots/router-public-ip.png) | Exit address, estimated location and network provider |

The multilingual READMEs share these previews and the [app icon](wifi-clear-icon.svg). All previews use sample data. To refresh them, run the relevant browser preview from the repository root and review the images before copying them here.

- Android uses `node tools/preview/readme-shots.cjs`. See [setup instructions](../tools/preview/README.md#readme-screenshots).
- The [Windows UI preview](../windows/ui/README.md) uses `node windows/ui/tools/shots.cjs 1280x800/light/overview.png` and the same command with `1280x800/light/network-details.png`. Copy the two images from `windows/ui/preview/shots/1280x800/light/` with a `windows-` prefix.
- The [LuCI smoke test](../router/README.md) renders the packaged page with sample API responses. Copy `build/desktop.png` as `router-overview.png` and `build/router-public-ip.png` under its original name.
