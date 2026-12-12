package com.example.trialrun.widgets;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.SystemClock;
import android.view.View;
import android.widget.RemoteViews;

import com.example.trialrun.MainActivity;
import com.example.trialrun.R;

import org.json.JSONObject;

/**
 * The home-screen widgets (widgets flag; docs/widgets.md): a small one (name, mood, next task) and a medium one (the
 * same, plus the night-shift countdown during a live trial and the "practice, not advice; phone your vet" note).
 * Tapping either opens the app. Both read what {@link WidgetsPlugin} saved; with nothing saved, or once it has
 * expired, they show the app's name only. Both receivers are disabled in the manifest, so the widgets are not offered
 * at all until the app (with the flag on) first talks to the plugin; see {@link #enableAll(Context)}.
 */
public abstract class TrialRunWidget extends AppWidgetProvider {

    protected abstract boolean medium();

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] appWidgetIds) {
        RemoteViews views = build(context, medium(), System.currentTimeMillis());
        for (int id : appWidgetIds) manager.updateAppWidget(id, views);
    }

    /** Redraws every widget of both sizes that is on the home screen. */
    static void updateAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        if (manager == null) return;
        long now = System.currentTimeMillis();
        update(context, manager, TrialRunWidgetSmall.class, false, now);
        update(context, manager, TrialRunWidgetMedium.class, true, now);
    }

    private static void update(Context context, AppWidgetManager manager, Class<?> provider, boolean medium, long now) {
        int[] ids = manager.getAppWidgetIds(new ComponentName(context, provider));
        if (ids == null || ids.length == 0) return;
        RemoteViews views = build(context, medium, now);
        for (int id : ids) manager.updateAppWidget(id, views);
    }

    /** Offers both widgets in the launcher's widget list (they are disabled in AndroidManifest.xml until then). */
    static void enableAll(Context context) {
        PackageManager pm = context.getPackageManager();
        for (Class<?> provider : new Class<?>[] { TrialRunWidgetSmall.class, TrialRunWidgetMedium.class }) {
            ComponentName name = new ComponentName(context, provider);
            if (pm.getComponentEnabledSetting(name) != PackageManager.COMPONENT_ENABLED_STATE_ENABLED) {
                pm.setComponentEnabledSetting(name, PackageManager.COMPONENT_ENABLED_STATE_ENABLED, PackageManager.DONT_KILL_APP);
            }
        }
    }

    static RemoteViews build(Context context, boolean medium, long now) {
        RemoteViews views = new RemoteViews(context.getPackageName(), medium ? R.layout.trialrun_widget_medium : R.layout.trialrun_widget_small);
        views.setOnClickPendingIntent(R.id.trw_root, openApp(context));
        JSONObject state = WidgetState.load(context, now);
        if (state == null) {
            views.setTextViewText(R.id.trw_name, context.getString(R.string.app_name));
            views.setTextViewText(R.id.trw_mood, context.getString(R.string.trw_empty));
            views.setViewVisibility(R.id.trw_next_label, View.GONE);
            views.setViewVisibility(R.id.trw_next, View.GONE);
            if (medium) {
                views.setViewVisibility(R.id.trw_night, View.GONE);
                views.setViewVisibility(R.id.trw_note, View.GONE);
            }
            return views;
        }
        JSONObject labels = state.optJSONObject("labels");
        views.setTextViewText(R.id.trw_name, WidgetState.text(state, "name"));
        views.setTextViewText(R.id.trw_mood, WidgetState.text(state, "moodText"));

        JSONObject next = state.optJSONObject("next");
        long until = WidgetState.time(next, "until");
        boolean showNext = next != null && !WidgetState.text(next, "line").isEmpty() && (until == 0L || until > now);
        views.setViewVisibility(R.id.trw_next_label, showNext ? View.VISIBLE : View.GONE);
        views.setViewVisibility(R.id.trw_next, showNext ? View.VISIBLE : View.GONE);
        if (showNext) {
            views.setTextViewText(R.id.trw_next_label, WidgetState.text(labels, "next"));
            views.setTextViewText(R.id.trw_next, WidgetState.text(next, "line"));
        }
        if (!medium) return views;

        JSONObject night = state.optJSONObject("night");
        long from = WidgetState.time(night, "from"), to = WidgetState.time(night, "to");
        if (night != null && to > now) {
            boolean inShift = now >= from;
            long target = inShift ? to : from;
            String line = WidgetState.text(night, inShift ? "untilLine" : "fromLine");
            String countdown = WidgetState.text(night, inShift ? "endsInLabel" : "startsInLabel");
            views.setViewVisibility(R.id.trw_night, View.VISIBLE);
            views.setTextViewText(R.id.trw_night_label, WidgetState.text(labels, "night"));
            views.setTextViewText(R.id.trw_night_line, line.isEmpty() ? WidgetState.text(night, "line") : line);
            views.setTextViewText(R.id.trw_night_in, countdown.isEmpty() ? WidgetState.text(night, "countdownLabel") : countdown);
            views.setChronometer(R.id.trw_night_timer, SystemClock.elapsedRealtime() + (target - now), null, true);
            views.setChronometerCountDown(R.id.trw_night_timer, true);
        } else {
            views.setViewVisibility(R.id.trw_night, View.GONE);
        }
        String note = WidgetState.text(labels, "note");
        views.setViewVisibility(R.id.trw_note, note.isEmpty() ? View.GONE : View.VISIBLE);
        views.setTextViewText(R.id.trw_note, note);
        return views;
    }

    private static PendingIntent openApp(Context context) {
        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction(Intent.ACTION_MAIN);
        intent.addCategory(Intent.CATEGORY_LAUNCHER);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
