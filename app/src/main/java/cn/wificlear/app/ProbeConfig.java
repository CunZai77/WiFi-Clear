package cn.wificlear.app;
import java.util.*;
/** Numeric-only bounded probe inputs. Pure Java for desktop regression tests. */
final class ProbeConfig {
    static int[] ports(String text){
        if(text==null||text.length()>2048)throw new IllegalArgumentException("请输入端口列表，例如 22,80,443,554 或 8000-8010");
        TreeSet<Integer> out=new TreeSet<>();
        for(String piece:text.trim().split(",",-1)){
            String[] ends=piece.trim().split("-",-1);if(ends.length<1||ends.length>2)throw new IllegalArgumentException("端口格式有误");
            int a=number(ends[0].trim()),b=ends.length==2?number(ends[1].trim()):a;
            if(b<a||b-a>=256)throw new IllegalArgumentException("端口范围倒置或过大");
            for(int p=a;p<=b;p++){out.add(p);if(out.size()>256)throw new IllegalArgumentException("每次最多 256 个 TCP 端口");}
        }
        int[] r=new int[out.size()];int i=0;for(int p:out)r[i++]=p;return r;
    }
    private static int number(String s){if(!s.matches("[0-9]{1,5}"))throw new IllegalArgumentException("端口必须为 1 至 65535 的整数");int p=Integer.parseInt(s);if(p<1||p>65535)throw new IllegalArgumentException("端口必须为 1 至 65535");return p;}
    static List<String> hosts(String text){
        String[] v=text==null?new String[0]:text.split("/",-1);
        if(v.length<1||v.length>2||RoamPacket.address(v[0])==null)throw new IllegalArgumentException("请输入 IPv4 或 /24 至 /32 的 CIDR");
        int prefix=32;if(v.length==2){if(!v[1].matches("[0-9]{1,2}"))throw new IllegalArgumentException("CIDR 前缀有误");prefix=Integer.parseInt(v[1]);}
        if(prefix<24||prefix>32)throw new IllegalArgumentException("每次最多一个 /24 网段，请输入 /24 至 /32");
        byte[] raw=RoamPacket.address(v[0]);long n=0;for(byte b:raw)n=(n<<8)|(b&255);
        long size=1L<<(32-prefix),start=n/size*size,end=start+size-1;
        if(prefix<31){start++;end--;}
        List<String> result=new ArrayList<>();for(long x=start;x<=end;x++){String ip=((x>>>24)&255)+"."+((x>>>16)&255)+"."+((x>>>8)&255)+"."+(x&255);if(RoamPacket.address(ip)!=null)result.add(ip);}
        if(result.isEmpty())throw new IllegalArgumentException("该范围没有可用探测地址");return result;
    }
}
