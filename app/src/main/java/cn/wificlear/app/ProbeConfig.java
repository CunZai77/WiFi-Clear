package cn.wificlear.app;
import java.util.*;
/** Numeric-only bounded probe inputs. Pure Java for desktop regression tests. */
final class ProbeConfig {
    static int[] ports(String text){
        if(text==null||text.length()>2048)throw new IllegalArgumentException(L10n.s(R.string.ports_list_hint));
        TreeSet<Integer> out=new TreeSet<>();
        for(String piece:text.trim().split(",",-1)){
            String[] ends=piece.trim().split("-",-1);if(ends.length<1||ends.length>2)throw new IllegalArgumentException(L10n.s(R.string.port_format));
            int a=number(ends[0].trim()),b=ends.length==2?number(ends[1].trim()):a;
            if(b<a||b-a>=256)throw new IllegalArgumentException(L10n.s(R.string.port_range_bad));
            for(int p=a;p<=b;p++){out.add(p);if(out.size()>256)throw new IllegalArgumentException(L10n.s(R.string.ports_max256));}
        }
        int[] r=new int[out.size()];int i=0;for(int p:out)r[i++]=p;return r;
    }
    private static int number(String s){if(!s.matches("[0-9]{1,5}"))throw new IllegalArgumentException(L10n.s(R.string.port_integer));int p=Integer.parseInt(s);if(p<1||p>65535)throw new IllegalArgumentException(L10n.s(R.string.port_range));return p;}
    static List<String> hosts(String text){
        String[] v=text==null?new String[0]:text.split("/",-1);
        if(v.length<1||v.length>2||RoamPacket.address(v[0])==null)throw new IllegalArgumentException(L10n.s(R.string.cidr_hint));
        int prefix=32;if(v.length==2){if(!v[1].matches("[0-9]{1,2}"))throw new IllegalArgumentException(L10n.s(R.string.cidr_prefix));prefix=Integer.parseInt(v[1]);}
        if(prefix<24||prefix>32)throw new IllegalArgumentException(L10n.s(R.string.cidr_one24));
        byte[] raw=RoamPacket.address(v[0]);long n=0;for(byte b:raw)n=(n<<8)|(b&255);
        long size=1L<<(32-prefix),start=n/size*size,end=start+size-1;
        if(prefix<31){start++;end--;}
        List<String> result=new ArrayList<>();for(long x=start;x<=end;x++){String ip=((x>>>24)&255)+"."+((x>>>16)&255)+"."+((x>>>8)&255)+"."+(x&255);if(RoamPacket.address(ip)!=null)result.add(ip);}
        if(result.isEmpty())throw new IllegalArgumentException(L10n.s(R.string.no_probe_addresses));return result;
    }
}
