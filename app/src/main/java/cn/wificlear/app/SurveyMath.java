package cn.wificlear.app;
/** Unit-testable local metric coordinates and bounded subnet enumeration. */
final class SurveyMath {
 static float[] local(float x,float z,float ox,float oz,float yaw){float dx=x-ox,dz=z-oz;return new float[]{(float)(Math.cos(yaw)*dx-Math.sin(yaw)*dz),(float)(Math.sin(yaw)*dx+Math.cos(yaw)*dz)};}
 static boolean valid(float x,float z,int rssi){return Float.isFinite(x)&&Float.isFinite(z)&&Math.abs(x)<10000&&Math.abs(z)<10000&&rssi>=-110&&rssi<=-10;}
 static String[] hosts(String ip,int prefix){if(prefix<24||prefix>30)throw new IllegalArgumentException(L10n.s(R.string.subnet_24_30));byte[] b=RoamPacket.address(ip);if(b==null)throw new IllegalArgumentException(L10n.s(R.string.ipv4_format));long value=0;for(byte v:b)value=(value<<8)|(v&255);int size=1<<(32-prefix);long net=value/size*size;String[] out=new String[size-2];for(int i=1;i<size-1;i++){long v=net+i;out[i-1]=((v>>24)&255)+"."+((v>>16)&255)+"."+((v>>8)&255)+"."+(v&255);}return out;}
 // ScanResult channelWidth values: 0=20,1=40,2=80,3=160,4=80+80,5=320 MHz.
 static boolean overlap(int primaryA,int c0a,int c1a,int wa,int primaryB,int c0b,int c1b,int wb){
  if(primaryA<=0||primaryB<=0||band(primaryA)!=band(primaryB))return false;
  float[][] a=intervals(primaryA,c0a,c1a,wa),b=intervals(primaryB,c0b,c1b,wb);
  for(float[] x:a)for(float[] y:b)if(Math.max(x[0],y[0])<Math.min(x[1],y[1]))return true;return false;
 }
 private static int band(int f){return f<3000?24:f<5925?5:6;}
 private static float[][] intervals(int primary,int c0,int c1,int width){
  if(width==4&&c0>0&&c1>0)return new float[][]{{c0-40,c0+40},{c1-40,c1+40}};
  int w=width==1?40:width==2?80:width==3?160:width==5?320:20;
  if(width!=0&&c0<=0)w=20;int centre=w==20?primary:((width==3||width==5)&&c1>0&&Math.abs(c1-c0)==w/4?c1:c0);
  if(w==160&&band(primary)==5&&centre!=5250&&centre!=5570&&centre!=5815)return new float[0][];
  if(band(centre)!=band(primary)||Math.abs(primary-centre)>w/2-10)return new float[0][];
  return new float[][]{{centre-w/2f,centre+w/2f}};
 }
 static float[] hitPoint(float x,float y,int width,int height){if(width<=0||height<=0||!Float.isFinite(x)||!Float.isFinite(y)||x<0||y<0||x>width||y>height)return null;return new float[]{x/width,y/height};}
 static boolean calibrationOpen(long now,long deadline){return deadline>0&&now>=0&&now<=deadline;}
}
