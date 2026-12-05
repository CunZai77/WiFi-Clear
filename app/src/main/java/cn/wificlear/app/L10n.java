package cn.wificlear.app;

import android.content.Context;
import android.content.res.Configuration;
import android.content.res.Resources;
import android.os.LocaleList;
import java.util.Arrays;
import java.util.Locale;

/**
 * Text the native side shows or sends to the page, in the interface language chosen in the app's settings
 * ("system" follows the device). The page stores the same choice and passes it here through Android.applyLanguage.
 * Resources live in res/values (English, also the fallback for unsupported languages), values-zh, values-b+zh+Hant,
 * values-ja, values-ko, values-tr, values-ru and values-de.
 */
final class L10n {
    static final String PREFS="wifi-clear-language",KEY="language";
    private static final String[] CHOICES={"system","zh-CN","zh-TW","en","ja","ko","tr","ru","de"};
    private static volatile Context app;
    private static volatile String choice="system";
    private static volatile Resources cached;

    private L10n(){}

    static void init(Context context){
        if(app!=null)return;
        app=context.getApplicationContext();
        String saved=app.getSharedPreferences(PREFS,Context.MODE_PRIVATE).getString(KEY,"system");
        choice=valid(saved)?saved:"system";
    }

    static boolean valid(String value){return value!=null&&Arrays.asList(CHOICES).contains(value);}

    static String choice(){return choice;}

    /** Stores the user's choice, not the resolved language. */
    static boolean setChoice(String value){
        if(!valid(value)||app==null)return false;
        choice=value;cached=null;
        app.getSharedPreferences(PREFS,Context.MODE_PRIVATE).edit().putString(KEY,value).apply();
        return true;
    }

    /** The locale for the stored choice, or null to follow the system. */
    static Locale locale(){
        switch(choice){
            case "zh-CN": return Locale.forLanguageTag("zh-Hans-CN");
            case "zh-TW": return Locale.forLanguageTag("zh-Hant-TW");
            case "system": return null;
            default: return Locale.forLanguageTag(choice);
        }
    }

    private static Resources resources(){
        Resources r=cached;
        if(r!=null)return r;
        Context c=app;
        if(c==null)return Resources.getSystem();
        Locale l=locale();
        if(l==null)r=c.getResources();
        else{Configuration config=new Configuration(c.getResources().getConfiguration());config.setLocale(l);r=c.createConfigurationContext(config).getResources();}
        cached=r;return r;
    }

    /** Called when the device configuration changes, so "follow system" picks up a new device language. */
    static void configurationChanged(){cached=null;}

    static String s(int id,Object... args){
        Resources r=resources();
        return args.length==0?r.getString(id):r.getString(id,args);
    }

    /**
     * For activities that build their own screens: their resources follow the chosen language, and their theme
     * (values / values-night) the appearance chosen in the app's settings, which MainActivity stores.
     */
    static Context wrap(Context base){
        init(base);
        Locale l=locale();
        String mode=base.getSharedPreferences("MainActivity",Context.MODE_PRIVATE).getString("appearance-mode","system");
        int night="dark".equals(mode)?Configuration.UI_MODE_NIGHT_YES:"light".equals(mode)?Configuration.UI_MODE_NIGHT_NO:-1;
        if(l==null&&night<0)return base;
        Configuration config=new Configuration(base.getResources().getConfiguration());
        if(l!=null)config.setLocale(l);
        if(night>=0)config.uiMode=(config.uiMode&~Configuration.UI_MODE_NIGHT_MASK)|night;
        return base.createConfigurationContext(config);
    }
    static boolean dark(Context c){return (c.getResources().getConfiguration().uiMode&Configuration.UI_MODE_NIGHT_MASK)==Configuration.UI_MODE_NIGHT_YES;}

    /** The device's own language list (not the app's override), as comma-separated BCP 47 tags. */
    static String systemLanguages(){
        LocaleList list=Resources.getSystem().getConfiguration().getLocales();
        StringBuilder out=new StringBuilder();
        for(int i=0;i<list.size();i++){if(i>0)out.append(',');out.append(list.get(i).toLanguageTag());}
        return out.toString();
    }
}
