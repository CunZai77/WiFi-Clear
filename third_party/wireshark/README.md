# MAC manufacturer registry

WiFi Clear uses Wireshark's [manuf snapshot](manuf) as the source for its [offline manufacturer table](../../app/src/main/assets/oui.tsv). Wireshark generates manuf weekly from the IEEE registries: MA-L (24-bit prefixes), MA-M (28-bit), MA-S and the older IAB (36-bit). Each row maps an assigned MAC address block to a short and a full organization name. A match names the holder of the block, usually the maker of the Wi-Fi chip, module or board; it can cover many different device models and never names a model.

Downloaded: 2026-12-02 from https://www.wireshark.org/download/automated/data/manuf.gz (the snapshot header records the generating TShark version).

To refresh: download and unpack the file over `manuf`, update the date above, then run `node tools/oui/build-oui.cjs`. The script writes `app/src/main/assets/oui.tsv` with the date, source hash and entry counts in its header; update the counts in the app's [third-party notice](../../app/src/main/assets/THIRD_PARTY_NOTICE.txt) to match. Wireshark asks that the file be downloaded at most once a week.
