package com.adamabdelrahhman.studydesk;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseOptions;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Registered before the bridge starts so the page can see
        // Capacitor.Plugins.GoogleSignInNative as soon as it loads.
        registerPlugin(GoogleSignInNativePlugin.class);
        initFirebase();
        super.onCreate(savedInstanceState);
    }

    /**
     * The app has no google-services.json, so the default FirebaseApp is set up
     * here from the project's own identifiers. Push notifications need it before
     * the push plugin asks for a device token.
     */
    private void initFirebase() {
        try {
            FirebaseApp.getInstance();
            return;
        } catch (IllegalStateException notInitialised) {
            // fall through and create it
        }
        try {
            FirebaseOptions options = new FirebaseOptions.Builder()
                .setApplicationId("1:595077101013:android:7ad3321595ad710740395c")
                .setProjectId("studydesk-f1462")
                .setGcmSenderId("595077101013")
                .setStorageBucket("studydesk-f1462.firebasestorage.app")
                .setApiKey("AIzaSyDwgFd9q0Z0JN_ZgD2Bs1j18X3_I1pK6hI")
                .build();
            FirebaseApp.initializeApp(this, options);
        } catch (Throwable ignored) {
            // The app still works; only reminders would be missing.
        }
    }
}
