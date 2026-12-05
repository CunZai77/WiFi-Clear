# Regression tests

From the repository root, run `npm ci` and then `npm test` to run the JavaScript suite. For a focused run, pass a test file directly to Node, for example `node --test tests/roaming.test.cjs`.

- [Radio](radio.test.cjs) and [roaming](roaming.test.cjs) cover Wi-Fi measurements and handoffs.
- [Fieldwork](fieldwork.test.cjs) and [survey](survey.test.cjs) cover field measurements and survey behavior.
- [DeviceNameDnsTest.java](DeviceNameDnsTest.java) exercises the Java DNS packet code separately. The [build guide](../BUILD.md#dns-packet-regression-test) gives the JDK commands.
- [Device fixes](device-fixes.test.cjs) covers what the first test build showed on a phone: no scan cooldown, the vendor wording (registry, locally administered addresses, guesses from the network name), centred dialogs, the in-app picker and confirmations, and the native theme.
- [Edge to edge](edge-to-edge.test.cjs) checks the native window code at source level: no `Window.getInsetsController()` (it throws before the decor exists), every activity drawn edge to edge, and the insets reaching the page.
- [OuiTableTest.java](OuiTableTest.java) checks the offline manufacturer table and its longest-prefix lookup with a JDK alone; see the [build guide](../BUILD.md#manufacturer-table).
