# Interface previews

| Screen | What to look for |
| --- | --- |
| [Connection overview](screenshots/connection-overview.png) | Signal strength and link speed for the current connection |
| [Channel recommendations](screenshots/channel-recommendations.png) | Suggested channels and the nearby access points that overlap them |
| [Continuous ping](screenshots/continuous-ping.png) | Changes in latency across individual probes, including timeouts |

The multilingual READMEs share these three previews and the [app icon](wifi-clear-icon.svg). The previews use the sample data of the browser preview in [`tools/preview`](../tools/preview/), so the network names, addresses and readings are made up. Regenerate all three with `node tools/preview/readme-shots.cjs` (setup in [its README](../tools/preview/README.md#readme-screenshots)).
