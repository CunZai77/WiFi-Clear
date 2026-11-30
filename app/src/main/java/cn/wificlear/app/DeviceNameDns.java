package cn.wificlear.app;

import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;

/** DNS PTR requests and matching replies for local device names. */
final class DeviceNameDns {
    private static final int PTR = 12;
    private static final int IN = 1;

    static String reverseName(byte[] address) {
        return (address[3] & 255) + "." + (address[2] & 255) + "."
            + (address[1] & 255) + "." + (address[0] & 255) + ".in-addr.arpa";
    }

    static byte[] request(String name, int id) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] header = {(byte)(id >> 8), (byte)id, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0};
        out.write(header, 0, header.length);
        for (String label : name.split("\\.")) {
            byte[] bytes = label.getBytes(StandardCharsets.US_ASCII);
            out.write(bytes.length);
            out.write(bytes, 0, bytes.length);
        }
        out.write(0);
        out.write(0);
        out.write(PTR);
        out.write(0);
        out.write(IN);
        return out.toByteArray();
    }

    static String response(byte[] packet, int length, String query, int id) {
        if (length < 12 || length > packet.length) return "";
        // A successful, complete response to our single question.
        if (u16(packet, 0) != id || (u16(packet, 2) & 0xfa0f) != 0x8000 || u16(packet, 4) != 1)
            return "";
        int[] pos = {12};
        String question = name(packet, length, pos);
        if (!query.equalsIgnoreCase(question) || pos[0] + 4 > length
            || u16(packet, pos[0]) != PTR || u16(packet, pos[0] + 2) != IN) return "";
        pos[0] += 4;

        int count = u16(packet, 6);
        for (int i = 0; i < count; i++) {
            String owner = name(packet, length, pos);
            int start = pos[0];
            if (owner == null || start + 10 > length) return "";
            int end = start + 10 + u16(packet, start + 8);
            if (end > length) return "";
            pos[0] = start + 10;
            if (query.equalsIgnoreCase(owner) && u16(packet, start) == PTR && u16(packet, start + 2) == IN) {
                String target = name(packet, end, pos);
                if (target != null && !target.isEmpty() && pos[0] == end) return target;
            }
            pos[0] = end;
        }
        return "";
    }

    private static String name(byte[] packet, int limit, int[] pos) {
        StringBuilder out = new StringBuilder();
        int cursor = pos[0];
        boolean jumped = false;
        for (int steps = 0; steps < 128 && cursor < limit; steps++) {
            int offset = cursor;
            int size = packet[cursor++] & 255;
            if (size == 0) {
                if (!jumped) pos[0] = cursor;
                return out.toString();
            }
            if ((size & 0xc0) == 0xc0) {
                if (cursor >= limit) break;
                int target = ((size & 0x3f) << 8) | (packet[cursor++] & 255);
                if (target < 12 || target >= offset) break;
                if (!jumped) pos[0] = cursor;
                cursor = target;
                jumped = true;
                continue;
            }
            if (size > 63 || cursor + size > limit || out.length() + size + 1 > 254) break;
            if (out.length() > 0) out.append('.');
            for (int i = 0; i < size; i++) {
                char c = (char)(packet[cursor++] & 255);
                if (!(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9'
                    || c == '-' || c == '_')) return null;
                out.append(c);
            }
        }
        return null;
    }

    private static int u16(byte[] packet, int at) {
        return ((packet[at] & 255) << 8) | (packet[at + 1] & 255);
    }
}
