# Regression tests

From the repository root, run `npm ci` and then `npm test` to run the JavaScript suite. For a focused run, pass a test file directly to Node, for example `node --test tests/roaming.test.cjs`.

- [Radio](radio.test.cjs) and [roaming](roaming.test.cjs) cover Wi-Fi measurements and handoffs.
- [Fieldwork](fieldwork.test.cjs) and [survey](survey.test.cjs) cover field measurements and survey behavior.
- [DeviceNameDnsTest.java](DeviceNameDnsTest.java) exercises the Java DNS packet code separately. The [build guide](../BUILD.md#dns-packet-regression-test) gives the JDK commands.
