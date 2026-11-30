package cn.wificlear.app;

/** Small pure-Java ICMP codec, also exercised by desktop regression tests. */
final class RoamPacket {
    static byte[] address(String text) {
        if(text==null||!text.matches("(?:0|[1-9][0-9]{0,2})(?:\\.(?:0|[1-9][0-9]{0,2})){3}"))return null;
        String[] parts=text.split("\\.");byte[] b=new byte[4];
        for(int i=0;i<4;i++){int n=Integer.parseInt(parts[i]);if(n>255)return null;b[i]=(byte)n;}
        int first=b[0]&255,last=b[3]&255;
        if(first==0||first==127||first>=224||last==255)return null;
        return b;
    }
    static byte[] request(int sequence,long nonce){
        byte[] b=new byte[40];b[0]=8;b[6]=(byte)(sequence>>8);b[7]=(byte)sequence;
        for(int i=0;i<8;i++)b[8+i]=(byte)(nonce>>>(i*8));
        for(int i=16;i<b.length;i++)b[i]=(byte)(i^sequence);
        int sum=0;for(int i=0;i<b.length;i+=2)sum+=((b[i]&255)<<8)|(b[i+1]&255);
        while((sum>>>16)>0)sum=(sum&65535)+(sum>>>16);
        int checksum=(~sum)&65535;b[2]=(byte)(checksum>>8);b[3]=(byte)checksum;
        return b;
    }
    static boolean matches(byte[] reply,int size,byte[] request,int id){
        if(size!=request.length||reply[0]!=0||reply[1]!=0||(reply[4]&255)!=(id>>8)||(reply[5]&255)!=(id&255))return false;
        for(int i=6;i<size;i++)if(reply[i]!=request[i])return false;
        return true;
    }
}
