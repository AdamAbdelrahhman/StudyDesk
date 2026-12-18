package com.adamabdelrahhman.studydesk;

import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.util.Log;
import android.view.ViewGroup;
import android.webkit.WebView;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final String INSET_TAG = "StudyDeskInsets";
    private static final String PROBE_TAG = "StudyDeskProbe";

    private boolean viewportProbe = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Registered before the bridge starts so the page can see
        // Capacitor.Plugins.GoogleSignInNative as soon as it loads.
        registerPlugin(GoogleSignInNativePlugin.class);
        // Owns the lesson-reminder notification channel, so the chosen sound is
        // the sound Android actually stores for that channel.
        registerPlugin(LessonChannelPlugin.class);
        super.onCreate(savedInstanceState);
        runChannelSelfTest(getIntent());
        viewportProbe = getIntent() != null && getIntent().getBooleanExtra("studydesk_viewport_probe", false);
        resizeForKeyboard();
        if (viewportProbe) startViewportProbe();
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        runChannelSelfTest(intent);
    }

    /**
     * Keeps the keyboard from covering the page.
     *
     * The page puts its dialogs inside the visual viewport, so the WebView has to
     * shrink when the keyboard opens. Two things stop that from happening by
     * itself: on Android 15 and up (targetSdk 35, or
     * android.adjustMarginsForEdgeToEdge in capacitor.config.json) the window is
     * edge-to-edge, so the system no longer resizes it for the keyboard; and
     * Capacitor's own edge-to-edge handler only applies the status bar, cutout
     * and navigation bar insets, never the keyboard's.
     *
     * This replaces that handler: the bars keep their margins, and the bottom
     * margin grows to the keyboard's height while it is open, which is what
     * adjustResize does on the devices where the window still fits the system
     * bars. On those older devices the insets arrive empty here, so the two
     * paths never add up.
     */
    private void resizeForKeyboard() {
        final WebView web = bridge == null ? null : bridge.getWebView();
        if (web == null) return;
        ViewCompat.setOnApplyWindowInsetsListener(web, (view, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
            int bottom = Math.max(ime.bottom, bars.bottom);
            ViewGroup.MarginLayoutParams lp = (ViewGroup.MarginLayoutParams) view.getLayoutParams();
            if (lp.leftMargin == bars.left && lp.topMargin == bars.top
                && lp.rightMargin == bars.right && lp.bottomMargin == bottom) {
                return WindowInsetsCompat.CONSUMED;
            }
            lp.leftMargin = bars.left;
            lp.topMargin = bars.top;
            lp.rightMargin = bars.right;
            lp.bottomMargin = bottom;
            view.setLayoutParams(lp);
            final int imeBottom = ime.bottom;
            final int barsBottom = bars.bottom;
            view.post(() -> {
                Log.d(INSET_TAG, "ime=" + imeBottom + " bars.bottom=" + barsBottom
                    + " webHeight=" + view.getHeight());
                if (viewportProbe) snapshot("insets");
            });
            return WindowInsetsCompat.CONSUMED;
        });
        web.requestApplyInsets();
    }

    /**
     * Debug only, started with
     * adb shell am start -n <pkg>/.MainActivity --ez studydesk_viewport_probe true
     *
     * Logs what the page itself sees, so a run can show whether the keyboard
     * reaches the web layer at all. Inert unless that extra is passed.
     */
    private void startViewportProbe() {
        final WebView web = bridge == null ? null : bridge.getWebView();
        if (web == null) return;
        final int[] attempts = {0};
        final Runnable[] install = new Runnable[1];
        install[0] = () -> {
            attempts[0]++;
            web.evaluateJavascript(
                "(function(){"
                    + "if(window.__sdViewportProbe) return 'already';"
                    + "window.__sdViewportProbe=true;"
                    + "window.__sdSnap=function(tag){"
                    + "var vv=window.visualViewport;"
                    + "console.log('SDPROBE '+tag+' innerHeight='+Math.round(window.innerHeight)"
                    + "+' vvHeight='+(vv?Math.round(vv.height):'none')"
                    + "+' vvTop='+(vv?Math.round(vv.offsetTop):'none')"
                    + "+' docHeight='+Math.round(document.documentElement.clientHeight));};"
                    + "if(window.visualViewport){window.visualViewport.addEventListener('resize',function(){window.__sdSnap('vv-resize');});}"
                    + "window.addEventListener('resize',function(){window.__sdSnap('window-resize');});"
                    + "document.addEventListener('focusin',function(e){"
                    + "var t=e.target||{};window.__sdSnap('focusin '+(t.id||t.tagName||'?'));});"
                    + "window.__sdSnap('installed');"
                    + "return 'installed';})()",
                value -> Log.d(PROBE_TAG, "install " + value));
            if (attempts[0] < 15) web.postDelayed(install[0], 3000);
        };
        web.postDelayed(install[0], 4000);
    }

    private void snapshot(String tag) {
        WebView web = bridge == null ? null : bridge.getWebView();
        if (web == null) return;
        web.evaluateJavascript("window.__sdSnap && window.__sdSnap('" + tag + "');'ok'", null);
    }

    /**
     * Runs the channel code for every sound and posts a notification on each,
     * so a device (or an emulator) can show what Android really stored. Started
     * with: adb shell am start -n <pkg>/.MainActivity --ez studydesk_channel_selftest true
     */
    private void runChannelSelfTest(Intent intent) {
        if (intent == null || !intent.getBooleanExtra("studydesk_channel_selftest", false)) return;
        final Context context = getApplicationContext();
        new Thread(new Runnable() {
            @Override
            public void run() {
                try {
                    LessonChannels.selfTest(context);
                } catch (Throwable t) {
                    Log.e(LessonChannels.TAG, "selftest failed", t);
                }
            }
        }).start();
    }
}
