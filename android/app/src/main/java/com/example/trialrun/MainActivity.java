package com.example.trialrun;

import android.os.Bundle;

import com.example.trialrun.widgets.WidgetsPlugin;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // The app's own plugin for the home-screen widgets (widgets flag; docs/widgets.md). Registering it changes
        // nothing on its own: only the web app calls it, and only with the flag on.
        registerPlugin(WidgetsPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
