package cn.wificlear.app;

import android.content.Context;
import android.net.wifi.*;
import android.os.Build;
import org.json.*;
import java.io.*;
import java.nio.ByteBuffer;
import java.util.*;

/** Public Android APIs only; raw beacon fields are decoded in advanced.js. */
final class RadioDetails {
    private JSONObject vendors=new JSONObject();
    private final Map<String,JSONObject> cached=new HashMap<>();
    private final Map<String,Long> stamps=new HashMap<>();
    RadioDetails(Context context){
        try(InputStream in=context.getAssets().open("oui.json");ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] b=new byte[8192];int n;while((n=in.read(b))!=-1)out.write(b,0,n);
            vendors=new JSONObject(new String(out.toByteArray(),"UTF-8"));
        }catch(Exception ignored){}
    }
    JSONObject scan(ScanResult r){
        if(cached.containsKey(r.BSSID)&&stamps.get(r.BSSID)==r.timestamp)return cached.get(r.BSSID);
        JSONObject out=new JSONObject();
        try{
            identity(out,r.BSSID);
            out.put("ftmResponder",r.is80211mcResponder());
            if(Build.VERSION.SDK_INT>=30){
                try{out.put("ies",elements(r.getInformationElements()));out.put("iesStatus","available");}
                catch(Exception e){out.put("iesStatus","missing");}
            }else out.put("iesStatus","api");
            if(Build.VERSION.SDK_INT>=33){
                JSONObject mlo=new JSONObject();
                if(r.getApMldMacAddress()!=null&&validMac(r.getApMldMacAddress().toString()))mlo.put("address",r.getApMldMacAddress().toString());
                mlo.put("linkId",r.getApMloLinkId());mlo.put("links",links(r.getAffiliatedMloLinks(),false));
                if(mlo.has("address")||mlo.getJSONArray("links").length()>0)out.put("mlo",mlo);
            }
        }catch(Exception ignored){}
        if(cached.size()>1000){cached.clear();stamps.clear();}
        cached.put(r.BSSID,out);stamps.put(r.BSSID,r.timestamp);return out;
    }
    void identity(JSONObject out,String bssid)throws JSONException{
        if(!validMac(bssid))return;
        String hex=bssid.replace(":","").toUpperCase(Locale.ROOT);
        if(!hex.matches("[0-9A-F]{12}")||hex.equals("020000000000"))return;
        out.put("oui",bssid.substring(0,8).replace(':','-').toUpperCase(Locale.ROOT));
        if((Integer.parseInt(hex.substring(0,2),16)&2)!=0){out.put("manufacturer",L10n.s(R.string.local_admin_vendor));return;}
        String name="";for(int len:new int[]{9,7,6}){name=vendors.optString(hex.substring(0,len),"");if(!name.isEmpty())break;}
        out.put("manufacturer",name.isEmpty()?L10n.s(R.string.not_in_oui):name);
    }
    static JSONArray elements(List<ScanResult.InformationElement> list)throws JSONException{
        JSONArray result=new JSONArray();if(list==null)return result;
        for(ScanResult.InformationElement ie:list){
            int id=ie.getId(),ext=ie.getIdExt();
            if(!Arrays.asList(1,50,45,61,191,192,195,54,70,127,48,35).contains(id)&&!(id==255&&Arrays.asList(35,36,106,107,108).contains(ext)))continue;
            ByteBuffer bytes=ie.getBytes().duplicate();StringBuilder hex=new StringBuilder();
            while(bytes.hasRemaining()){int v=bytes.get()&255;hex.append(Character.forDigit(v>>4,16)).append(Character.forDigit(v&15,16));}
            JSONObject item=new JSONObject();item.put("id",id);item.put("ext",ext);item.put("hex",hex.toString());result.put(item);
        }
        return result;
    }
    static JSONArray links(List<MloLink> list,boolean live)throws JSONException{
        JSONArray result=new JSONArray();if(list==null)return result;
        for(MloLink l:list){
            JSONObject j=new JSONObject();j.put("id",l.getLinkId());
            if(l.getApMacAddress()!=null&&validMac(l.getApMacAddress().toString()))j.put("bssid",l.getApMacAddress().toString());
            int band=l.getBand();j.put("band",band==1?"2.4":band==2?"5":band==8?"6":"");
            if(l.getChannel()>0)j.put("channel",l.getChannel());
            if(live){
                int state=l.getState();String name=state==MloLink.MLO_LINK_STATE_ACTIVE?L10n.s(R.string.mlo_active):state==MloLink.MLO_LINK_STATE_IDLE?L10n.s(R.string.mlo_idle):state==MloLink.MLO_LINK_STATE_UNASSOCIATED?L10n.s(R.string.mlo_unassociated):L10n.s(R.string.mlo_state_missing);
                j.put("state",name);
                if(Build.VERSION.SDK_INT>=34){
                    int r=l.getRssi();if(r>=-110&&r<=-10)j.put("rssi",r);
                    if(l.getRxLinkSpeedMbps()>0)j.put("rxSpeed",l.getRxLinkSpeedMbps());
                    if(l.getTxLinkSpeedMbps()>0)j.put("txSpeed",l.getTxLinkSpeedMbps());
                }
            }
            j.put("source",live?L10n.s(R.string.source_connection):L10n.s(R.string.source_scan));result.put(j);
        }
        return result;
    }
    void connection(JSONObject out,WifiInfo info)throws JSONException{
        out.put("deviceModel",Build.MODEL);identity(out,info.getBSSID());
        if(Build.VERSION.SDK_INT>=30){
            if(info.getMaxSupportedRxLinkSpeedMbps()>0)out.put("maxRxSpeed",info.getMaxSupportedRxLinkSpeedMbps());
            if(info.getMaxSupportedTxLinkSpeedMbps()>0)out.put("maxTxSpeed",info.getMaxSupportedTxLinkSpeedMbps());
        }
        if(Build.VERSION.SDK_INT>=31){try{JSONArray ies=elements(info.getInformationElements());if(ies.length()>0){out.put("ies",ies);out.put("iesStatus","available");}}catch(Exception ignored){}}
        if(Build.VERSION.SDK_INT>=33){
            JSONObject mlo=new JSONObject();
            if(info.getApMldMacAddress()!=null&&validMac(info.getApMldMacAddress().toString()))mlo.put("address",info.getApMldMacAddress().toString());
            mlo.put("linkId",info.getApMloLinkId());mlo.put("links",links(info.getAffiliatedMloLinks(),true));
            if(Build.VERSION.SDK_INT>=34)mlo.put("associatedCount",info.getAssociatedMloLinks().size());
            if(mlo.has("address")||mlo.getJSONArray("links").length()>0)out.put("mlo",mlo);
        }
    }
    static boolean validMac(String value){
        if(value==null||!value.matches("(?i)([0-9a-f]{2}:){5}[0-9a-f]{2}"))return false;
        String v=value.toLowerCase(Locale.ROOT);
        return !v.equals("00:00:00:00:00:00")&&!v.equals("02:00:00:00:00:00")&&!v.equals("ff:ff:ff:ff:ff:ff")&&(Integer.parseInt(v.substring(0,2),16)&1)==0;
    }
}
