package cn.wificlear.app;
final class TraceProbe {
    static {System.loadLibrary("wftrace");}
    static native int open(int ttl);
    static native String hop(int fd,byte[] address,int port,int timeout);
}
