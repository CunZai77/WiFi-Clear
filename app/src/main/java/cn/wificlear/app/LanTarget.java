package cn.wificlear.app;
import java.net.*;
final class LanTarget {
 static Inet4Address require(String host)throws Exception{
  if(host==null||!host.matches("[0-9]{1,3}(\\.[0-9]{1,3}){3}"))throw new IllegalArgumentException("请填写内网服务端 IPv4");
  String[] parts=host.split("\\.");byte[] bytes=new byte[4];for(int i=0;i<4;i++){int n=Integer.parseInt(parts[i]);if(n>255)throw new IllegalArgumentException("IPv4 格式有误");bytes[i]=(byte)n;}
  InetAddress a=InetAddress.getByAddress(bytes);if(!a.isSiteLocalAddress()&&!a.isLinkLocalAddress())throw new IllegalArgumentException("测速仅支持内网服务端地址");return (Inet4Address)a;
 }
}
