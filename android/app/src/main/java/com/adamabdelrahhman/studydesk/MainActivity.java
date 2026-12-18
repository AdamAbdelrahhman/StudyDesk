package com.adamabdelrahhman.studydesk;

import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.util.Log;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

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
    }

    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        runChannelSelfTest(intent);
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
