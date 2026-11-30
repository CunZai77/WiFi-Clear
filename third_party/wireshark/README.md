# MAC manufacturer registry

WiFi Clear uses Wireshark's [manuf snapshot](manuf) as the source for its [offline manufacturer table](../../app/src/main/assets/oui.json). Each registry row maps an assigned MAC address prefix to a short and full vendor name. A vendor match identifies the prefix holder and can cover many different device models.

The snapshot header records the generating TShark version and command. The app's [third-party notice](../../app/src/main/assets/THIRD_PARTY_NOTICE.txt) credits the data source.
