package com.getcapacitor.myapp;

import android.content.Intent;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.webkit.WebView;

import androidx.lifecycle.Lifecycle;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import com.adamabdelrahhman.studydesk.MainActivity;

import org.json.JSONTokener;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

@RunWith(AndroidJUnit4.class)
public final class BuildUpdateCheckTest {

    private static final String BASE_URL = "https://adamabdelrahhman.github.io/StudyDesk/";
    private static final String TEST_FIELD_ID = "__sd_build_check_test_field";
    private static final String EXTRA_BUILD_CHECK_TEST_MODE = "studydesk_build_check_test_mode";
    private static final String EXTRA_BUILD_CHECK_TEST_ENABLED = "studydesk_build_check_test_enabled";

    @Test
    public void resumeDefersWhileAFormFieldIsFocusedThenReloadsFreshBuild() throws Exception {
        Intent launchIntent = new Intent(
            InstrumentationRegistry.getInstrumentation().getTargetContext(), MainActivity.class);
        launchIntent.putExtra(EXTRA_BUILD_CHECK_TEST_MODE, true);
        launchIntent.putExtra(EXTRA_BUILD_CHECK_TEST_ENABLED, false);

        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(launchIntent)) {
            AtomicReference<WebView> webViewRef = new AtomicReference<>();
            scenario.onActivity(activity -> {
                try {
                    webViewRef.set(webView(activity));
                } catch (Exception e) {
                    throw new AssertionError("Could not get the app WebView", e);
                }
            });
            WebView web = webViewRef.get();
            assertNotNull("MainActivity did not create its WebView", web);
            waitForPage(web);

            String initialUrl = currentUrl(web);
            String liveBuild = evaluate(web, "window.SD_BUILD || ''");
            assertNotNull("The loaded page has no build marker", liveBuild);
            assertFalse("The loaded page build marker is empty", liveBuild.isEmpty());

            clearLogcat();
            String staleBuild = "stale-ci-" + System.currentTimeMillis();
            String prepareForm = "(function(){"
                + "var stale=" + JSONObject.quote(staleBuild) + ";"
                + "window.SD_BUILD=stale;"
                + "var f=document.getElementById(" + JSONObject.quote(TEST_FIELD_ID) + ");"
                + "if(!f){f=document.createElement('input');f.id=" + JSONObject.quote(TEST_FIELD_ID) + ";"
                + "f.type='text';f.readOnly=true;f.setAttribute('inputmode','none');"
                + "f.style.cssText='position:fixed;left:4px;top:4px;width:32px;height:24px;opacity:1;z-index:2147483647';"
                + "document.body.appendChild(f);}"
                + "f.focus();"
                + "return window.SD_BUILD+'|'+(document.activeElement===f?'focused':'not-focused');"
                + "})()";
            assertEquals(staleBuild + "|focused", evaluate(web, prepareForm));

            scenario.onActivity(activity -> activity.getIntent().putExtra(
                EXTRA_BUILD_CHECK_TEST_ENABLED, true));
            resume(scenario);

            String deferLog = "New page available; reload deferred while a form or dialog is open";
            String logs = waitForLog(deferLog, 30);
            assertTrue("The app did not record the deferral branch", logs.contains(deferLog));
            assertEquals("The page reloaded while the form field was focused", initialUrl, currentUrl(web));
            assertEquals(staleBuild, evaluate(web, "window.SD_BUILD || ''"));
            assertEquals("focused", evaluate(web,
                "document.activeElement && document.activeElement.id === "
                    + JSONObject.quote(TEST_FIELD_ID) + " ? 'focused' : 'not-focused'"));

            String closeForm = "(function(){"
                + "var f=document.getElementById(" + JSONObject.quote(TEST_FIELD_ID) + ");"
                + "if(f)f.remove();"
                + "document.body.focus();"
                + "return document.activeElement && document.activeElement.id === "
                + JSONObject.quote(TEST_FIELD_ID) + " ? 'focused' : 'closed';"
                + "})()";
            assertEquals("closed", evaluate(web, closeForm));

            resume(scenario);
            String reloadLog = "Page version differs; loading the fresh version";
            logs = waitForLog(reloadLog, 30);
            assertTrue("The app did not record the reload branch", logs.contains(reloadLog));

            String refreshedBuild = waitForFreshPage(web, staleBuild, 45);
            String refreshedUrl = currentUrl(web);
            String urlBuild = Uri.parse(refreshedUrl).getQueryParameter("v");
            assertTrue("Resume did not add a cache-busting build marker to the URL",
                urlBuild != null && !urlBuild.isEmpty());
            assertEquals("The fresh URL marker and page marker disagree", urlBuild, refreshedBuild);
            assertFalse("The deliberately stale marker survived the reload", staleBuild.equals(refreshedBuild));
            assertTrue("Reload left the StudyDesk page", refreshedUrl.startsWith(BASE_URL));
        }
    }

    private static void resume(ActivityScenario<MainActivity> scenario) {
        scenario.moveToState(Lifecycle.State.CREATED);
        scenario.moveToState(Lifecycle.State.RESUMED);
    }

    private static void waitForPage(WebView web) throws Exception {
        long deadline = System.currentTimeMillis() + TimeUnit.SECONDS.toMillis(75);
        String url = "";
        String build = "";
        while (System.currentTimeMillis() < deadline) {
            url = currentUrl(web);
            build = evaluate(web, "window.SD_BUILD || ''");
            if (url != null && url.startsWith(BASE_URL) && build != null && !build.isEmpty()) return;
            Thread.sleep(300);
        }
        throw new AssertionError("StudyDesk page did not load a build marker. URL=" + url + ", build=" + build);
    }

    private static String waitForFreshPage(WebView web, String staleBuild, int timeoutSeconds) throws Exception {
        long deadline = System.currentTimeMillis() + TimeUnit.SECONDS.toMillis(timeoutSeconds);
        String url = "";
        String build = "";
        while (System.currentTimeMillis() < deadline) {
            url = currentUrl(web);
            build = evaluate(web, "window.SD_BUILD || ''");
            String urlBuild = Uri.parse(url == null ? "" : url).getQueryParameter("v");
            if (url != null && url.startsWith(BASE_URL) && urlBuild != null && !urlBuild.isEmpty()
                && build != null && !build.isEmpty() && !staleBuild.equals(build)) {
                return build;
            }
            Thread.sleep(300);
        }
        throw new AssertionError("Resume did not load a fresh page. URL=" + url + ", build=" + build);
    }

    private static String currentUrl(WebView web) throws Exception {
        AtomicReference<String> url = new AtomicReference<>();
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> url.set(web.getUrl()));
        return url.get();
    }

    private static String evaluate(WebView web, String script) throws Exception {
        CountDownLatch ready = new CountDownLatch(1);
        AtomicReference<String> result = new AtomicReference<>();
        InstrumentationRegistry.getInstrumentation().runOnMainSync(
            () -> web.evaluateJavascript(script, value -> {
                result.set(value);
                ready.countDown();
            }));
        assertTrue("Timed out waiting for WebView JavaScript", ready.await(15, TimeUnit.SECONDS));
        Object decoded = new JSONTokener(result.get()).nextValue();
        return decoded == null ? null : decoded.toString();
    }

    private static WebView webView(MainActivity activity) throws Exception {
        Field bridgeField = activity.getClass().getSuperclass().getDeclaredField("bridge");
        bridgeField.setAccessible(true);
        Object bridge = bridgeField.get(activity);
        if (bridge == null) return null;
        Method getWebView = bridge.getClass().getMethod("getWebView");
        return (WebView) getWebView.invoke(bridge);
    }

    private static void clearLogcat() throws Exception {
        runShell("logcat -c");
    }

    private static String waitForLog(String expected, int timeoutSeconds) throws Exception {
        long deadline = System.currentTimeMillis() + TimeUnit.SECONDS.toMillis(timeoutSeconds);
        String logs = "";
        while (System.currentTimeMillis() < deadline) {
            logs = runShell("logcat -d -s StudyDeskBuild:I");
            if (logs.contains(expected)) return logs;
            Thread.sleep(250);
        }
        throw new AssertionError("Timed out waiting for log: " + expected + "\n" + logs);
    }

    private static String runShell(String command) throws Exception {
        ParcelFileDescriptor descriptor = InstrumentationRegistry.getInstrumentation()
            .getUiAutomation().executeShellCommand(command);
        try (FileInputStream input = new FileInputStream(descriptor.getFileDescriptor());
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            return output.toString(StandardCharsets.UTF_8.name());
        } finally {
            descriptor.close();
        }
    }
}
