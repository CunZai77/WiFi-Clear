package cn.wificlear.app;
import android.net.Network;
import android.util.Base64;
import org.json.*;
import com.jcraft.jsch.*;
import java.net.*;
import java.io.*;
import java.security.MessageDigest;
import java.util.concurrent.*;
import java.util.function.Consumer;

final class TerminalClient {
    static final class HostKeyRequired extends Exception{final String fingerprint;HostKeyRequired(String f){super(L10n.s(R.string.check_hostkey));fingerprint=f;}}
    private volatile OutputStream output;private volatile Socket socket;private volatile Session session;private volatile ChannelShell channel;private volatile boolean closed;
    private final ExecutorService writer=Executors.newSingleThreadExecutor();
    void run(String kind,Network net,JSONObject cfg,Consumer<String> received)throws Exception{
        String host=cfg.getString("target");int port=cfg.optInt("port",kind.equals("ssh")?22:23);if(port<1||port>65535)throw new IllegalArgumentException(L10n.s(R.string.port_invalid));
        InputStream input;
        if(kind.equals("ssh")){
            String fingerprint=cfg.optString("fingerprint").trim(),user=cfg.optString("user"),password=cfg.optString("password");
            if((!fingerprint.isEmpty()&&!fingerprint.matches("SHA256:[A-Za-z0-9+/]{43}"))||user.isEmpty()||user.length()>64)throw new IllegalArgumentException(L10n.s(R.string.user_and_key));
            final String[] observed={null};JSch jsch=new JSch();jsch.setHostKeyRepository(new HostKeyRepository(){
                public int check(String h,byte[] key){try{String f="SHA256:"+Base64.encodeToString(MessageDigest.getInstance("SHA-256").digest(key),Base64.NO_WRAP|Base64.NO_PADDING);observed[0]=f;return f.equals(fingerprint)?OK:fingerprint.isEmpty()?NOT_INCLUDED:CHANGED;}catch(Exception e){return NOT_INCLUDED;}}
                public void add(HostKey k,UserInfo u){}public void remove(String h,String t){}public void remove(String h,String t,byte[] k){}
                public String getKnownHostsRepositoryID(){return L10n.s(R.string.known_hosts_id);}public HostKey[] getHostKey(){return new HostKey[0];}public HostKey[] getHostKey(String h,String t){return new HostKey[0];}
            });
            session=jsch.getSession(user,host,port);session.setPassword(password);session.setServerAliveInterval(10000);session.setServerAliveCountMax(3);session.setConfig("StrictHostKeyChecking","yes");session.setConfig("PreferredAuthentications","password,keyboard-interactive");
            session.setSocketFactory(new SocketFactory(){
                public Socket createSocket(String h,int p)throws IOException{socket=new Socket();if(closed)throw new IOException(L10n.s(R.string.session_stopped));net.bindSocket(socket);socket.connect(new InetSocketAddress(InetAddress.getByAddress(RoamPacket.address(h)),p),5000);socket.setSoTimeout(10000);return socket;}
                public InputStream getInputStream(Socket s)throws IOException{return s.getInputStream();}public OutputStream getOutputStream(Socket s)throws IOException{return s.getOutputStream();}
            });
            try{session.connect(10000);}catch(JSchException err){if(fingerprint.isEmpty()&&observed[0]!=null)throw new HostKeyRequired(observed[0]);if(observed[0]!=null&&!observed[0].equals(fingerprint))throw new IOException(L10n.s(R.string.hostkey_mismatch));throw err;}if(closed)return;channel=(ChannelShell)session.openChannel("shell");channel.setPtyType("dumb",80,24,0,0);input=channel.getInputStream();output=channel.getOutputStream();channel.connect(5000);
        }else{socket=new Socket();if(closed)return;net.bindSocket(socket);socket.connect(new InetSocketAddress(InetAddress.getByAddress(RoamPacket.address(host)),port),5000);socket.setSoTimeout(500);socket.setTcpNoDelay(true);input=socket.getInputStream();output=socket.getOutputStream();}
        received.accept(L10n.s(R.string.terminal_connected,kind.toUpperCase(),host,port)+"\n");
        byte[] buf=new byte[2048];java.nio.charset.CharsetDecoder decoder=java.nio.charset.StandardCharsets.UTF_8.newDecoder().onMalformedInput(java.nio.charset.CodingErrorAction.REPLACE).onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPLACE);
        InputStream clean=kind.equals("telnet")?new TelnetInput(input):input;Reader reader=new InputStreamReader(clean,decoder);char[] chars=new char[1024];
        while(!closed){try{int n=reader.read(chars);if(n<0)break;received.accept(new String(chars,0,n));}catch(SocketTimeoutException e){if(!kind.equals("telnet"))throw e;}}
    }
    void send(String line){if(line==null||line.length()>4096||closed)return;try{writer.submit(()->{try{if(closed)return;OutputStream out=output;if(out!=null){String text=line.replace("\r","").replace("\n","")+ (session==null?"\r\n":"\n");synchronized(out){out.write(text.getBytes("UTF-8"));out.flush();}}}catch(Exception ignored){close();}});}catch(RejectedExecutionException ignored){}}
    void close(){closed=true;writer.shutdownNow();try{if(socket!=null)socket.close();}catch(Exception ignored){}try{if(channel!=null)channel.disconnect();}catch(Exception ignored){}try{if(session!=null)session.disconnect();}catch(Exception ignored){}}
    private final class TelnetInput extends InputStream {
        private final InputStream in;private int state,command;
        TelnetInput(InputStream i){in=i;}
        @Override public int read(byte[] b,int off,int len)throws IOException{if(len==0)return 0;int first=read();if(first<0)return -1;b[off]=(byte)first;int n=1;while(n<len&&in.available()>0){try{int next=read();if(next<0)break;b[off+n++]=(byte)next;}catch(SocketTimeoutException e){break;}}return n;}
        public int read()throws IOException{for(;;){int b=in.read();if(b<0)return -1;if(state==0){if(b!=255)return b;state=1;}else if(state==1){if(b==255){state=0;return 255;}if(b>=251&&b<=254){command=b;state=2;}else if(b==250)state=3;else state=0;}else if(state==2){int answer=command==253?252:command==251&& (b==1||b==3)?253:command==251?254:-1;if(answer!=-1&&output!=null)synchronized(output){output.write(new byte[]{(byte)255,(byte)answer,(byte)b});output.flush();}state=0;}else if(state==3&&b==255)state=4;else if(state==4)state=b==240?0:3;}}
    }
}
