package com.adamabdelrahhman.studydesk;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Registered before the bridge starts so the page can see
        // Capacitor.Plugins.GoogleSignInNative as soon as it loads.
        registerPlugin(GoogleSignInNativePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
