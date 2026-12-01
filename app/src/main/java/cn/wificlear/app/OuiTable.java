package cn.wificlear.app;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * The offline IEEE manufacturer table (assets/oui.tsv, built by tools/oui/build-oui.cjs). Each line is a registered
 * name, a tab and its prefixes: 6 hex digits for a 24-bit MA-L block, 7 for a 28-bit MA-M block, 9 for a 36-bit MA-S
 * or IAB block. A lookup tries the longest prefix first, because MA-M and MA-S blocks are carved out of MA-L space.
 * The result names the holder of the block (the maker of the radio, module or board), never a device model.
 * Plain Java with no Android classes, so tests/OuiTableTest.java can run it with a JDK alone.
 */
final class OuiTable {
    static final class Match {
        final String name,prefix,registry;
        Match(String name,String prefix){this.name=name;this.prefix=prefix;registry=prefix.length()==6?"MA-L":prefix.length()==7?"MA-M":"MA-S";}
    }
    private final Map<String,String> names=new HashMap<>(65536);

    static OuiTable read(InputStream in)throws IOException{
        OuiTable t=new OuiTable();
        BufferedReader r=new BufferedReader(new InputStreamReader(in,StandardCharsets.UTF_8),1<<16);
        String line;
        while((line=r.readLine())!=null){
            if(line.isEmpty()||line.charAt(0)=='#')continue;
            int tab=line.lastIndexOf('\t');if(tab<=0)continue;
            String name=line.substring(0,tab);int start=tab+1;
            for(int i=start;i<=line.length();i++){
                if(i==line.length()||line.charAt(i)==' '){if(i>start)t.names.put(line.substring(start,i),name);start=i+1;}
            }
        }
        return t;
    }
    int size(){return names.size();}

    /** Twelve hex digits (separators allowed); null when the address is malformed or no block matches. */
    Match lookup(String mac){
        String hex=hex(mac);if(hex==null)return null;
        for(int len:new int[]{9,7,6}){String name=names.get(hex.substring(0,len));if(name!=null)return new Match(name,hex.substring(0,len));}
        return null;
    }
    static String hex(String mac){
        if(mac==null)return null;
        String hex=mac.replace(":","").replace("-","").replace(".","").toUpperCase(Locale.ROOT);
        return hex.matches("[0-9A-F]{12}")?hex:null;
    }
    /** The second-lowest bit of the first octet: set on randomized and other locally administered addresses, which no registry assigns. */
    static boolean locallyAdministered(String hex){return (Integer.parseInt(hex.substring(0,2),16)&2)!=0;}
    static boolean multicast(String hex){return (Integer.parseInt(hex.substring(0,2),16)&1)!=0;}
}
