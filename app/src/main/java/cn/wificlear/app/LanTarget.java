package cn.wificlear.app;
import java.net.*;
final class LanTarget {
 static Inet4Address require(String host)throws Exception{
  if(host==null||!host.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}"))throw new IllegalArgumentException(L10n.s(R.string.lan_server_ipv4));
  String[] parts=host.split("\\.");byte[] bytes=new byte[4];for(int i=0;i<4;i++){int n=Integer.parseInt(parts[i]);if(n>255)throw new IllegalArgumentException(L10n.s(R.string.ipv4_format));bytes[i]=(byte)n;}
  InetAddress a=InetAddress.getByAddress(bytes);if(!a.isSiteLocalAddress()&&!a.isLinkLocalAddress())throw new IllegalArgumentException(L10n.s(R.string.lan_only));return (Inet4Address)a;
 }
}
