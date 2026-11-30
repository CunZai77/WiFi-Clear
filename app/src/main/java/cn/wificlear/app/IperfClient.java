package cn.wificlear.app;
/** Official ESnet libiperf client, all sockets marked through Android Network handle. */
final class IperfClient {
 static {System.loadLibrary("wfiperf");}
 static native String run(long network,String host,int port,int seconds,int streams,boolean reverse);
 static native void cancel();
}
