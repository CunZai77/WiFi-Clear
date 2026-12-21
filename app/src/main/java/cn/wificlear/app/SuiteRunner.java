package cn.wificlear.app;
import android.content.*;import android.net.*;import android.os.*;import android.system.*;import org.json.*;import java.net.*;import java.io.*;import java.util.*;import java.util.concurrent.*;import static android.system.OsConstants.*;
/** Wi-Fi diagnostics use the physical link. Public IP lookup follows the system route, including VPNs. */
final class SuiteRunner {
 interface Listener{void event(JSONObject e);}final ConnectivityManager cm;final Listener listener;final Handler main=new Handler(Looper.getMainLooper());
 volatile boolean running;volatile int generation;String id;ExecutorService worker;final Set<Socket> sockets=Collections.synchronizedSet(new HashSet<>());final Set<HttpURLConnection> requests=Collections.synchronizedSet(new HashSet<>());
 SuiteRunner(Context c,Listener l){cm=(ConnectivityManager)c.getSystemService(Context.CONNECTIVITY_SERVICE);listener=l;}
 boolean active(int token){return running&&token==generation;}boolean isRunning(){return running;}
 Network wifi()throws Exception{Network found=null;for(Network n:cm.getAllNetworks()){NetworkCapabilities c=cm.getNetworkCapabilities(n);if(c!=null&&c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)&&!c.hasTransport(NetworkCapabilities.TRANSPORT_VPN)){if(found!=null)throw new Exception(L10n.s(R.string.multiple_wifi));found=n;}}if(found==null)throw new Exception(L10n.s(R.string.connect_wifi_first));return found;}
 void emit(JSONObject r,int token){main.post(()->{if(active(token))listener.event(r);});}
 void row(JSONObject r,int token)throws Exception{r.put("type","row");r.put("id",id);emit(r,token);}
 Inet4Address address(Network n,String host)throws Exception{if(host.length()>253||!host.matches("[A-Za-z0-9.-]+"))throw new Exception(L10n.s(R.string.target_host_format));for(InetAddress a:n.getAllByName(host))if(a instanceof Inet4Address)return (Inet4Address)a;throw new Exception(L10n.s(R.string.target_no_ipv4));}
 void start(String input)throws Exception{if(running)throw new Exception(L10n.s(R.string.stop_current_test));JSONObject cfg=new JSONObject(input);String kind=cfg.getString("kind");if(!Arrays.asList("ping","ports","speed","ipquery","health").contains(kind))throw new Exception(L10n.s(R.string.tool_type));Network net=kind.equals("ipquery")?null:wifi();id="suite-"+SystemClock.elapsedRealtime();running=true;int token=++generation;worker=Executors.newSingleThreadExecutor();listener.event(new JSONObject().put("type","start").put("id",id).put("kind",kind).put("target",cfg.optString("target")));
 boolean continuousPing=kind.equals("ping")&&cfg.optInt("count",5)==0;
 if(!continuousPing)main.postDelayed(()->{if(active(token))stop(L10n.s(R.string.time_limit));},kind.equals("ports")?5400000:180000);
 worker.submit(()->{try{
  if(kind.equals("ping")){Inet4Address peer=address(net,cfg.getString("target"));int count=cfg.optInt("count",5),size=cfg.optInt("size",32),interval=cfg.optInt("interval",1000),timeout=cfg.optInt("timeout",1000);if(count<0||count>10000||size<16||size>1464||interval<1000||interval>5000||timeout<100||timeout>5000)throw new Exception(L10n.s(R.string.ping_params));long nonce=new java.security.SecureRandom().nextLong();for(int i=1;active(token)&&(count==0||i<=count);i++){long begin=SystemClock.elapsedRealtime();row(ping(net,peer,i,nonce,size,timeout,token),token);if((count==0||i<count)&&active(token))Thread.sleep(Math.max(0,interval-(SystemClock.elapsedRealtime()-begin)));}}
  if(kind.equals("ports"))ports(net,address(net,cfg.getString("target")),cfg,token);
  if(kind.equals("speed"))speed(net,cfg,token);
  if(kind.equals("ipquery"))row(publicIp(cfg,token),token);
  if(kind.equals("health"))health(net,cfg,token);
  main.post(()->{if(active(token))finish(true,kind.equals("health")?L10n.s(R.string.health_done):L10n.s(R.string.test_done));});
 }catch(Exception e){main.post(()->{if(active(token))fail(L10n.s(R.string.test_error,String.valueOf(e.getMessage())));});}});
 }
 void health(Network net,JSONObject cfg,int token)throws Exception{
  Inet4Address peer=address(net,cfg.getString("target"));for(int i=1;i<=5&&active(token);i++)row(ping(net,peer,i,17,32,800,token).put("stage","gateway"),token);
  if(!active(token))return;String host=cfg.optString("dns","www.baidu.com");long at=SystemClock.elapsedRealtime();JSONArray addresses=new JSONArray();
  try{for(InetAddress a:net.getAllByName(host))addresses.put(a.getHostAddress());row(new JSONObject().put("stage","dns").put("status",addresses.length()>0?"ok":"error").put("addresses",addresses).put("ms",SystemClock.elapsedRealtime()-at),token);}catch(Exception e){row(new JSONObject().put("stage","dns").put("status","error").put("detail",String.valueOf(e.getMessage())),token);}
  if(!active(token))return;HttpURLConnection request=null;try{request=open(net,cfg.optString("url","https://www.baidu.com"));at=SystemClock.elapsedRealtime();request.setRequestMethod("HEAD");int code=request.getResponseCode();row(new JSONObject().put("stage","web").put("status",code>=200&&code<400?"ok":"error").put("code",code).put("ms",SystemClock.elapsedRealtime()-at).put("detail",L10n.s(R.string.web_check_note)),token);}catch(Exception e){row(new JSONObject().put("stage","web").put("status","error").put("detail",String.valueOf(e.getMessage())),token);}finally{if(request!=null){requests.remove(request);request.disconnect();}}
  if(active(token)&&!cfg.optString("lanServer").isEmpty())speed(net,new JSONObject().put("mode","iperf").put("target",cfg.getString("lanServer")).put("port",cfg.optInt("lanPort",5201)).put("seconds",10).put("streams",1).put("direction","both"),token);
 }
 JSONObject ping(Network n,Inet4Address peer,int seq,long nonce,int size,int timeout,int token)throws Exception{JSONObject r=new JSONObject().put("index",seq).put("ip",peer.getHostAddress()).put("bytes",size);FileDescriptor fd=null;boolean sent=false;try{fd=Os.socket(AF_INET,SOCK_DGRAM,IPPROTO_ICMP);try{
    n.bindSocket(fd);
   }catch(IOException error){
    return r.put("sent",false).put("status","error").put("detail",L10n.s(R.string.bind_refused));
   }
   Os.setsockoptTimeval(fd,SOL_SOCKET,SO_RCVTIMEO,StructTimeval.fromMillis(100));byte[] req=SuitePacket.request(seq,nonce,size),reply=new byte[size+128];long begin=SystemClock.elapsedRealtimeNanos();Os.sendto(fd,req,0,req.length,0,peer,0);sent=true;int local=((InetSocketAddress)Os.getsockname(fd)).getPort();long end=SystemClock.elapsedRealtime()+timeout;r.put("status","timeout");while(active(token)&&SystemClock.elapsedRealtime()<end){InetSocketAddress from=new InetSocketAddress(0);try{int len=Os.recvfrom(fd,reply,0,reply.length,0,from);if(from.getAddress().equals(peer)&&RoamPacket.matches(reply,len,req,local)){r.put("status","ok");r.put("ms",(SystemClock.elapsedRealtimeNanos()-begin)/1e6);break;}}catch(ErrnoException e){if(e.errno!=EAGAIN&&e.errno!=EINTR)throw e;}}}catch(Exception e){r.put("status","error");r.put("detail",e.toString());}finally{if(fd!=null)try{Os.close(fd);}catch(Exception ignored){}}return r.put("sent",sent);}
 void ports(Network n,Inet4Address peer,JSONObject cfg,int token)throws Exception{int[] ports=SuitePacket.ports(cfg.getString("ports"));int timeout=cfg.optInt("timeout",400);if(timeout<100||timeout>5000)throw new Exception(L10n.s(R.string.timeout_range));ExecutorService pool=Executors.newFixedThreadPool(32);CompletionService<JSONObject> done=new ExecutorCompletionService<>(pool);int issued=0,completed=0,opened=0;try{while(active(token)&&completed<ports.length){while(active(token)&&issued<ports.length&&issued-completed<32){int p=ports[issued++];done.submit(()->{Socket s=new Socket();sockets.add(s);JSONObject r=new JSONObject().put("port",p).put("ip",peer.getHostAddress());try{if(!active(token))throw new InterruptedException();n.bindSocket(s);long at=SystemClock.elapsedRealtime();s.connect(new InetSocketAddress(peer,p),timeout);r.put("status","open").put("ms",SystemClock.elapsedRealtime()-at);}catch(SocketTimeoutException e){r.put("status","timeout");}catch(ConnectException e){r.put("status","closed");}catch(Exception e){r.put("status","error");}finally{sockets.remove(s);try{s.close();}catch(Exception ignored){}}return r;});}Future<JSONObject> f=done.poll(200,TimeUnit.MILLISECONDS);if(f!=null){completed++;JSONObject r=f.get();if(r.optString("status").equals("open")){opened++;row(r,token);}if(completed%25==0||completed==ports.length)row(new JSONObject().put("stage","progress").put("scanned",completed).put("total",ports.length).put("opened",opened),token);}}}finally{pool.shutdownNow();}}
 void speed(Network net,JSONObject cfg,int token)throws Exception{int seconds=cfg.optInt("seconds",10),streams=cfg.optInt("streams",1);if(seconds<10||seconds>30||streams<1||streams>30)throw new Exception(L10n.s(R.string.iperf_ranges));String mode=cfg.optString("mode","iperf"),direction=cfg.optString("direction","both");if(!mode.equals("iperf"))throw new Exception(L10n.s(R.string.lan_iperf_only));LanTarget.require(cfg.optString("target"));if(!Arrays.asList("up","down","both").contains(direction))throw new Exception(L10n.s(R.string.direction));for(String stage:new String[]{"up","down"}){if(!active(token))return;if(!direction.equals("both")&&!direction.equals(stage))continue;row(new JSONObject().put("stage",stage).put("status","running"),token);
  if(mode.equals("iperf")){Inet4Address peer=address(net,cfg.getString("target"));int port=cfg.optInt("port",5201);if(port<1||port>65535)throw new Exception(L10n.s(R.string.port_invalid));String json=IperfClient.run(net.getNetworkHandle(),peer.getHostAddress(),port,seconds,streams,stage.equals("down"));JSONObject raw=new JSONObject(json);if(active(token)&&raw.optString("error").startsWith("the server is busy")){row(new JSONObject().put("stage",stage).put("status","running").put("detail",L10n.s(R.string.server_busy)),token);Thread.sleep(1000);if(!active(token))return;raw=new JSONObject(IperfClient.run(net.getNetworkHandle(),peer.getHostAddress(),port,seconds,streams,stage.equals("down")));}row(new JSONObject().put("stage",stage).put("status",raw.has("error")?"error":"ok").put("raw",raw).put("protocol","iPerf3 TCP").put("target",peer.getHostAddress()),token);if(raw.has("error"))return;if(stage.equals("up")&&direction.equals("both")&&active(token))Thread.sleep(750);}
  else throw new Exception(L10n.s(R.string.lan_iperf_only));}}
 HttpURLConnection open(Network n,String url)throws Exception{URI u=new URI(url);if(!"https".equalsIgnoreCase(u.getScheme())||u.getHost()==null||u.getRawUserInfo()!=null||u.getFragment()!=null)throw new Exception(L10n.s(R.string.https_no_account));HttpURLConnection h=(HttpURLConnection)n.openConnection(u.toURL());h.setConnectTimeout(4000);h.setReadTimeout(2000);h.setInstanceFollowRedirects(false);h.setRequestProperty("Cache-Control","no-cache");requests.add(h);return h;}
 // Only these two fixed HTTPS endpoints use the default route. Never bind them to physical Wi-Fi.
 JSONObject fetchIP(String url,int token)throws Exception{
  if(!active(token))throw new InterruptedIOException();
  HttpURLConnection h=(HttpURLConnection)new URL(url).openConnection();
  h.setConnectTimeout(4000);
  h.setReadTimeout(3000);
  h.setInstanceFollowRedirects(false);
  h.setUseCaches(false);
  requests.add(h);
  try{
   if(!active(token))throw new InterruptedIOException();
   if(h.getResponseCode()!=200)throw new IOException("HTTP "+h.getResponseCode());
   ByteArrayOutputStream out=new ByteArrayOutputStream();
   try(InputStream in=h.getInputStream()){
    byte[] buf=new byte[1024];
    int count;
    while(active(token)&&(count=in.read(buf))!=-1){
     if(out.size()+count>4096)throw new IOException(L10n.s(R.string.response_too_large));
     out.write(buf,0,count);
    }
   }
   if(!active(token))throw new InterruptedIOException();
   return new JSONObject(out.toString("UTF-8"));
  }finally{requests.remove(h);h.disconnect();}
 }
 static InetAddress numericIP(String value){
  if(value.length()>45||!value.matches("[0-9a-fA-F:.]+"))return null;
  return Os.inet_pton(value.indexOf(':')>=0?AF_INET6:AF_INET,value);
 }
 JSONObject publicIp(JSONObject cfg,int token)throws Exception{
  String peer=cfg.optString("target");
  boolean automatic=peer.isEmpty();
  if(automatic)peer=fetchIP("https://api64.ipify.org/?format=json",token).getString("ip");
  else if(RoamPacket.address(peer)==null)throw new Exception(L10n.s(R.string.query_ipv4));
  InetAddress address=numericIP(peer);
  if(address==null)throw new IOException(L10n.s(R.string.ip_db_no_info));
  JSONObject result=new JSONObject().put("stage","ipquery").put("ip",peer);
  if(automatic)result.put("source","ipify");
  String lang=cfg.optString("lang","zh-CN");
  if(lang.equals("zh-TW"))lang="zh-CN";
  if(!Arrays.asList("zh-CN","de","ru","ja").contains(lang))lang="en";
  try{
   JSONObject geo=fetchIP("https://ipwho.is/"+peer+"?lang="+lang+
     "&fields=success,ip,country,region,city,connection.isp,connection.asn,latitude,longitude",token);
   if(Boolean.TRUE.equals(geo.opt("success"))&&address.equals(numericIP(geo.optString("ip")))){
    for(String key:Arrays.asList("country","region","city","connection","latitude","longitude")){
     if(!geo.isNull(key))result.put(key,geo.get(key));
    }
    result.put("provider","ipwho.is");
   }
  }catch(IOException|JSONException unavailable){
   // A failed second request must not erase the known address.
  }
  if(!active(token))throw new InterruptedIOException();
  return result;
 }
 void stop(String why){finish(false,why,false);}
 /** Stops with an error; the page shows "run error" from the flag, not by reading the translated reason. */
 void fail(String why){finish(false,why,true);}
 void finish(boolean completed,String why){finish(completed,why,false);}
 void finish(boolean completed,String why,boolean error){if(!running)return;running=false;generation++;main.removeCallbacksAndMessages(null);try{IperfClient.cancel();}catch(Throwable ignored){}if(worker!=null){worker.shutdownNow();worker=null;}synchronized(sockets){for(Socket s:sockets)try{s.close();}catch(Exception ignored){}sockets.clear();}List<HttpURLConnection> copy;synchronized(requests){copy=new ArrayList<>(requests);requests.clear();}new Thread(()->{for(HttpURLConnection h:copy)h.disconnect();},"suite-close").start();try{listener.event(new JSONObject().put("type","done").put("id",id).put("completed",completed).put("reason",why).put("error",error));}catch(Exception ignored){}}
}

