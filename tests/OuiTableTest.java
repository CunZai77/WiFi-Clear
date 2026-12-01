package cn.wificlear.app;

import java.io.ByteArrayInputStream;
import java.io.FileInputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

/** Offline manufacturer table: parsing, longest-prefix lookup for MA-L / MA-M / MA-S, and the address bits. */
public class OuiTableTest {
    private static int checks;

    public static void main(String[] args) throws Exception {
        // Synthetic table: a 24-bit block with a 28-bit and a 36-bit block inside it, so the longest match must win.
        String text = "# header\nBig Maker\tAABBCC 001122\nMid Maker\tAABBCCD\nSmall Maker\tAABBCCDE1\n";
        OuiTable t = OuiTable.read(new ByteArrayInputStream(text.getBytes(StandardCharsets.UTF_8)));
        check(t.size() == 4);
        check(t.lookup("aa:bb:cc:12:34:56").name.equals("Big Maker") && t.lookup("aa:bb:cc:12:34:56").registry.equals("MA-L"));
        check(t.lookup("AA-BB-CC-D0-00-01").name.equals("Mid Maker") && t.lookup("AA-BB-CC-D0-00-01").registry.equals("MA-M"));
        check(t.lookup("aabb.ccde.1f00").name.equals("Small Maker") && t.lookup("aabb.ccde.1f00").registry.equals("MA-S"));
        check(t.lookup("aa:bb:cc:de:2f:00").name.equals("Mid Maker"));
        check(t.lookup("00:11:22:33:44:55").prefix.equals("001122"));
        check(t.lookup("12:34:56:78:9a:bc") == null && t.lookup("not a mac") == null && t.lookup(null) == null);
        check(OuiTable.locallyAdministered("7E644A9C1E06") && !OuiTable.locallyAdministered("64644A9C1E05"));
        check(OuiTable.locallyAdministered("02000000AB01") && !OuiTable.locallyAdministered("5CA002B0DB38"));
        check(OuiTable.multicast("01005E000001") && !OuiTable.multicast("5CA002B0DB38"));

        // The shipped table.
        String path = args.length > 0 ? args[0] : "app/src/main/assets/oui.tsv";
        OuiTable real;
        try (InputStream in = new FileInputStream(path)) { real = OuiTable.read(in); }
        check(real.size() > 55000);
        check(real.lookup("60:a3:e3:85:84:bc").name.startsWith("Tp-Link"));
        check(real.lookup("e0:e8:bb:00:00:01").name.startsWith("Unicom Vsens"));
        check(real.lookup("00:15:eb:00:00:01").name.equals("zte corporation"));
        check(real.lookup("00:2f:d9:00:00:01").name.startsWith("Fiberhome"));
        check(real.lookup("0c:61:f9:00:00:01").name.startsWith("Tozed Kangwei"));
        OuiTable.Match mam = real.lookup("9c:43:1e:90:00:01"), mas = real.lookup("70:b3:d5:d9:f0:01");
        check(mam != null && mam.registry.equals("MA-M") && mam.prefix.equals("9C431E9"));
        check(mas != null && mas.registry.equals("MA-S") && mas.prefix.equals("70B3D5D9F"));
        // The CPE from the device report (5c:a0:02:b0:db:38): 5C-A0-02 is not assigned in any IEEE registry as of the
        // table's date, so the lookup must come back empty rather than borrow a neighbouring block.
        check(real.lookup("5c:a0:02:b0:db:38") == null);
        System.out.println("OUI_TABLE_TESTS_OK " + checks + "/" + checks);
    }

    private static void check(boolean value) {
        checks++;
        if (!value) throw new AssertionError("check " + checks + " failed");
    }
}
