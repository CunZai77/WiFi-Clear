package cn.wificlear.app;

import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

public class DeviceNameDnsTest {
    private static final int ID = 0x3280;

    public static void main(String[] args) throws Exception {
        String query = DeviceNameDns.reverseName(new byte[]{(byte)192, (byte)168, 4, 27});
        check(query.equals("27.4.168.192.in-addr.arpa"));
        byte[] request = DeviceNameDns.request(query, ID);
        check(request[2] == 0 && request[3] == 0 && request[5] == 1);

        String expected = "chuangmi-camera-test.lan";
        byte[] reply = reply(request, 12, expected);
        check(DeviceNameDns.response(reply, reply.length, query, ID).equals(expected));
        check(DeviceNameDns.response(reply, reply.length, query, ID + 1).isEmpty());
        check(DeviceNameDns.response(reply, reply.length, "28.4.168.192.in-addr.arpa", ID).isEmpty());
        check(DeviceNameDns.response(reply, reply.length - 1, query, ID).isEmpty());

        byte[] wrongType = reply(request, 16, expected);
        check(DeviceNameDns.response(wrongType, wrongType.length, query, ID).isEmpty());
        byte[] truncated = Arrays.copyOf(reply, reply.length);
        truncated[2] |= 2;
        check(DeviceNameDns.response(truncated, truncated.length, query, ID).isEmpty());

        byte[] negative = Arrays.copyOf(reply, reply.length);
        negative[3] = 3;
        check(DeviceNameDns.response(negative, negative.length, query, ID).isEmpty());
        byte[] selfPointer = Arrays.copyOf(reply, reply.length);
        selfPointer[request.length + 1] = (byte)request.length;
        check(DeviceNameDns.response(selfPointer, selfPointer.length, query, ID).isEmpty());
        System.out.println("DEVICE_NAME_DNS_TESTS_OK 10/10");
    }

    private static byte[] reply(byte[] request, int type, String hostname) throws Exception {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        try (DataOutputStream out = new DataOutputStream(bytes)) {
            out.writeShort(ID);
            out.writeShort(0x8480);
            out.writeShort(1);
            out.writeShort(1);
            out.writeInt(0);
            out.write(request, 12, request.length - 12);
            out.writeShort(0xc00c);
            out.writeShort(type);
            out.writeShort(1);
            out.writeInt(60);
            out.writeShort(hostname.length() + 2);
            for (String label : hostname.split("\\.")) {
                out.writeByte(label.length());
                out.write(label.getBytes(StandardCharsets.US_ASCII));
            }
            out.writeByte(0);
        }
        return bytes.toByteArray();
    }

    private static void check(boolean passed) {
        if (!passed) throw new AssertionError();
    }
}
