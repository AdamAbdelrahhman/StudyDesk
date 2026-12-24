package com.adamabdelrahhman.studydesk;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.ViewGroup;
import android.webkit.WebView;

import org.json.JSONTokener;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    private static final String INSET_TAG = "StudyDeskInsets";
    private static final String PROBE_TAG = "StudyDeskProbe";
    private static final String PROOF_TAG = "StudyDeskProof";
    /** Same id the focus timer uses for its end-of-session alarm. */
    private static final int FOCUS_NOTIFICATION_ID = 0x54000001;

    private boolean viewportProbe = false;
    private boolean activityResumed = false;
    private boolean buildCheckInFlight = false;
    private boolean buildReloadedThisResume = false;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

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
        runProofHooks(getIntent());
        viewportProbe = getIntent() != null && getIntent().getBooleanExtra("studydesk_viewport_probe", false);
        resizeForKeyboard();
        if (viewportProbe) startViewportProbe();
    }

    @Override
    public void onResume() {
        super.onResume();
        activityResumed = true;
        buildReloadedThisResume = false;
        final WebView web = bridge == null ? null : bridge.getWebView();
        if (web != null) web.postDelayed(() -> checkRemoteBuild(web, 0), 350);
    }

    @Override
    public void onPause() {
        activityResumed = false;
        super.onPause();
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        runChannelSelfTest(intent);
        runProofHooks(intent);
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

    private boolean isStudyDeskPage(String url) {
        if (url == null) return false;
        Uri uri = Uri.parse(url);
        return "https".equals(uri.getScheme())
            && "adamabdelrahhman.github.io".equals(uri.getHost())
            && uri.getPath() != null && uri.getPath().startsWith("/StudyDesk/");
    }

    private void checkRemoteBuild(WebView web, int attempt) {
        if (!activityResumed || web == null) return;
        String pageUrl = web.getUrl();
        if (!isStudyDeskPage(pageUrl)) {
            if (attempt < 8) web.postDelayed(() -> checkRemoteBuild(web, attempt + 1), 750);
            return;
        }
        if (buildCheckInFlight) return;
        buildCheckInFlight = true;
        new Thread(() -> {
            String remoteBuild = fetchRemoteBuild();
            mainHandler.post(() -> {
                buildCheckInFlight = false;
                if (!activityResumed || isFinishing() || remoteBuild == null) return;
                compareLoadedBuild(web, remoteBuild, 0);
            });
        }, "studydesk-build-check").start();
    }

    private String fetchRemoteBuild() {
        HttpURLConnection connection = null;
        try {
            URL url = new URL("https://adamabdelrahhman.github.io/StudyDesk/build.json?check="
                + System.currentTimeMillis());
            connection = (HttpURLConnection) url.openConnection();
            connection.setRequestMethod("GET");
            connection.setUseCaches(false);
            connection.setConnectTimeout(3000);
            connection.setReadTimeout(3000);
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestProperty("Cache-Control", "no-cache, no-store, max-age=0");
            connection.setRequestProperty("Pragma", "no-cache");
            if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) return null;
            try (InputStream input = connection.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[1024];
                int total = 0, count;
                while ((count = input.read(buffer)) != -1 && total < 4096) {
                    int take = Math.min(count, 4096 - total);
                    out.write(buffer, 0, take);
                    total += take;
                }
                String build = new org.json.JSONObject(out.toString("UTF-8")).optString("build", "");
                return build.matches("[A-Za-z0-9._-]{1,64}") ? build : null;
            }
        } catch (Exception e) {
            Log.d("StudyDeskBuild", "Build check unavailable; keeping the current page");
            return null;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private void compareLoadedBuild(WebView web, String remoteBuild, int attempt) {
        if (!activityResumed || web == null || !isStudyDeskPage(web.getUrl())) return;
        /* A new build is loaded at the first moment it costs nothing. A form
           being typed into, or a dialog that is not the focus overlay, waits.
           The focus overlay itself waits only while a session is running on a
           page that cannot survive a reload; a page that keeps the session in
           storage (window.SD_PERSISTENT_SESSION) is reloaded at once and picks
           the session back up. Without that, a phone could sit on an old build
           for a whole session - which is exactly how the closed-app timer kept
           misbehaving after it had been fixed. */
        String script = "(function(){"
            + "var b=window.SD_BUILD||'';var a=document.activeElement;"
            + "var edit=!!(a&&(/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)||a.isContentEditable));"
            + "var overlay=document.getElementById('sdFocus');"
            + "var focusOpen=!!(overlay&&overlay.classList.contains('on'));"
            + "var running=!!(window.SD&&SD.focus&&SD.focus.state&&(SD.focus.state()==='running'||SD.focus.state()==='paused'));"
            + "var modal=Array.prototype.some.call(document.querySelectorAll('[role=dialog],dialog[open],.overlay,.modal,.editor'),function(e){"
            + "var s=getComputedStyle(e),r=e.getBoundingClientRect();"
            + "return !e.hidden&&s.display!=='none'&&s.visibility!=='hidden'&&s.opacity!=='0'&&r.width>0&&r.height>0;});"
            + "var otherModal=modal&&!focusOpen;"
            + "var blockSession=focusOpen&&running&&!window.SD_PERSISTENT_SESSION;"
            + "return b+'|'+((edit||otherModal||blockSession)?'1':'0');})()";
        web.evaluateJavascript(script, value -> {
            if (!activityResumed || isFinishing()) return;
            String state = decodeJavascriptString(value);
            if (state == null || state.isEmpty()) {
                if (attempt < 20) web.postDelayed(() -> compareLoadedBuild(web, remoteBuild, attempt + 1), 500);
                return;
            }
            String[] parts = state.split("\\|", 2);
            String loadedBuild = parts.length > 0 ? parts[0] : "";
            if (loadedBuild.isEmpty()) {
                if (attempt < 20) web.postDelayed(() -> compareLoadedBuild(web, remoteBuild, attempt + 1), 500);
                return;
            }
            if (remoteBuild.equals(loadedBuild)) return;
            if (parts.length > 1 && "1".equals(parts[1])) {
                Log.i("StudyDeskBuild", "New page available; reload deferred while a form or dialog is open");
                return;
            }
            if (buildReloadedThisResume) return;
            buildReloadedThisResume = true;
            String refreshedUrl = refreshUrl(web.getUrl(), remoteBuild);
            Log.i("StudyDeskBuild", "Page version differs; loading the fresh version");
            web.evaluateJavascript("window.location.replace(" + org.json.JSONObject.quote(refreshedUrl) + ")", null);
        });
    }

    private String decodeJavascriptString(String value) {
        if (value == null || "null".equals(value)) return null;
        try {
            Object decoded = new JSONTokener(value).nextValue();
            return decoded == null ? null : decoded.toString();
        } catch (Exception e) {
            return null;
        }
    }

    private String refreshUrl(String currentUrl, String build) {
        Uri current = Uri.parse(currentUrl);
        Uri.Builder builder = current.buildUpon().clearQuery();
        for (String key : current.getQueryParameterNames()) {
            if ("v".equals(key) || "check".equals(key)) continue;
            for (String value : current.getQueryParameters(key)) builder.appendQueryParameter(key, value);
        }
        builder.appendQueryParameter("v", build);
        return builder.build().toString();
    }

    /**
     * Runs the channel code for every sound and posts a notification on each,
     * so a device (or an emulator) can show what Android really stored. Started
     * with: adb shell am start -n <pkg>/.MainActivity --ez studydesk_channel_selftest true
     */
    /**
     * Two jobs, both driven by the launch intent.
     *
     * A tap on the focus timer's end-of-session notification must land on the
     * focus screen. The LocalNotifications plugin reports that tap to the page
     * through its own listener, but only once the page is listening; when the
     * tap is what started the app the page does not exist yet, so the intent is
     * read here and the page is told as soon as it is up.
     *
     * The rest drives the CI proof that starts a session, closes the app and
     * checks the alarm. Each action is one a tap can do anyway: start a focus
     * session, add a lesson to the timetable, or read the timer's state. The
     * page keeps the answer in window.__sdProofResult and this reads it back,
     * so the proof never depends on console logging.
     */
    private void runProofHooks(Intent intent) {
        if (intent == null) return;
        String proof = intent.getStringExtra("studydesk_proof");
        boolean wantState = intent.getBooleanExtra("studydesk_proof_state", false);
        boolean fromFocusNotification = intent.getIntExtra("LocalNotificationId", Integer.MIN_VALUE) == FOCUS_NOTIFICATION_ID;
        String action = null;
        if (proof != null) {
            String[] parts = proof.split(":", 2);
            String mode = parts[0].replaceAll("[^a-z]", "");
            String minutes = parts.length > 1 ? parts[1].replaceAll("[^0-9]", "") : "1";
            if (minutes.isEmpty()) minutes = "1";
            action = "run('" + mode + "','" + minutes + "')";
        } else if (wantState) {
            action = "state()";
        } else if (fromFocusNotification) {
            action = "focus()";
        }
        if (action == null) return;
        injectProof(action);
    }

    private void injectProof(final String action) {
        final WebView web = bridge == null ? null : bridge.getWebView();
        if (web == null) return;
        Log.i(PROOF_TAG, "action " + action);
        String js = "(function(){window.__sdProofResult='';var n=0;function act(){try{"
            + "if(!window.SDProof){if(n++<120){return setTimeout(act,500);}window.__sdProofResult='no-hooks';return;}"
            + "Promise.resolve(window.SDProof." + action + ").then(function(r){"
            + "if(window.__sdProofResult===undefined||window.__sdProofResult==='')window.__sdProofResult=String(r);"
            + "},function(e){window.__sdProofResult='error:'+e;});"
            + "}catch(e){window.__sdProofResult='error:'+e;}}act();return 'injected';})()";
        /* The page loads twice on a launch: the build check reloads it a few
           seconds in. An injection before that reload dies with the page, so the
           action goes in once the page has settled. */
        web.postDelayed(() -> web.evaluateJavascript(js, value -> Log.d(PROOF_TAG, "inject " + value)), 7000);
        web.postDelayed(() -> pollProofResult(web, 0), 8000);
    }

    private void pollProofResult(final WebView web, final int attempt) {
        if (web == null || attempt > 120) {
            Log.i(PROOF_TAG, "no-result");
            return;
        }
        web.evaluateJavascript("window.__sdProofResult||''", value -> {
            String text = decodeJavascriptString(value);
            if (text == null || text.isEmpty()) {
                web.postDelayed(() -> pollProofResult(web, attempt + 1), 700);
                return;
            }
            Log.i(PROOF_TAG, "RESULT " + text);
        });
    }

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
