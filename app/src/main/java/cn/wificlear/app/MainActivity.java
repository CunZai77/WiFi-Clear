package cn.wificlear.app;

import android.Manifest;
import android.app.Activity;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.location.LocationManager;
import android.net.*;
import android.net.wifi.*;
import android.os.*;
import android.provider.Settings;
import android.text.TextUtils;
import android.view.*;
import android.webkit.*;
import android.widget.FrameLayout;
import org.json.*;
import java.io.*;
import java.net.Inet4Address;
import java.util.*;

/** Local Wi-Fi reader with user-started Wi-Fi-bound engineering probes. */
public final class MainActivity extends Activity {
    private static final String HOST = "app.wificlear.local";
    private final Handler handler = new Handler(Looper.getMainLooper());
    private WifiManager wifi;
    private ConnectivityManager connectivity;
    private WebView web;
    private FrameLayout root;
    // Last window insets in px {left, top, right, bottom, ime}; read by the request thread that serves index.html.
    private volatile int[] insetsPx;
    private boolean pageLoadStarted;
    private RadioDetails radio;
    private RoamingMonitor roaming;
    private ProfessionalTools professional;
    private SuiteRunner suite;
    private String pendingProjectExport;
    private String pendingSurveyExportId;
    private String pendingFieldReport;
    private android.media.ToneGenerator signalTone;
    private long lastTone;
    private boolean visible, pageReady, receiverRegistered, scanning;
    private String scanState = "idle";
    /** The scan status line, resolved on every publish so a language change applies to it too. */
    private java.util.function.Supplier<String> message = () -> "";
    private List<ScanResult> cache = new ArrayList<>();
    private WifiInfo callbackInfo;
    private Network callbackNetwork;
    private ConnectivityManager.NetworkCallback networkCallback;

    private final Runnable ticker = new Runnable() {
        @Override public void run() { if (visible) { publish(); handler.postDelayed(this, 3000); } }
    };
    private final Runnable scanTimeout = () -> {
        if (scanning) { scanning=false; scanState="ready"; message=()->""; publish(); error(L10n.s(R.string.scan_no_new)); }
    };
    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override public void onReceive(Context c, Intent intent) {
            if (WifiManager.SCAN_RESULTS_AVAILABLE_ACTION.equals(intent.getAction())) {
                // Android also delivers this broadcast for scans other apps or the system asked for; only the app's own request gets a note.
                boolean ours=scanning; scanning=false; handler.removeCallbacks(scanTimeout);
                scanState="ready"; message=()->"";
                if(ours&&!intent.getBooleanExtra(WifiManager.EXTRA_RESULTS_UPDATED,false))error(L10n.s(R.string.scan_no_new));
            }
            publish();
        }
    };

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        L10n.init(this);
        wifi=(WifiManager)getApplicationContext().getSystemService(WIFI_SERVICE);
        connectivity=(ConnectivityManager)getSystemService(CONNECTIVITY_SERVICE);
        radio=new RadioDetails(this);
        roaming=new RoamingMonitor(this,event->{
            if("stop".equals(event.optString("type")))getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            if(pageReady&&web!=null)web.evaluateJavascript("window.onRoamEvent && window.onRoamEvent("+event.toString()+")",null);
        });
        professional=new ProfessionalTools(this,event->{if("start".equals(event.optString("type")))getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);if("done".equals(event.optString("type")))getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);if(pageReady&&web!=null)web.evaluateJavascript("window.onProEvent && window.onProEvent("+event.toString()+")",null);});
        suite=new SuiteRunner(this,event->{if("start".equals(event.optString("type")))getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);if("done".equals(event.optString("type")))getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);if(pageReady&&web!=null)web.evaluateJavascript("window.onSuiteEvent && window.onSuiteEvent("+event.toString()+")",null);});
        // Edge to edge: the WebView fills the whole window, behind the transparent status and navigation bars and into
        // the cutout. The page places its content with the insets it receives as CSS custom properties (insetsStyle).
        EdgeToEdge.enable(this);
        root=new FrameLayout(this);
        web=new WebView(this); web.setBackgroundColor(Color.TRANSPARENT);
        root.addView(web,new FrameLayout.LayoutParams(-1,-1)); setContentView(root);
        root.setOnApplyWindowInsetsListener((v,insets)->{
            int[] i=EdgeToEdge.insets(insets);
            // The window is no longer resized for the keyboard: shrink the WebView above it instead, so a focused field
            // scrolls into view and the bottom action bar rests on the keyboard.
            v.setPadding(0,0,0,i[4]);
            insetsPx=i;publishInsets();
            if(!pageLoadStarted)loadPage();
            return insets;
        });
        root.requestApplyInsets();
        // The page waits for the first insets so its first paint already has them; this only guards a missing dispatch.
        handler.postDelayed(this::loadPage,600);
        applyAppearanceBars();
        WebSettings s=web.getSettings();s.setJavaScriptEnabled(true);s.setDomStorageEnabled(true);s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setAllowFileAccess(false);s.setAllowContentAccess(false);s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setSupportMultipleWindows(false);s.setJavaScriptCanOpenWindowsAutomatically(false);
        WebView.setWebContentsDebuggingEnabled(false);
        web.addJavascriptInterface(new Bridge(),"Android");
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onConsoleMessage(ConsoleMessage message){
                android.util.Log.w("WiFiWeb",message.message()+" @ "+message.sourceId()+":"+message.lineNumber());return true;
            }
        });
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView v,WebResourceRequest req){
                return !("https".equals(req.getUrl().getScheme()) && HOST.equals(req.getUrl().getHost()));
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v,WebResourceRequest req){
                Uri u=req.getUrl();
                String p=u.getPath();
                if ("https".equals(u.getScheme()) && HOST.equals(u.getHost()) && p!=null) {
                    if(p.equals("/"))p="/index.html";
                    if(Arrays.asList("/index.html","/style.css","/compat.js","/i18n.js","/i18n/zh-CN.js","/i18n/zh-TW.js","/i18n/en.js","/i18n/ja.js","/i18n/ko.js","/i18n/tr.js","/i18n/ru.js","/i18n/de.js","/appearance.js","/ui-controls.js","/core.js","/advanced.js","/vendors.js","/details.js","/selection.js","/roaming.js","/roaming-view.js","/professional.js","/professional-ui.js","/survey.js","/video-tools.js","/fieldwork.js","/fieldwork-ui.js","/suite.js","/suite-ui.js","/reports.js","/tool-history.js","/app.js","/fonts/geist-latin.woff2").contains(p)) {
                        boolean font=p.endsWith(".woff2");
                        try {String mime=p.endsWith(".css")?"text/css":p.endsWith(".js")?"text/javascript":font?"font/woff2":"text/html";
                            return new WebResourceResponse(mime,font?null:"UTF-8",p.equals("/index.html")?indexWithInsets():getAssets().open(p.substring(1)));
                        } catch(IOException ignored) {}
                    }
                }
                return new WebResourceResponse("text/plain","UTF-8",403,"Blocked",Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
            }
            // Insets that changed while the page loaded may have gone to the document it replaced: publish them again.
            @Override public void onPageFinished(WebView v,String url){pageReady=true;publishInsets();publishAppearance();publish();loadSurveys();handler.postDelayed(()->showStartupError(),8000);}
            @Override public void onReceivedError(WebView v,WebResourceRequest request,WebResourceError error){if(request.isForMainFrame())showStartupError();}
        });
    }

    private void loadPage(){if(pageLoadStarted||web==null||isDestroyed())return;pageLoadStarted=true;web.loadUrl("https://"+HOST+"/index.html");}
    // Insets in CSS px (1 CSS px = density px in this WebView). While the keyboard is open the WebView already ends at the
    // keyboard, so the bottom inset is 0 and ime-open hides the floating tab bar.
    private String insetsStyle(int[] i){
        if(i==null)return "";float d=getResources().getDisplayMetrics().density;
        return String.format(Locale.ROOT,"--sys-left:%.1fpx;--sys-top:%.1fpx;--sys-right:%.1fpx;--sys-bottom:%.1fpx",i[0]/d,i[1]/d,i[2]/d,(i[4]>0?0:i[3])/d);
    }
    private void publishInsets(){
        int[] i=insetsPx;if(web==null||i==null||!pageLoadStarted||isDestroyed())return;
        web.evaluateJavascript("(function(s,ime){var r=document.documentElement;if(!r)return;s.split(';').forEach(function(p){var k=p.split(':');r.style.setProperty(k[0],k[1]);});r.classList.add('native-insets');r.classList.toggle('ime-open',ime);try{window.dispatchEvent(new Event('insets-change'));}catch(e){}})("+JSONObject.quote(insetsStyle(i))+","+(i[4]>0)+")",null);
    }
    // index.html carries the current insets on its root element, so they apply before the first paint.
    private InputStream indexWithInsets() throws IOException{
        ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] buf=new byte[8192];int n;
        try(InputStream in=getAssets().open("index.html")){while((n=in.read(buf))>0)out.write(buf,0,n);}
        int[] i=insetsPx;String html=out.toString("UTF-8");
        if(i!=null)html=html.replaceFirst("<html>","<html class=\"native-insets"+(i[4]>0?" ime-open":"")+"\" style=\""+insetsStyle(i)+"\">");
        return new ByteArrayInputStream(html.getBytes("UTF-8"));
    }

    private void showStartupError(){
        if(web==null)return;
        // Shown only when the page scripts could not run, so the text comes from Android resources in the chosen language.
        String html="<section class=\"card startup-error\"><h2>"+TextUtils.htmlEncode(L10n.s(R.string.startup_title))+"</h2><p>"+TextUtils.htmlEncode(L10n.s(R.string.startup_body))+"</p><p>"+TextUtils.htmlEncode(L10n.s(R.string.startup_help))+"</p></section>";
        web.evaluateJavascript("(function(){var c=document.getElementById('content');if(c&&c.children.length===0){if(window.startBasicWifiView){window.startBasicWifiView();return;}c.innerHTML="+JSONObject.quote(html)+";}})();",null);
    }

    private boolean systemDark(){return (getResources().getConfiguration().uiMode & android.content.res.Configuration.UI_MODE_NIGHT_MASK)==android.content.res.Configuration.UI_MODE_NIGHT_YES;}
    private void applyAppearanceBars(){
        String mode=getPreferences(MODE_PRIVATE).getString("appearance-mode","system");
        boolean dark="dark".equals(mode)||("system".equals(mode)&&systemDark());
        // The window background is the page's own ground (style.css: --mist-a, --mist-b, then --bg), so the frames before
        // the page paints, and the strip behind the keyboard, already look like the page. Bar icons follow the theme.
        getWindow().setBackgroundDrawable(windowBackground(dark));
        EdgeToEdge.lightBars(this,!dark);
    }
    private android.graphics.drawable.Drawable windowBackground(boolean dark){
        int bg=dark?Color.rgb(12,16,14):Color.rgb(243,247,244);
        android.graphics.drawable.GradientDrawable mist=new android.graphics.drawable.GradientDrawable(android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM,new int[]{dark?Color.rgb(21,40,27):Color.rgb(216,240,214),dark?Color.rgb(16,23,18):Color.rgb(234,246,234),bg});
        android.graphics.drawable.LayerDrawable layers=new android.graphics.drawable.LayerDrawable(new android.graphics.drawable.Drawable[]{new android.graphics.drawable.ColorDrawable(bg),mist});
        layers.setLayerGravity(1,Gravity.TOP|Gravity.FILL_HORIZONTAL);layers.setLayerHeight(1,Math.round(310*getResources().getDisplayMetrics().density));
        return layers;
    }
    private void publishAppearance(){
        applyAppearanceBars();
        if(pageReady&&web!=null)web.evaluateJavascript("window.WifiAppearance && window.WifiAppearance.systemChanged("+systemDark()+")",null);
    }
    @Override public void onConfigurationChanged(android.content.res.Configuration config){super.onConfigurationChanged(config);L10n.configurationChanged();publishAppearance();if(pageReady)web.evaluateJavascript("window.WifiI18n && window.WifiI18n.systemChanged()",null);}

    private boolean finePermission() {return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED;}
    private boolean locationEnabled() {
        LocationManager lm=(LocationManager)getSystemService(LOCATION_SERVICE);
        if(lm==null)return false;
        if(Build.VERSION.SDK_INT>=28)return lm.isLocationEnabled();
        return lm.isProviderEnabled(LocationManager.GPS_PROVIDER)||lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
    }
    private void attachNetworkCallback() {
        if(networkCallback!=null) {try{connectivity.unregisterNetworkCallback(networkCallback);}catch(Exception ignored){} }
        callbackInfo=null;callbackNetwork=null;
        networkCallback = Build.VERSION.SDK_INT>=31 ? new ConnectivityManager.NetworkCallback(ConnectivityManager.NetworkCallback.FLAG_INCLUDE_LOCATION_INFO){
            @Override public void onCapabilitiesChanged(Network n,NetworkCapabilities caps){updateNetwork(n,caps);}
            @Override public void onLost(Network n){lostNetwork(n);}
        } : new ConnectivityManager.NetworkCallback(){
            @Override public void onCapabilitiesChanged(Network n,NetworkCapabilities caps){updateNetwork(n,caps);}
            @Override public void onLost(Network n){lostNetwork(n);}
        };
        try{connectivity.registerNetworkCallback(new NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build(),networkCallback,handler);}
        catch(SecurityException ignored){networkCallback=null;}
    }
    private static boolean physicalWifi(NetworkCapabilities caps){
        return caps!=null && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                && !caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN);
    }
    private Network connectedWifi(){
        Network active=connectivity.getActiveNetwork();
        if(active!=null && physicalWifi(connectivity.getNetworkCapabilities(active)))return active;
        if(callbackNetwork!=null && physicalWifi(connectivity.getNetworkCapabilities(callbackNetwork)))return callbackNetwork;
        for(Network candidate:connectivity.getAllNetworks())
            if(physicalWifi(connectivity.getNetworkCapabilities(candidate)))return candidate;
        return null;
    }
    private void updateNetwork(Network n, NetworkCapabilities caps){
        if(!physicalWifi(caps))return;
        callbackNetwork=n;callbackInfo=null;
        if(Build.VERSION.SDK_INT>=29 && caps.getTransportInfo() instanceof WifiInfo) callbackInfo=(WifiInfo)caps.getTransportInfo();
        publish();
    }
    private void lostNetwork(Network n){if(n.equals(callbackNetwork)){callbackNetwork=null;callbackInfo=null;}publish();}

    @Override public void onResume(){
        super.onResume();visible=true;publishAppearance();
        if(!receiverRegistered){IntentFilter f=new IntentFilter(WifiManager.SCAN_RESULTS_AVAILABLE_ACTION);f.addAction(WifiManager.WIFI_STATE_CHANGED_ACTION);f.addAction(LocationManager.MODE_CHANGED_ACTION);
            if(Build.VERSION.SDK_INT>=33)registerReceiver(receiver,f,Context.RECEIVER_EXPORTED);else registerReceiver(receiver,f);
            receiverRegistered=true;
        }
        attachNetworkCallback();handler.removeCallbacks(ticker);handler.post(ticker);
    }
    @Override public void onPause(){
        if(signalTone!=null){signalTone.release();signalTone=null;}
        if(pageReady&&web!=null)web.evaluateJavascript("window.onFieldHidden && window.onFieldHidden()",null);
        roaming.stop(L10n.s(R.string.left_foreground));
        professional.stop(L10n.s(R.string.left_foreground_pro));suite.stop(L10n.s(R.string.left_foreground));
        visible=false;handler.removeCallbacks(ticker);handler.removeCallbacks(scanTimeout);
        if(scanning){scanning=false;scanState="idle";}
        if(receiverRegistered){unregisterReceiver(receiver);receiverRegistered=false;}
        if(networkCallback!=null){try{connectivity.unregisterNetworkCallback(networkCallback);}catch(Exception ignored){}networkCallback=null;}
        super.onPause();
    }
    @Override public void onDestroy(){roaming.stop(L10n.s(R.string.app_closed));professional.stop(L10n.s(R.string.app_closed));suite.stop(L10n.s(R.string.app_closed));handler.removeCallbacksAndMessages(null);if(web!=null){web.removeJavascriptInterface("Android");web.destroy();}super.onDestroy();}
    @Override public void onBackPressed(){web.evaluateJavascript("window.appBack && window.appBack()",null);}
    @Override protected void onActivityResult(int requestCode,int resultCode,Intent data){super.onActivityResult(requestCode,resultCode,data);
        if(requestCode==738){if(resultCode==RESULT_OK&&data!=null&&data.getData()!=null)readPlanImage(data.getData());return;}
        if(requestCode==739){String text=pendingFieldReport;pendingFieldReport=null;if(resultCode==RESULT_OK&&data!=null&&data.getData()!=null&&text!=null){Uri uri=data.getData();new Thread(()->{try(OutputStream out=getContentResolver().openOutputStream(uri)){if(out==null)throw new IOException(L10n.s(R.string.output_not_open));out.write(text.getBytes("UTF-8"));handler.post(()->error(L10n.s(R.string.field_report_saved)));}catch(Exception err){handler.post(()->error(L10n.s(R.string.field_report_failed)));}},"field-report").start();}return;}
        if(requestCode==736){loadSurveys();return;}if(requestCode==737){String id=pendingSurveyExportId;pendingSurveyExportId=null;if(resultCode==RESULT_OK&&data!=null&&data.getData()!=null&&id!=null)exportSurveyZip(id,data.getData());return;}if(requestCode==735){String text=pendingProjectExport;pendingProjectExport=null;if(resultCode==RESULT_OK&&data!=null&&data.getData()!=null&&text!=null){Uri uri=data.getData();new Thread(()->{try(OutputStream out=getContentResolver().openOutputStream(uri)){if(out==null)throw new IOException(L10n.s(R.string.file_output_not_open));out.write(text.getBytes("UTF-8"));handler.post(()->error(L10n.s(R.string.project_file_saved)));}catch(Exception e){handler.post(()->error(L10n.s(R.string.project_file_failed)));}},"project-export").start();}}}
    private void readPlanImage(Uri uri){new Thread(()->{try{
        ByteArrayOutputStream raw=new ByteArrayOutputStream();try(InputStream in=getContentResolver().openInputStream(uri)){if(in==null)throw new IOException(L10n.s(R.string.image_not_open));byte[] b=new byte[8192];int n;while((n=in.read(b))!=-1){raw.write(b,0,n);if(raw.size()>20*1048576)throw new IOException(L10n.s(R.string.image_too_large));}}
        byte[] bytes=raw.toByteArray();android.graphics.BitmapFactory.Options o=new android.graphics.BitmapFactory.Options();o.inJustDecodeBounds=true;android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.length,o);
        if(o.outWidth<=0||o.outHeight<=0||(long)o.outWidth*o.outHeight>100000000L)throw new IOException(L10n.s(R.string.image_format));
        o.inSampleSize=1;while(Math.max(o.outWidth,o.outHeight)/o.inSampleSize>1000)o.inSampleSize*=2;o.inJustDecodeBounds=false;
        android.graphics.Bitmap bitmap=android.graphics.BitmapFactory.decodeByteArray(bytes,0,bytes.length,o);if(bitmap==null)throw new IOException(L10n.s(R.string.image_decode));
        try{android.media.ExifInterface exif=new android.media.ExifInterface(new ByteArrayInputStream(bytes));int orientation=exif.getAttributeInt(android.media.ExifInterface.TAG_ORIENTATION,1);android.graphics.Matrix m=new android.graphics.Matrix();switch(orientation){case 2:m.setScale(-1,1);break;case 3:m.setRotate(180);break;case 4:m.setScale(1,-1);break;case 5:m.setRotate(90);m.postScale(-1,1);break;case 6:m.setRotate(90);break;case 7:m.setRotate(270);m.postScale(-1,1);break;case 8:m.setRotate(270);break;}if(orientation>1){android.graphics.Bitmap rotated=android.graphics.Bitmap.createBitmap(bitmap,0,0,bitmap.getWidth(),bitmap.getHeight(),m,true);if(rotated!=bitmap){bitmap.recycle();bitmap=rotated;}}}catch(IOException ignored){}
        ByteArrayOutputStream compressed=new ByteArrayOutputStream();bitmap.compress(android.graphics.Bitmap.CompressFormat.JPEG,70,compressed);if(compressed.size()>290000){compressed.reset();bitmap.compress(android.graphics.Bitmap.CompressFormat.JPEG,40,compressed);}bitmap.recycle();if(compressed.size()>290000)throw new IOException(L10n.s(R.string.image_complex));String value="data:image/jpeg;base64,"+android.util.Base64.encodeToString(compressed.toByteArray(),android.util.Base64.NO_WRAP);
        handler.post(()->{if(pageReady&&web!=null)web.evaluateJavascript("window.onPlanImage && window.onPlanImage("+JSONObject.quote(value)+")",null);});
        }catch(Exception err){handler.post(()->error(L10n.s(R.string.plan_import_failed,String.valueOf(err.getMessage()))));}},"plan-import").start();}
    private File surveyFolder(String id)throws IOException{if(id==null||!id.matches("ar-[0-9]{10,16}"))throw new IOException(L10n.s(R.string.project_id_bad));File base=new File(getFilesDir(),"surveys").getCanonicalFile(),folder=new File(base,id).getCanonicalFile();if(!folder.getParentFile().equals(base))throw new IOException(L10n.s(R.string.project_path_bad));return folder;}
    private void loadSurveys(){if(!pageReady)return;new Thread(()->{try{File[] dirs=new File(getFilesDir(),"surveys").listFiles(File::isDirectory);if(dirs==null)return;Arrays.sort(dirs,Comparator.comparing(File::getName));JSONArray reports=new JSONArray();for(int i=Math.max(0,dirs.length-20);i<dirs.length;i++){File f=new File(dirs[i],"report.json");if(f.exists()&&f.length()<4000000)reports.put(new JSONObject(new String(java.nio.file.Files.readAllBytes(f.toPath()),"UTF-8")));}handler.post(()->{if(pageReady&&web!=null)web.evaluateJavascript("window.onSurveyHistory && window.onSurveyHistory("+reports+")",null);});}catch(Exception e){handler.post(()->error(L10n.s(R.string.survey_history_failed)));}},"survey-history").start();}
    private void exportSurveyZip(String id,Uri uri){new Thread(()->{try{File folder=surveyFolder(id);File report=new File(folder,"report.json");if(!report.exists())throw new IOException(L10n.s(R.string.project_missing));try(OutputStream raw=getContentResolver().openOutputStream(uri)){if(raw==null)throw new IOException(L10n.s(R.string.output_not_open));try(java.util.zip.ZipOutputStream zip=new java.util.zip.ZipOutputStream(raw)){File[] files=folder.listFiles(f->f.getName().equals("report.json")||f.getName().matches("photo-[0-9]+\\.jpg"));if(files==null)throw new IOException(L10n.s(R.string.project_empty));for(File f:files){if(!f.getCanonicalFile().getParentFile().equals(folder))throw new IOException(L10n.s(R.string.file_path_bad));zip.putNextEntry(new java.util.zip.ZipEntry(f.getName()));java.nio.file.Files.copy(f.toPath(),zip);zip.closeEntry();}}}handler.post(()->error(L10n.s(R.string.zip_saved)));}catch(Exception e){handler.post(()->error(L10n.s(R.string.zip_failed,String.valueOf(e.getMessage()))));}},"survey-export").start();}

    private void scan(){
        if(!finePermission()){publish();requestScanPermissions();return;}
        if(!wifi.isWifiEnabled()||!locationEnabled()){publish();return;}
        // No cooldown of the app's own: every press asks Android at once. Android may still refuse (its own limit is
        // four scans in two minutes in the foreground); the last results stay on screen with their age and a short note says so.
        boolean refused=false;
        try{
            // A refused request while an earlier scan is still out leaves that scan running: its results (or its
            // timeout) end it. Only a refusal with nothing in flight returns to ready with the note.
            if(wifi.startScan()){scanning=true;scanState="scanning";message=()->"";handler.removeCallbacks(scanTimeout);handler.postDelayed(scanTimeout,18000);}
            else if(!scanning){refused=true;scanState="ready";message=()->"";}
        }catch(SecurityException e){scanState="failed";message=()->L10n.s(R.string.location_settings);}
        publish();
        if(refused)error(L10n.s(R.string.scan_no_new));
    }
    private void requestScanPermissions(){
        ArrayList<String> permissions=new ArrayList<>();
        if(!finePermission()){permissions.add(Manifest.permission.ACCESS_COARSE_LOCATION);permissions.add(Manifest.permission.ACCESS_FINE_LOCATION);}
        if(Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.NEARBY_WIFI_DEVICES)!=PackageManager.PERMISSION_GRANTED)permissions.add(Manifest.permission.NEARBY_WIFI_DEVICES);
        if(!permissions.isEmpty())requestPermissions(permissions.toArray(new String[0]),10);
        else scan();
    }
    @Override public void onRequestPermissionsResult(int request,String[] permissions,int[] results){
        super.onRequestPermissionsResult(request,permissions,results);
        attachNetworkCallback();
        if(finePermission())scan();else{publish();error(L10n.s(R.string.location_needed));}
    }
    private static int width(int w){switch(w){case 0:return 20;case 1:return 40;case 2:return 80;case 3:return 160;case 4:return 8080;case 5:return 320;default:return 0;}}
    private static String clean(String s){
        if(s==null||s.equals(WifiManager.UNKNOWN_SSID)||s.equals("02:00:00:00:00:00"))return "";
        if(s.startsWith("\"")&&s.endsWith("\"")&&s.length()>=2)return s.substring(1,s.length()-1);
        return s;
    }
    private void publish(){
        if(!visible||!pageReady||web==null)return;
        try{
            boolean permission=finePermission(),enabled=wifi.isWifiEnabled(),loc=locationEnabled();
            JSONObject root=new JSONObject();root.put("permission",permission);root.put("locationEnabled",loc);root.put("wifiEnabled",enabled);
            root.put("scanState",scanState);root.put("message",message.get());root.put("sampleTime",System.currentTimeMillis());
            if(permission&&enabled&&loc){
                try{cache=wifi.getScanResults();}catch(SecurityException e){cache=new ArrayList<>();root.put("permission",false);}
            }else cache=new ArrayList<>();
            JSONArray networks=new JSONArray();long nowUs=SystemClock.elapsedRealtime()*1000;
            for(ScanResult r:cache){
                if(r.BSSID==null)continue;
                JSONObject item=new JSONObject();item.put("ssid",r.SSID);item.put("bssid",r.BSSID);item.put("rssi",r.level);
                item.put("frequency",r.frequency);item.put("width",width(r.channelWidth));item.put("center0",r.centerFreq0);item.put("center1",r.centerFreq1);
                item.put("capabilities",r.capabilities);item.put("ageMs",r.timestamp>0?Math.max(0,(nowUs-r.timestamp)/1000):Long.MAX_VALUE);
                item.put("standard",Build.VERSION.SDK_INT>=30?r.getWifiStandard():0);
                JSONObject extra=radio.scan(r);Iterator<String> keys=extra.keys();while(keys.hasNext()){String key=keys.next();item.put(key,extra.get(key));}
                networks.put(item);
            }
            root.put("networks",networks);
            JSONObject current=new JSONObject();
            Network wifiNetwork=connectedWifi();
            boolean connected=enabled && wifiNetwork!=null;
            current.put("connected",connected);
            if(connected){
                WifiInfo info=null;
                try{info=wifi.getConnectionInfo();}catch(SecurityException ignored){}
                WifiInfo fromCallback=wifiNetwork.equals(callbackNetwork)?callbackInfo:null;
                if(info==null || (info.getSupplicantState()!=SupplicantState.COMPLETED && fromCallback!=null))info=fromCallback;
                WifiInfo identity=info;
                if(fromCallback!=null && (identity==null || clean(identity.getSSID()).isEmpty()))identity=fromCallback;
                if(identity!=null){
                    current.put("ssid",clean(identity.getSSID()));current.put("bssid",clean(identity.getBSSID()));
                    try{radio.connection(current,identity);}catch(Exception ignored){}
                }
                if(info!=null){
                    int rssi=info.getRssi();if(rssi>=-110&&rssi<=-10)current.put("rssi",rssi);
                    int frequency=info.getFrequency();if(frequency>0)current.put("frequency",frequency);
                    int speed=info.getLinkSpeed();if(speed>0)current.put("linkSpeed",speed);
                    if(Build.VERSION.SDK_INT>=29){current.put("rxSpeed",info.getRxLinkSpeedMbps());current.put("txSpeed",info.getTxLinkSpeedMbps());}
                    current.put("standard",Build.VERSION.SDK_INT>=30?info.getWifiStandard():0);
                }
                NetworkCapabilities caps=connectivity.getNetworkCapabilities(wifiNetwork);
                current.put("validated",caps!=null&&caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED));
                LinkProperties links=connectivity.getLinkProperties(wifiNetwork);
                if(links!=null){
                    for(LinkAddress a:links.getLinkAddresses())if(a.getAddress() instanceof Inet4Address){current.put("ip",a.getAddress().getHostAddress());break;}
                    for(RouteInfo r:links.getRoutes())if(r.isDefaultRoute()&&r.getGateway() instanceof Inet4Address){current.put("gateway",r.getGateway().getHostAddress());break;}
                    JSONArray dns=new JSONArray();for(java.net.InetAddress a:links.getDnsServers())dns.put(a.getHostAddress());current.put("dns",dns);
                }
            }
            root.put("connection",current);
            web.evaluateJavascript("window.onNativeData && window.onNativeData("+root.toString()+")",null);
        }catch(Exception e){error(L10n.s(R.string.read_incomplete));}
    }
    private void error(String message){if(pageReady)web.evaluateJavascript("window.onNativeError && window.onNativeError("+JSONObject.quote(message)+")",null);}
    private void openSettings(String action){
        Intent i;
        if(action.equals("wifi-settings"))i=new Intent(Settings.ACTION_WIFI_SETTINGS);
        else if(action.equals("location-settings"))i=new Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS);
        else if(action.equals("app-settings"))i=new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,Uri.parse("package:"+getPackageName()));
        else return;
        try{startActivity(i);}catch(ActivityNotFoundException e){error(L10n.s(R.string.no_settings_entry));}
    }
    public final class Bridge {
        @JavascriptInterface public boolean isSystemDark(){return systemDark();}
        /** The device's language list; the page resolves "follow system" from it, not from the WebView's own locale. */
        @JavascriptInterface public String systemLanguages(){return L10n.systemLanguages();}
        /** The page's language choice ("system" or a language code), used for text the native side shows or sends. */
        @JavascriptInterface public void applyLanguage(String value){
            if(!L10n.valid(value))return;
            handler.post(()->{if(!value.equals(L10n.choice())&&L10n.setChoice(value)&&pageReady)publish();});
        }
        @JavascriptInterface public void applyAppearance(String mode){
            if(!Arrays.asList("system","light","dark").contains(mode))return;
            handler.post(()->{getPreferences(MODE_PRIVATE).edit().putString("appearance-mode",mode).apply();applyAppearanceBars();});
        }
        @JavascriptInterface public void pickPlanImage(){handler.post(()->{if(!visible||professional.isRunning()||suite.isRunning()||roaming.isRunning()){error(L10n.s(R.string.stop_test_first));return;}Intent i=new Intent(Intent.ACTION_OPEN_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("image/*");i.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/jpeg","image/png"});try{startActivityForResult(i,738);}catch(ActivityNotFoundException err){error(L10n.s(R.string.no_image_picker));}});}
        @JavascriptInterface public void exportFieldReport(String text){if(text==null||text.length()>10000000)return;handler.post(()->{pendingFieldReport=text;Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("text/html");i.putExtra(Intent.EXTRA_TITLE,L10n.s(R.string.file_field_report)+System.currentTimeMillis()+".html");try{startActivityForResult(i,739);}catch(ActivityNotFoundException err){pendingFieldReport=null;error(L10n.s(R.string.no_save_entry));}});}
        @JavascriptInterface public void signalTone(int rssi){handler.post(()->{long now=SystemClock.elapsedRealtime();if(!visible||rssi<-110||rssi>-10||now-lastTone<2500)return;lastTone=now;try{if(signalTone==null)signalTone=new android.media.ToneGenerator(android.media.AudioManager.STREAM_MUSIC,25);signalTone.startTone(rssi>=-60?android.media.ToneGenerator.TONE_PROP_ACK:rssi>=-80?android.media.ToneGenerator.TONE_PROP_BEEP:android.media.ToneGenerator.TONE_PROP_NACK,80);}catch(RuntimeException ignored){}});}
        @JavascriptInterface public void openSurvey(String project){handler.post(()->{if(!visible||professional.isRunning()||suite.isRunning()||roaming.isRunning()){error(L10n.s(R.string.stop_current_test));return;}if(!finePermission()){requestScanPermissions();return;}Intent i=new Intent(MainActivity.this,SurveyActivity.class);i.putExtra("project",project==null?L10n.s(R.string.default_project):project.substring(0,Math.min(60,project.length())));startActivityForResult(i,736);});}
        @JavascriptInterface public void exportSurvey(String id){handler.post(()->{try{File f=surveyFolder(id);if(!new File(f,"report.json").exists())throw new IOException(L10n.s(R.string.project_missing));pendingSurveyExportId=id;Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("application/zip");i.putExtra(Intent.EXTRA_TITLE,L10n.s(R.string.file_survey)+id+".zip");startActivityForResult(i,737);}catch(Exception e){pendingSurveyExportId=null;error(L10n.s(R.string.survey_export_not_started,String.valueOf(e.getMessage())));}});}
        @JavascriptInterface public void exportCSV(String text){if(text==null||text.length()>10000000)return;handler.post(()->{pendingProjectExport=text;Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("text/csv");i.putExtra(Intent.EXTRA_TITLE,L10n.s(R.string.file_report)+System.currentTimeMillis()+".csv");try{startActivityForResult(i,735);}catch(ActivityNotFoundException err){pendingProjectExport=null;error(L10n.s(R.string.no_save_entry));}});}
        @JavascriptInterface public void exportProject(String text){if(text==null||text.length()>10000000)return;handler.post(()->{pendingProjectExport=text;Intent i=new Intent(Intent.ACTION_CREATE_DOCUMENT);i.addCategory(Intent.CATEGORY_OPENABLE);i.setType("application/json");i.putExtra(Intent.EXTRA_TITLE,L10n.s(R.string.file_project)+System.currentTimeMillis()+".json");try{startActivityForResult(i,735);}catch(ActivityNotFoundException e){pendingProjectExport=null;error(L10n.s(R.string.no_save_entry));}});}
        @JavascriptInterface public void runProfessional(String config){handler.post(()->{try{if(!visible)throw new IllegalStateException(L10n.s(R.string.start_in_foreground));if(suite.isRunning())throw new IllegalStateException(L10n.s(R.string.stop_pro_first));if(roaming.isRunning())throw new IllegalStateException(L10n.s(R.string.stop_roam_first));professional.start(config);}catch(Exception e){error(e.getMessage());if(pageReady)web.evaluateJavascript("window.onProFailed && window.onProFailed()",null);}});}
        @JavascriptInterface public void openCameraReview(){handler.post(()->{if(visible&&!professional.isRunning()&&!suite.isRunning()&&!roaming.isRunning())startActivity(new Intent(MainActivity.this,CameraReviewActivity.class));else error(L10n.s(R.string.stop_current_test));});}
        @JavascriptInterface public void startSuite(String config){handler.post(()->{try{if(!visible||professional.isRunning()||suite.isRunning()||roaming.isRunning())throw new IllegalStateException(L10n.s(R.string.stop_others_foreground));suite.start(config);}catch(Exception e){error(e.getMessage());if(pageReady)web.evaluateJavascript("window.onSuiteFailed && window.onSuiteFailed()",null);}});}
        @JavascriptInterface public void stopSuite(){handler.post(()->suite.stop(L10n.s(R.string.stopped_by_hand)));}
        @JavascriptInterface public void stopProfessional(){handler.post(()->professional.stop(L10n.s(R.string.stopped_by_hand)));}
        @JavascriptInterface public void sendTerminal(String line){professional.sendTerminal(line);}
        @JavascriptInterface public void lookupMac(String value){handler.post(()->{try{String hex=value==null?"":value.replace(":","").replace("-","").replace(".","");if(!hex.matches("[0-9a-fA-F]{12}"))throw new IllegalArgumentException(L10n.s(R.string.mac_full));StringBuilder mac=new StringBuilder();for(int i=0;i<12;i+=2){if(i>0)mac.append(':');mac.append(hex.substring(i,i+2));}JSONObject result=new JSONObject();result.put("mac",mac.toString());radio.identity(result,mac.toString());if(pageReady)web.evaluateJavascript("window.onMacResult && window.onMacResult("+result.toString()+")",null);}catch(Exception e){error(L10n.s(R.string.mac_format));}});}
        @JavascriptInterface public void startRoaming(String target,int interval){handler.post(()->{
            if(!visible){if(pageReady)web.evaluateJavascript("window.onRoamStartFailed && window.onRoamStartFailed()",null);return;}
            try{if(suite.isRunning())throw new IllegalStateException(L10n.s(R.string.stop_pro_first));if(professional.isRunning())throw new IllegalStateException(L10n.s(R.string.stop_pro_tool_first));if(!finePermission()||!locationEnabled())throw new IllegalStateException(L10n.s(R.string.location_for_test));roaming.start(target,interval);getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);}
            catch(Exception e){error(e.getMessage()==null?L10n.s(R.string.roam_start_failed):e.getMessage());if(pageReady)web.evaluateJavascript("window.onRoamStartFailed && window.onRoamStartFailed()",null);}
        });}
        @JavascriptInterface public void stopRoaming(){handler.post(()->roaming.stop(L10n.s(R.string.stopped_by_hand)));}
        @JavascriptInterface public void refresh(){handler.post(()->publish());}
        @JavascriptInterface public void scan(){handler.post(()->MainActivity.this.scan());}
        @JavascriptInterface public void requestPermissions(){handler.post(()->requestScanPermissions());}
        @JavascriptInterface public void openSettings(String action){handler.post(()->MainActivity.this.openSettings(action));}
        @JavascriptInterface public void minimize(){handler.post(()->moveTaskToBack(true));}
        @JavascriptInterface public void share(String report){handler.post(()->{
            if(report==null||report.length()>100000)return;
            Intent i=new Intent(Intent.ACTION_SEND);i.setType("text/plain");i.putExtra(Intent.EXTRA_SUBJECT,L10n.s(R.string.share_subject));i.putExtra(Intent.EXTRA_TEXT,report);
            try{startActivity(Intent.createChooser(i,L10n.s(R.string.share_chooser)));}catch(ActivityNotFoundException e){error(L10n.s(R.string.no_text_app));}
        });}
    }
}
