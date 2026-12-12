package com.example.trialrun.widgets;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONException;
import org.json.JSONObject;

/**
 * The widget state the app hands over (www/js/app/features/widgets/index.js, widgetState(); docs/widgets.md), kept in
 * this app's own SharedPreferences. It holds only the puppy's name, its mood word, the next task and its time, the
 * night shift's times and fixed wording; nothing is sent anywhere. Past its "expires" time it is ignored, so a widget
 * never shows old details for long if the app is not opened again.
 */
final class WidgetState {
    static final String PREFS = "trialrun_widgets";
    static final String KEY = "state";
    static final int MAX_CHARS = 16 * 1024;

    private WidgetState() {}

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /** Checks the JSON the app sent: version 1, an object, not too large. */
    static boolean valid(String json) {
        if (json == null || json.length() > MAX_CHARS) return false;
        try {
            return new JSONObject(json).optInt("v", 0) == 1;
        } catch (JSONException e) {
            return false;
        }
    }

    static void save(Context context, String json) {
        prefs(context).edit().putString(KEY, json).apply();
    }

    static void clear(Context context) {
        prefs(context).edit().remove(KEY).apply();
    }

    /** The state to show at now (ms), or null: nothing saved, unreadable, or expired. */
    static JSONObject load(Context context, long now) {
        String json = prefs(context).getString(KEY, null);
        if (json == null) return null;
        try {
            JSONObject state = new JSONObject(json);
            if (state.optInt("v", 0) != 1) return null;
            long expires = state.optLong("expires", 0L);
            if (expires > 0L && now > expires) return null;
            return state;
        } catch (JSONException e) {
            return null;
        }
    }

    /** A string field, or "" when it is missing or JSON null (optString would give "null"). */
    static String text(JSONObject o, String key) {
        if (o == null || !o.has(key) || o.isNull(key)) return "";
        return o.optString(key, "");
    }

    /** A time field in ms, or 0 when it is missing or JSON null. */
    static long time(JSONObject o, String key) {
        if (o == null || !o.has(key) || o.isNull(key)) return 0L;
        return o.optLong(key, 0L);
    }
}
