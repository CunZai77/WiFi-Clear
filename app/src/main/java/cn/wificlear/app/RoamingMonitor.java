package cn.wificlear.app;

import android.content.Context;
import android.net.*;
import android.net.wifi.*;
import android.os.*;
import android.system.*;
import org.json.*;
import java.io.FileDescriptor;
import java.net.*;
import java.security.SecureRandom;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import static android.system.OsConstants.*;

/** Foreground-only observation plus explicitly started, Wi-Fi-bound ICMP echoes. */
final class RoamingMonitor {
    interface Listener { void event(JSONObject value); }
    private final WifiManager wifi;
    private final ConnectivityManager connectivity;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final Listener listener;
    private final AtomicInteger sequence=new AtomicInteger();
    private volatile boolean running;
    private volatile int generation;
    private long started,nonce;
    private String id;
    private ScheduledExecutorService pool;
    RoamingMonitor(Context c,Listener l){wifi=(WifiManager)c.getApplicationContext().getSystemService(Context.WIFI_SERVICE);connectivity=(ConnectivityManager)c.getSystemService(Context.CONNECTIVITY_SERVICE);listener=l;}
    boolean isRunning(){return running;}
    private Network network(){
        Network active=connectivity.getActiveNetwork();
        if(isWifi(active))return active;
        Network found=null;
        for(Network n:connectivity.getAllNetworks())if(isWifi(n)){if(found!=null)return null;found=n;}
        return found;
    }
    private boolean isWifi(Network n){NetworkCapabilities c=n==null?null:connectivity.getNetworkCapabilities(n);return c!=null&&c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)&&!c.hasTransport(NetworkCapabilities.TRANSPORT_VPN);}
    private static String clean(String s){if(s==null||s.equals(WifiManager.UNKNOWN_SSID))return "";return s.startsWith("\"")&&s.endsWith("\"")?s.substring(1,s.length()-1):s;}
    private JSONObject sample() throws JSONException {
        JSONObject j=new JSONObject();Network n=network();WifiInfo w=null;
        try{w=wifi.getConnectionInfo();}catch(SecurityException ignored){}
        if(n!=null&&Build.VERSION.SDK_INT>=29&&(w==null||!RadioDetails.validMac(w.getBSSID()))){NetworkCapabilities c=connectivity.getNetworkCapabilities(n);if(c!=null&&c.getTransportInfo() instanceof WifiInfo)w=(WifiInfo)c.getTransportInfo();}
        boolean connected=n!=null&&wifi.isWifiEnabled()&&w!=null&&w.getSupplicantState()==SupplicantState.COMPLETED;
        j.put("connected",connected);j.put("t",SystemClock.elapsedRealtime()-started);
        if(connected){
            j.put("ssid",clean(w.getSSID()));j.put("bssid",RadioDetails.validMac(w.getBSSID())?w.getBSSID().toLowerCase(java.util.Locale.ROOT):"");
            if(w.getRssi()>=-110&&w.getRssi()<=-10)j.put("rssi",w.getRssi());
            j.put("frequency",w.getFrequency());j.put("linkSpeed",w.getLinkSpeed());
            if(Build.VERSION.SDK_INT>=33&&w.getApMldMacAddress()!=null&&RadioDetails.validMac(w.getApMldMacAddress().toString()))j.put("mld",w.getApMldMacAddress().toString());
        }
        return j;
    }
    // Called on the activity thread. Numeric-only input avoids DNS and shell interpretation.
    void start(String target,int interval) throws Exception {
        if(running)throw new IllegalStateException(L10n.s(R.string.test_running));
        byte[] raw=RoamPacket.address(target);if(raw==null)throw new IllegalArgumentException(L10n.s(R.string.roam_target));
        if(interval!=1000&&interval!=2000&&interval!=5000)throw new IllegalArgumentException(L10n.s(R.string.roam_interval));
        started=SystemClock.elapsedRealtime();JSONObject first=sample();
        if(!first.optBoolean("connected")||!RadioDetails.validMac(first.optString("bssid"))||first.optString("ssid").isEmpty())throw new IllegalStateException(L10n.s(R.string.roam_need_wifi));
        InetAddress destination=InetAddress.getByAddress(raw);
        nonce=new SecureRandom().nextLong();sequence.set(0);id=Long.toHexString(nonce);running=true;final int token=++generation;
        JSONObject begin=new JSONObject();begin.put("type","start");begin.put("id",id);begin.put("target",target);begin.put("interval",interval);begin.put("wallTime",System.currentTimeMillis());begin.put("sample",first);listener.event(begin);
        pool=Executors.newScheduledThreadPool(2);
        pool.scheduleWithFixedDelay(()->{
            if(!active(token))return;
            try{JSONObject event=sample();event.put("type","sample");event.put("id",id);emit(event,token);}catch(Exception e){main.post(()->{if(active(token))stop(L10n.s(R.string.roam_read_failed));});}
        },0,250,TimeUnit.MILLISECONDS);
        pool.scheduleAtFixedRate(()->probe(destination,token),0,interval,TimeUnit.MILLISECONDS);
        main.postDelayed(()->{if(active(token))stop(L10n.s(R.string.roam_limit));},600000);
    }
    private boolean active(int token){return running&&generation==token;}
    private void emit(JSONObject event,int token){main.post(()->{if(active(token))listener.event(event);});}
    private void probe(InetAddress target,int token){
        if(!active(token))return;
        FileDescriptor fd=null;boolean sent=false;long start=SystemClock.elapsedRealtime();JSONObject result=new JSONObject();
        String status="error",detail=L10n.s(R.string.probe_failed);double rtt=0;
        try{
            Network n=network();
            if(n==null){status="no_wifi";detail=L10n.s(R.string.roam_no_wifi);}
            else{
                fd=Os.socket(AF_INET,SOCK_DGRAM,IPPROTO_ICMP);
                n.bindSocket(fd); // Never falls back to cellular/default route.
                Os.setsockoptTimeval(fd,SOL_SOCKET,SO_RCVTIMEO,StructTimeval.fromMillis(100));
                byte[] request=RoamPacket.request(sequence.incrementAndGet(),nonce),reply=new byte[256];
                long sentNs=SystemClock.elapsedRealtimeNanos();
                Os.sendto(fd,request,0,request.length,0,target,0);sent=true;
                int localId=((InetSocketAddress)Os.getsockname(fd)).getPort();
                long deadline=SystemClock.elapsedRealtime()+800;status="timeout";detail=L10n.s(R.string.roam_no_reply);
                while(active(token)&&SystemClock.elapsedRealtime()<deadline){
                    InetSocketAddress from=new InetSocketAddress(0);
                    try{int size=Os.recvfrom(fd,reply,0,reply.length,0,from);
                        if(target.equals(from.getAddress())&&RoamPacket.matches(reply,size,request,localId)){status="ok";detail="";rtt=(SystemClock.elapsedRealtimeNanos()-sentNs)/1000000.0;break;}
                    }catch(ErrnoException e){if(e.errno!=EAGAIN&&e.errno!=EINTR)throw e;}
                }
            }
        }catch(Exception e){status="error";detail=L10n.s(R.string.icmp_error,e instanceof ErrnoException?Os.strerror(((ErrnoException)e).errno):e.getClass().getSimpleName());}
        finally{if(fd!=null)try{Os.close(fd);}catch(Exception ignored){}}
        if(!active(token))return;
        try{result.put("type","probe");result.put("id",id);result.put("t",start-started);result.put("end",SystemClock.elapsedRealtime()-started);result.put("sent",sent);result.put("status",status);result.put("detail",detail);if(status.equals("ok"))result.put("rtt",Math.round(rtt*10)/10.0);emit(result,token);}catch(JSONException ignored){}
    }
    void stop(String reason){
        if(!running)return;running=false;generation++;main.removeCallbacksAndMessages(null);
        if(pool!=null){pool.shutdownNow();pool=null;}
        try{JSONObject event=new JSONObject();event.put("type","stop");event.put("id",id);event.put("t",SystemClock.elapsedRealtime()-started);event.put("reason",reason);listener.event(event);}catch(JSONException ignored){}
    }
}
