package cn.wificlear.app;
import java.util.*;
/** Pure validation and payload codec independent of Android. */
final class SuitePacket {
 static byte[] request(int seq,long nonce,int payload){if(payload<16||payload>1464)throw new IllegalArgumentException("payload");byte[] b=new byte[payload+8];b[0]=8;b[6]=(byte)(seq>>8);b[7]=(byte)seq;for(int i=0;i<8;i++)b[i+8]=(byte)(nonce>>>(i*8));for(int i=16;i<b.length;i++)b[i]=(byte)(i^seq);int sum=0;for(int i=0;i<b.length;i+=2)sum+=((b[i]&255)<<8)|(i+1<b.length?b[i+1]&255:0);while((sum>>>16)>0)sum=(sum&65535)+(sum>>>16);sum=(~sum)&65535;b[2]=(byte)(sum>>8);b[3]=(byte)sum;return b;}
 static int[] ports(String text){if(text==null||text.length()>4096)throw new IllegalArgumentException("ports");TreeSet<Integer> result=new TreeSet<>();for(String x:text.split(",",-1)){if(!x.matches("\\s*[0-9]{1,5}(?:\\s*-\\s*[0-9]{1,5})?\\s*"))throw new IllegalArgumentException("ports");String[] a=x.trim().split("\\s*-\\s*");int s=Integer.parseInt(a[0]),e=a.length==1?s:Integer.parseInt(a[1]);if(s<1||e>65535||e<s)throw new IllegalArgumentException("ports");for(int i=s;i<=e;i++)result.add(i);}int[] a=new int[result.size()];int i=0;for(int x:result)a[i++]=x;return a;}
}
