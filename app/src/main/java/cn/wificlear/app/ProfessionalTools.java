package cn.wificlear.app;
import android.content.Context;
import android.net.*;
import android.os.*;
import android.system.*;
import org.json.*;
import java.io.*;
import java.net.*;
import java.security.SecureRandom;
import java.util.*;
import java.util.concurrent.*;
import static android.system.OsConstants.*;

/** Foreground probes. One explicitly selected task; no shell or cellular fallback; public-IP HTTPS is explicit. */
final class ProfessionalTools {
    interface Listener {void event(JSONObject value);}
    private final ConnectivityManager cm;private final Listener listener;
    private final android.net.wifi.WifiManager wifiManager;
    private final Handler main=new Handler(Looper.getMainLooper());
    private final Set<Socket> sockets=Collections.synchronizedSet(new HashSet<>());
    private volatile int generation;private volatile boolean running;
    private ExecutorService pool;private String id;private String currentKind;private volatile TerminalClient terminal;private volatile java.net.HttpURLConnection request;
    ProfessionalTools(Context c,Listener l){cm=(ConnectivityManager)c.getSystemService(Context.CONNECTIVITY_SERVICE);wifiManager=(android.net.wifi.WifiManager)c.getApplicationContext().getSystemService(Context.WIFI_SERVICE);listener=l;}
    boolean isRunning(){return running;}
    private boolean isWifi(Network n){NetworkCapabilities c=n==null?null:cm.getNetworkCapabilities(n);return c!=null&&c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)&&!c.hasTransport(NetworkCapabilities.TRANSPORT_VPN);}
    private Network network(){Network n=cm.getActiveNetwork();if(isWifi(n))return n;Network found=null;for(Network candidate:cm.getAllNetworks())if(isWifi(candidate)){if(found!=null)return null;found=candidate;}return found;}
    private boolean active(int token){return running&&token==generation;}
    private void emit(JSONObject e,int token){main.post(()->{if(active(token))listener.event(e);});}
    void start(String json)throws Exception{
        if(running)throw new IllegalStateException(L10n.s(R.string.stop_tool_first));
        JSONObject cfg=new JSONObject(json);String kind=cfg.getString("kind"),target=cfg.getString("target");
        if(!Arrays.asList("ping","ports","trace","publicip","ssh","telnet","discovery","cameras","speedtest","sitecheck").contains(kind))throw new IllegalArgumentException(L10n.s(R.string.test_type));
        if(!Arrays.asList("publicip","speedtest").contains(kind)&&RoamPacket.address(target)==null)throw new IllegalArgumentException(L10n.s(R.string.single_ipv4));
        List<String> hosts=Arrays.asList("publicip","speedtest").contains(kind)?Collections.singletonList(""):ProbeConfig.hosts(target);if(hosts.size()!=1)throw new IllegalArgumentException(L10n.s(R.string.tool_single_ipv4));
        int[] ports=kind.equals("ports")?ProbeConfig.ports(cfg.optString("ports")):new int[0];
        int timeout=cfg.optInt("timeout",800),count=cfg.optInt("count",5);if(timeout<200||timeout>3000||!Arrays.asList(5,10,20).contains(count))throw new IllegalArgumentException(L10n.s(R.string.check_timeout_count));
        final Network net=network();if(net==null)throw new IllegalStateException(L10n.s(R.string.need_single_wifi));
        final String[] discover=Arrays.asList("discovery","cameras").contains(kind)?discoveryHosts(net,target):new String[0];
        currentKind=kind;id=Long.toHexString(new SecureRandom().nextLong());running=true;final int token=++generation;pool=Executors.newSingleThreadExecutor();
        JSONObject start=new JSONObject();start.put("type","start");start.put("id",id);start.put("kind",kind);start.put("target",target);start.put("total",discover.length>0?discover.length:kind.equals("ping")?count:kind.equals("ports")?ports.length:kind.equals("trace")?30:1);listener.event(start);
        main.postDelayed(()->{if(active(token))stop(kind.equals("publicip")?L10n.s(R.string.publicip_timeout):kind.equals("sitecheck")?L10n.s(R.string.sitecheck_timeout):L10n.s(R.string.limit_5min));},kind.equals("publicip")?15000:kind.equals("sitecheck")?90000:300000);
        pool.submit(()->{
            try{
                if(kind.equals("ping")){long nonce=new SecureRandom().nextLong();for(int i=1;i<=count&&active(token);i++){JSONObject row=ping(net,hosts.get(0),i,nonce,timeout,token);row.put("index",i);sendRow(row,token);if(i<count&&active(token))Thread.sleep(1000);}}
                else if(kind.equals("ports")){for(int port:ports){if(!active(token))break;JSONObject row=tcp(net,hosts.get(0),port,timeout,token);sendRow(row,token);}}
                else if(kind.equals("trace")){for(int ttl=1;ttl<=30&&active(token);ttl++){JSONObject row=trace(net,target,ttl,timeout);sendRow(row,token);if(row.optBoolean("reached")||row.optString("status").equals("error"))break;}}
                else if(kind.equals("publicip")){sendRow(publicIp(net,cfg.optString("ipProvider","ipip")),token);}
                else if(kind.equals("speedtest")){sendRow(speed(net,cfg,token),token);}
                else if(kind.equals("sitecheck")){siteCheck(net,cfg,count,timeout,token);}
                else if(discover.length>0){discover(net,target,discover,kind.equals("cameras"),token);}
                else{TerminalClient client=new TerminalClient();synchronized(this){if(!active(token)){client.close();return;}terminal=client;}try{client.run(kind,net,cfg,text->{try{JSONObject row=new JSONObject();row.put("text",text);row.put("status","terminal");sendRow(row,token);}catch(Exception ignored){}});}finally{client.close();synchronized(this){if(terminal==client)terminal=null;}}}
                main.post(()->{if(active(token))finish(L10n.s(R.string.test_done));});
            }catch(TerminalClient.HostKeyRequired key){try{sendRow(new JSONObject().put("status","hostkey").put("fingerprint",key.fingerprint).put("target",target).put("port",cfg.optInt("port",22)),token);}catch(Exception ignored){}main.post(()->{if(active(token))stop(L10n.s(R.string.hostkey_read));});}catch(InterruptedException ignored){}catch(Exception e){String detail=e.getMessage();main.post(()->{if(active(token))stop(L10n.s(R.string.test_error,detail==null?e.getClass().getSimpleName():detail.substring(0,Math.min(180,detail.length()))));});}
        });
    }
    private void sendRow(JSONObject row,int token)throws JSONException{row.put("type","row");row.put("id",id);emit(row,token);}
    private void stage(String stage,int token)throws JSONException{JSONObject e=new JSONObject();e.put("type","stage");e.put("id",id);e.put("stage",stage);emit(e,token);}
    private void siteCheck(Network net,JSONObject cfg,int count,int timeout,int token)throws Exception{
        stage("ping",token);long nonce=new SecureRandom().nextLong();
        for(int i=1;i<=count&&active(token);i++){JSONObject r=ping(net,cfg.getString("target"),i,nonce,timeout,token);r.put("index",i);r.put("stage","ping");sendRow(r,token);if(i<count&&active(token))Thread.sleep(1000);}
        if(!active(token))return;String host=cfg.optString("lanServer").trim();
        if(host.isEmpty()){for(String name:new String[]{"web","speed"})sendRow(new JSONObject().put("stage",name).put("status","skip").put("detail",L10n.s(R.string.iperf_config)),token);return;}
        // An empty TCP probe to iPerf's control port can interrupt its protocol state.
        // Use the real authenticated-by-protocol session to establish service reachability.
        stage("web",token);JSONObject result;
        try{LanTarget.require(host);stage("speed",token);result=speed(net,cfg,token);sendRow(new JSONObject().put("stage","web").put("status","ok").put("detail",L10n.s(R.string.iperf_session,host+":"+cfg.optInt("lanPort",5201))),token);}
        catch(InterruptedException err){throw err;}catch(Exception err){String message=String.valueOf(err.getMessage());sendRow(new JSONObject().put("stage","web").put("status","error").put("detail",message),token);result=new JSONObject().put("status","error").put("detail",message);}
        sendRow(result.put("stage","speed"),token);
    }
    private JSONObject webCheck(Network net,String url,int token)throws Exception{
        URI uri=new URI(url);if(!"https".equalsIgnoreCase(uri.getScheme())||uri.getHost()==null||uri.getRawUserInfo()!=null||uri.getFragment()!=null)throw new IllegalArgumentException(L10n.s(R.string.https_url));
        long start=SystemClock.elapsedRealtime();java.net.HttpURLConnection http=(java.net.HttpURLConnection)net.openConnection(uri.toURL());request=http;
        http.setConnectTimeout(5000);http.setReadTimeout(5000);http.setInstanceFollowRedirects(false);http.setRequestProperty("Cache-Control","no-cache");
        try{int code=http.getResponseCode();if(!active(token))throw new InterruptedException();JSONObject r=new JSONObject();r.put("status",code>=200&&code<300?"ok":"error");r.put("code",code);r.put("ms",SystemClock.elapsedRealtime()-start);r.put("server",uri.getHost());r.put("detail","HTTP "+code+" · "+r.getLong("ms")+" ms · "+uri.getHost()+(code>=300&&code<400?L10n.s(R.string.redirect_not_followed):""));return r;}
        finally{http.disconnect();if(request==http)request=null;}
    }
    void sendTerminal(String line){if(running&&terminal!=null)terminal.send(line);}
    private String[] discoveryHosts(Network net,String self)throws Exception{LinkProperties links=cm.getLinkProperties(net);if(links!=null)for(LinkAddress address:links.getLinkAddresses())if(address.getAddress() instanceof Inet4Address&&address.getAddress().getHostAddress().equals(self))return SurveyMath.hosts(self,address.getPrefixLength());throw new IllegalArgumentException(L10n.s(R.string.wifi_subnet_not_ready));}

    private static boolean localIpv4(InetAddress address) {
        return address instanceof Inet4Address && (address.isSiteLocalAddress() || address.isLinkLocalAddress());
    }

    private static boolean onLink(LinkAddress link, InetAddress peer) {
        if (!localIpv4(peer) || link.getPrefixLength() == 0) return false;
        int mask = -1 << (32 - link.getPrefixLength());
        int local = java.nio.ByteBuffer.wrap(link.getAddress().getAddress()).getInt();
        int remote = java.nio.ByteBuffer.wrap(peer.getAddress()).getInt();
        return ((local ^ remote) & mask) == 0;
    }

    private InetAddress discoveryNameServer(Network net, String self) {
        LinkProperties links = cm.getLinkProperties(net);
        if (links == null) return null;
        for (LinkAddress link : links.getLinkAddresses()) {
            if (!localIpv4(link.getAddress()) || !link.getAddress().getHostAddress().equals(self)) continue;
            for (InetAddress server : links.getDnsServers()) {
                if (onLink(link, server) && !server.equals(link.getAddress())) return server;
            }
            for (RouteInfo route : links.getRoutes()) {
                InetAddress gateway = route.getGateway();
                if (route.isDefaultRoute() && onLink(link, gateway)) return gateway;
            }
        }
        return null;
    }

    private String localDeviceName(Network net, InetAddress server, String ip, int token) {
        byte[] host = RoamPacket.address(ip);
        if (server == null || host == null || !active(token)) return "";
        try (DatagramSocket socket = new DatagramSocket()) {
            if (!localIpv4(InetAddress.getByAddress(host))) return "";
            net.bindSocket(socket);
            socket.connect(server, 53);
            socket.setSoTimeout(250);
            String name = DeviceNameDns.reverseName(host);
            int id = ThreadLocalRandom.current().nextInt(65536);
            byte[] request = DeviceNameDns.request(name, id);
            if (!active(token)) return "";
            socket.send(new DatagramPacket(request, request.length));
            byte[] buffer = new byte[4096];
            DatagramPacket reply = new DatagramPacket(buffer, buffer.length);
            socket.receive(reply);
            return DeviceNameDns.response(buffer, reply.getLength(), name, id);
        } catch (IOException | SecurityException ignored) {
            return "";
        }
    }

    private void discover(Network net,String self,String[] hosts,boolean camera,int token)throws Exception{
        sendRow(new JSONObject().put("ip",self).put("self",true).put("alive",true).put("phase","detected").put("open",new JSONArray()),token);
        InetAddress nameServer = camera ? discoveryNameServer(net, self) : null;
        Set<String> subnetHosts = new HashSet<>(Arrays.asList(hosts));
        ExecutorService workers=Executors.newFixedThreadPool(32);CompletionService<JSONObject> completed=new ExecutorCompletionService<>(workers);int submitted=0,received=0;
        Thread serviceThread = new Thread(() -> {
            for (JSONObject service : ssdp(net, subnetHosts, token).values()) {
                try { sendRow(service, token); } catch (JSONException ignored) {}
            }
        }, "discovery-services");
        serviceThread.setDaemon(true);
        serviceThread.start();
        try{while(received<hosts.length&&active(token)){while(submitted<hosts.length&&submitted-received<32&&active(token)){final String ip=hosts[submitted++];completed.submit(()->{
          JSONObject r=ping(net,ip,1,new SecureRandom().nextLong(),200,token);boolean alive=ip.equals(self)||r.optString("status").equals("ok");r.put("icmp",r.optString("status").equals("ok")).put("alive",alive).put("self",ip.equals(self));
          if(alive)sendRow(new JSONObject(r.toString()).put("phase","detected"),token);
          JSONArray open=new JSONArray(),refused=new JSONArray();for(int port:camera?new int[]{554,8554,8000}:new int[]{80,443,22,23,554,8000,8080}){
           if(!active(token))break;JSONObject probe=tcp(net,ip,port,200,token);String status=probe.optString("status");if(status.equals("open"))open.put(port);else if(status.equals("closed"))refused.put(port);
           if(status.equals("open")||status.equals("closed")){alive=true;r.put("open",open).put("refused",refused).put("alive",true);sendRow(new JSONObject(r.toString()).put("phase","services"),token);}
          }
          if (alive && !ip.equals(self)) {
              String name = localDeviceName(net, nameServer, ip, token);
              if (!name.isEmpty()) r.put("deviceName", name);
          }
          return r.put("open",open).put("refused",refused).put("alive",alive).put("cameraCandidate",camera&&open.length()>0).put("phase","complete");
        });}Future<JSONObject> done=completed.poll(100,TimeUnit.MILLISECONDS);if(done!=null){received++;sendRow(done.get(),token);sendRow(new JSONObject().put("stage","progress").put("checked",received).put("total",hosts.length),token);}}
        serviceThread.join(2500);
        }finally{workers.shutdownNow();serviceThread.interrupt();}
    }
    private Map<String,JSONObject> ssdp(Network net,Set<String> subnetHosts,int token){
        Map<String,JSONObject> found=new HashMap<>();android.net.wifi.WifiManager.MulticastLock lock=null;
        try(DatagramSocket socket=new DatagramSocket()){
            if(wifiManager!=null){lock=wifiManager.createMulticastLock("wificlear-foreground-discovery");lock.setReferenceCounted(false);lock.acquire();}
            net.bindSocket(socket);socket.setSoTimeout(200);
            byte[] query="M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 1\r\nST: ssdp:all\r\n\r\n".getBytes("US-ASCII");
            if(!active(token))return found;socket.send(new DatagramPacket(query,query.length,InetAddress.getByAddress(new byte[]{(byte)239,(byte)255,(byte)255,(byte)250}),1900));
            long deadline=SystemClock.elapsedRealtime()+2000;byte[] bytes=new byte[4096];
            while(active(token)&&SystemClock.elapsedRealtime()<deadline&&found.size()<254){DatagramPacket p=new DatagramPacket(bytes,bytes.length);try{socket.receive(p);}catch(SocketTimeoutException err){continue;}
                String ip = p.getAddress().getHostAddress();
                String message = new String(p.getData(),p.getOffset(),p.getLength(),"ISO-8859-1");
                if (!subnetHosts.contains(ip) || !message.regionMatches(true, 0, "HTTP/1.1 200", 0, 12)) continue;
                JSONObject device = found.get(ip);
                if (device == null) {
                    device = new JSONObject().put("ip", ip).put("alive", true).put("ssdp", true)
                        .put("service", L10n.s(R.string.ssdp_service)).put("serviceTypes", new JSONArray()).put("phase", "service");
                    found.put(ip, device);
                }
                for (String line : message.split("\r?\n")) {
                    int colon = line.indexOf(':');
                    if (colon < 0) continue;
                    String header = line.substring(0, colon).toLowerCase(Locale.ROOT);
                    if (!header.equals("server") && !header.equals("st") && !header.equals("usn")) continue;
                    String value = line.substring(colon + 1).trim().replaceAll("[\\p{Cntrl}]", "");
                    if (value.isEmpty()) continue;
                    value = value.substring(0, Math.min(160, value.length()));
                    if (header.equals("server")) {
                        device.put("service", "SSDP · " + value);
                    } else {
                        JSONArray types = device.getJSONArray("serviceTypes");
                        boolean duplicate = false;
                        for (int i = 0; i < types.length(); i++) duplicate |= value.equals(types.optString(i));
                        if (!duplicate && types.length() < 24) types.put(value);
                    }
                }
            }
        }catch(Exception ignored){}finally{if(lock!=null&&lock.isHeld())lock.release();}return found;
    }
    private JSONObject speed(Network net,JSONObject cfg,int token)throws Exception{
        String host=cfg.optString("lanServer",cfg.optString("target"));LanTarget.require(host);int port=cfg.optInt("lanPort",cfg.optInt("port",5201)),seconds=cfg.optInt("seconds",10);
        if(port<1||port>65535||seconds<10||seconds>30)throw new IllegalArgumentException(L10n.s(R.string.port_seconds_range));
        JSONObject raw=new JSONObject(IperfClient.run(net.getNetworkHandle(),host,port,seconds,1,true));
        if(raw.optString("error").startsWith("the server is busy")&&active(token)){Thread.sleep(1000);if(!active(token))throw new InterruptedException();raw=new JSONObject(IperfClient.run(net.getNetworkHandle(),host,port,seconds,1,true));}
        if(!active(token))throw new InterruptedException();if(raw.has("error"))throw new IOException(raw.optString("error"));JSONObject sum=raw.getJSONObject("end").getJSONObject("sum_received");
        return new JSONObject().put("status","ok").put("mbps",sum.getDouble("bits_per_second")/1000000).put("bytes",sum.getLong("bytes")).put("ms",sum.getDouble("seconds")*1000).put("server",host+":"+port).put("protocol",L10n.s(R.string.iperf_protocol));
    }
    private JSONObject publicIp(Network n,String provider)throws Exception{
        if(!Arrays.asList("ipip","ipify").contains(provider))throw new IllegalArgumentException(L10n.s(R.string.publicip_provider));
        String source=provider.equals("ipip")?"myip.ipip.net":"api64.ipify.org";
        java.net.HttpURLConnection http=(java.net.HttpURLConnection)n.openConnection(new URL(provider.equals("ipip")?"https://myip.ipip.net":"https://api64.ipify.org?format=json"));request=http;http.setConnectTimeout(5000);http.setReadTimeout(5000);http.setInstanceFollowRedirects(false);
        try{if(http.getResponseCode()!=200)throw new IOException(L10n.s(R.string.publicip_status,http.getResponseCode()));ByteArrayOutputStream out=new ByteArrayOutputStream();try(InputStream in=http.getInputStream()){byte[] b=new byte[512];int size;while((size=in.read(b))!=-1){out.write(b,0,size);if(out.size()>4096)throw new IOException(L10n.s(R.string.publicip_too_large));}}String body=new String(out.toByteArray(),"UTF-8"),ip; if(provider.equals("ipip")){java.util.regex.Matcher match=java.util.regex.Pattern.compile("(?:[0-9]{1,3}\\.){3}[0-9]{1,3}").matcher(body);if(!match.find())throw new IOException(L10n.s(R.string.publicip_format));ip=match.group();for(String part:ip.split("\\."))if(Integer.parseInt(part)>255)throw new IOException(L10n.s(R.string.ip_format));}else ip=new JSONObject(body).getString("ip");if(!ip.matches("[0-9a-fA-F:.]{3,45}"))throw new IOException(L10n.s(R.string.ip_format));JSONObject row=new JSONObject();row.put("status","ok");row.put("publicIp",ip);row.put("source",L10n.s(R.string.wifi_exit,source));return row;}finally{http.disconnect();if(request==http)request=null;}
    }
    private JSONObject trace(Network n,String ip,int ttl,int timeout)throws Exception{
        JSONObject row=new JSONObject();row.put("ttl",ttl);int fd=TraceProbe.open(ttl);if(fd<0){row.put("status","error");row.put("detail",L10n.s(R.string.udp_socket_error,-fd));return row;}
        try(ParcelFileDescriptor parcel=ParcelFileDescriptor.adoptFd(fd)){n.bindSocket(parcel.getFileDescriptor());String value=TraceProbe.hop(fd,RoamPacket.address(ip),33434+ttl,timeout);String[] p=value.split("\\|");
            if(p.length==4){row.put("ip",p[0]);int type=Integer.parseInt(p[1]),code=Integer.parseInt(p[2]);row.put("ms",Double.parseDouble(p[3]));row.put("status",type==11&&code==0?"hop":type==3&&code==3&&p[0].equals(ip)?"reached":"unreachable");row.put("reached",type==3&&code==3&&p[0].equals(ip));row.put("icmp",type+"/"+code);}else{row.put("status",p[0]);if(p.length>1)row.put("detail",p[1]);}
        }return row;
    }
    private JSONObject tcp(Network n,String ip,int port,int timeout,int token)throws JSONException{
        JSONObject r=new JSONObject();r.put("ip",ip);r.put("port",port);long began=SystemClock.elapsedRealtimeNanos();Socket s=new Socket();sockets.add(s);
        try{if(!active(token))return r;n.bindSocket(s);s.connect(new InetSocketAddress(InetAddress.getByAddress(RoamPacket.address(ip)),port),timeout);r.put("status","open");r.put("ms",Math.round((SystemClock.elapsedRealtimeNanos()-began)/100000.0)/10.0);}
        catch(SocketTimeoutException e){r.put("status","timeout");}
        catch(ConnectException e){boolean refused=false;Throwable c=e;while(c!=null){if(c instanceof ErrnoException&&((ErrnoException)c).errno==ECONNREFUSED)refused=true;c=c.getCause();}r.put("status",refused?"closed":"error");r.put("detail",refused?L10n.s(R.string.tcp_refused):L10n.s(R.string.connect_error_not_closed));}
        catch(Exception e){r.put("status","error");r.put("detail",e.getClass().getSimpleName());}
        finally{sockets.remove(s);try{s.close();}catch(Exception ignored){}}
        return r;
    }
    private JSONObject ping(Network n,String ip,int seq,long nonce,int timeout,int token)throws JSONException{
        JSONObject r=new JSONObject();r.put("ip",ip);FileDescriptor fd=null;boolean sent=false;
        try{InetAddress target=InetAddress.getByAddress(RoamPacket.address(ip));fd=Os.socket(AF_INET,SOCK_DGRAM,IPPROTO_ICMP);n.bindSocket(fd);Os.setsockoptTimeval(fd,SOL_SOCKET,SO_RCVTIMEO,StructTimeval.fromMillis(100));
            byte[] request=RoamPacket.request(seq,nonce),reply=new byte[256];long ns=SystemClock.elapsedRealtimeNanos();Os.sendto(fd,request,0,request.length,0,target,0);sent=true;
            int localId=((InetSocketAddress)Os.getsockname(fd)).getPort();long deadline=SystemClock.elapsedRealtime()+timeout;r.put("status","timeout");
            while(active(token)&&SystemClock.elapsedRealtime()<deadline){InetSocketAddress from=new InetSocketAddress(0);try{int length=Os.recvfrom(fd,reply,0,reply.length,0,from);if(target.equals(from.getAddress())&&RoamPacket.matches(reply,length,request,localId)){r.put("status","ok");r.put("ms",Math.round((SystemClock.elapsedRealtimeNanos()-ns)/100000.0)/10.0);break;}}catch(ErrnoException e){if(e.errno!=EAGAIN&&e.errno!=EINTR)throw e;}}
        }catch(Exception e){r.put("status","error");r.put("detail",e instanceof ErrnoException?Os.strerror(((ErrnoException)e).errno):e.getClass().getSimpleName());}
        finally{if(fd!=null)try{Os.close(fd);}catch(Exception ignored){}}
        r.put("sent",sent);return r;
    }
    private void finish(String reason){end(reason);}
    void stop(String reason){end(reason);}
    private void end(String reason){if(!running)return;running=false;if("sitecheck".equals(currentKind)||"speedtest".equals(currentKind))try{IperfClient.cancel();}catch(Throwable ignored){}generation++;main.removeCallbacksAndMessages(null);TerminalClient oldTerminal;synchronized(this){oldTerminal=terminal;terminal=null;}if(oldTerminal!=null)oldTerminal.close();java.net.HttpURLConnection closing=request;request=null;if(closing!=null){Thread closer=new Thread(()->{try{closing.disconnect();}catch(Exception ignored){}},"ip-query-close");closer.setDaemon(true);closer.start();}if(pool!=null){pool.shutdownNow();pool=null;}synchronized(sockets){for(Socket s:sockets)try{s.close();}catch(Exception ignored){}sockets.clear();}try{JSONObject e=new JSONObject();e.put("type","done");e.put("id",id);e.put("reason",reason);listener.event(e);}catch(JSONException ignored){}}
}
