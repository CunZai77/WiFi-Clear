package cn.wificlear.app;

import android.app.Activity;
import android.graphics.Color;
import android.os.Build;
import android.view.DisplayCutout;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;

/**
 * Edge-to-edge windows on API 26 and up: content draws behind transparent status and navigation bars (no system
 * scrim) and into the display cutout on the short edges; each screen then places its own content with the insets.
 * Both methods may be called before setContentView: they go through getDecorView(), which installs the decor.
 * Window.getInsetsController() must not be used here: PhoneWindow returns mDecor.getWindowInsetsController() and
 * throws a NullPointerException while the decor is not installed yet (AOSP android11 to android14).
 */
final class EdgeToEdge {
    private EdgeToEdge(){}

    /** Draw behind both bars and the cutout. */
    @SuppressWarnings("deprecation")
    static void enable(Activity a){
        Window w=a.getWindow();
        View decor=w.getDecorView();
        w.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS|WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION);
        w.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        w.setStatusBarColor(Color.TRANSPARENT);
        w.setNavigationBarColor(Color.TRANSPARENT);
        if(Build.VERSION.SDK_INT>=29){w.setStatusBarContrastEnforced(false);w.setNavigationBarContrastEnforced(false);}
        if(Build.VERSION.SDK_INT>=28){WindowManager.LayoutParams lp=w.getAttributes();lp.layoutInDisplayCutoutMode=WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;w.setAttributes(lp);}
        if(Build.VERSION.SDK_INT>=30)w.setDecorFitsSystemWindows(false);
        else decor.setSystemUiVisibility(decor.getSystemUiVisibility()|View.SYSTEM_UI_FLAG_LAYOUT_STABLE|View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN|View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
    }

    /** Dark icons on both bars for a light page, light icons for a dark one. */
    @SuppressWarnings("deprecation")
    static void lightBars(Activity a,boolean light){
        View decor=a.getWindow().getDecorView();
        if(Build.VERSION.SDK_INT>=30){
            // Before the decor is attached this is its pending controller, applied when it attaches.
            WindowInsetsController c=decor.getWindowInsetsController();
            if(c!=null){int mask=WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS|WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;c.setSystemBarsAppearance(light?mask:0,mask);}
        }else{
            int mask=View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR|View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR,f=decor.getSystemUiVisibility();
            decor.setSystemUiVisibility(light?(f|mask):(f&~mask));
        }
    }

    /**
     * System bars plus cutout, in pixels: {left, top, right, bottom, ime}. ime is the keyboard's height when it is open
     * (the window is no longer resized for it), else 0.
     */
    @SuppressWarnings("deprecation")
    static int[] insets(WindowInsets in){
        int l,t,r,b,ime=0;
        if(Build.VERSION.SDK_INT>=30){
            android.graphics.Insets i=in.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout());
            l=i.left;t=i.top;r=i.right;b=i.bottom;
            if(in.isVisible(WindowInsets.Type.ime()))ime=in.getInsets(WindowInsets.Type.ime()).bottom;
        }else{
            // Below API 30 the system window inset includes the keyboard; the stable inset never does.
            l=in.getSystemWindowInsetLeft();t=in.getSystemWindowInsetTop();r=in.getSystemWindowInsetRight();
            int stable=in.getStableInsetBottom(),sys=in.getSystemWindowInsetBottom();
            b=Math.min(sys,stable);
            if(sys>stable+(stable>0?stable:100))ime=sys;
            if(Build.VERSION.SDK_INT>=28){DisplayCutout c=in.getDisplayCutout();if(c!=null){l=Math.max(l,c.getSafeInsetLeft());t=Math.max(t,c.getSafeInsetTop());r=Math.max(r,c.getSafeInsetRight());b=Math.max(b,c.getSafeInsetBottom());}}
        }
        return new int[]{l,t,r,b,ime};
    }
}
