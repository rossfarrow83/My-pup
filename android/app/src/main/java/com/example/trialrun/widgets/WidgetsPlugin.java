package com.example.trialrun.widgets;

import android.content.Context;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The app's own Capacitor plugin for the home-screen widgets (widgets flag; docs/widgets.md), registered in
 * MainActivity. The web app calls it only with the flag on (www/js/app/features/widgets/index.js):
 *   publish({ json })  keeps the widget state on this phone and redraws the widgets
 *   clear()            forgets it (signing out, "Show my puppy on the widget" unticked, starting again)
 *   info()             { widgets: true, liveActivities: false }: Live Activities are iPhone only
 * Nothing here uses the network.
 */
@CapacitorPlugin(name = "TrialRunWidgets")
public class WidgetsPlugin extends Plugin {

    @PluginMethod
    public void publish(PluginCall call) {
        String json = call.getString("json");
        if (!WidgetState.valid(json)) {
            call.reject("invalid widget state");
            return;
        }
        Context context = getContext();
        WidgetState.save(context, json);
        TrialRunWidget.enableAll(context);
        TrialRunWidget.updateAll(context);
        call.resolve();
    }

    @PluginMethod
    public void clear(PluginCall call) {
        Context context = getContext();
        WidgetState.clear(context);
        TrialRunWidget.updateAll(context);
        call.resolve();
    }

    @PluginMethod
    public void info(PluginCall call) {
        TrialRunWidget.enableAll(getContext());
        JSObject result = new JSObject();
        result.put("widgets", true);
        result.put("liveActivities", false);
        call.resolve(result);
    }
}
