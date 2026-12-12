// The app's own Capacitor plugin for the home-screen widgets and the night-shift Live Activity (widgets flag;
// docs/widgets.md). Not in the Xcode project yet, so the App target does not compile it: the owner adds this file to
// the App target (with the two files in ../TrialRunWidgets/Shared) and uses TrialRunBridgeViewController in
// SceneDelegate.swift, as docs/widgets.md describes. Until then the web app finds no TrialRunWidgets plugin on iPhone
// and does nothing.
//
// The web app calls it only with the flag on (www/js/app/features/widgets/index.js):
//   publish({ json })  keeps the widget state in the App Group, reloads the widgets and starts, updates or ends the
//                      Live Activity as state.night.activity says
//   clear()            forgets the state, reloads the widgets and ends the Live Activity
//   info()             { widgets: true, liveActivities: whether this iPhone allows them now }
// Nothing here uses the network (the Live Activity is started from the app, never by push).
import Foundation
import Capacitor
import WidgetKit
#if canImport(ActivityKit)
import ActivityKit
#endif

@objc(TrialRunWidgetsPlugin)
public class TrialRunWidgetsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "TrialRunWidgetsPlugin"
    public let jsName = "TrialRunWidgets"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "publish", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "info", returnType: CAPPluginReturnPromise)
    ]

    @objc func publish(_ call: CAPPluginCall) {
        guard let json = call.getString("json"), let state = TRWidgetStore.decode(json) else {
            call.reject("invalid widget state")
            return
        }
        TRWidgetStore.save(json: json)
        WidgetCenter.shared.reloadAllTimelines()
        applyLiveActivity(state)
        call.resolve()
    }

    @objc func clear(_ call: CAPPluginCall) {
        TRWidgetStore.clear()
        WidgetCenter.shared.reloadAllTimelines()
        applyLiveActivity(nil)
        call.resolve()
    }

    @objc func info(_ call: CAPPluginCall) {
        var live = false
        #if canImport(ActivityKit)
        if #available(iOS 16.2, *) {
            live = ActivityAuthorizationInfo().areActivitiesEnabled
        }
        #endif
        call.resolve(["widgets": true, "liveActivities": live])
    }

    private func applyLiveActivity(_ state: TRWidgetState?) {
        #if canImport(ActivityKit)
        if #available(iOS 16.2, *) {
            TRNightShiftActivities.apply(state)
        }
        #endif
    }
}

#if canImport(ActivityKit)
/// Starts, updates or ends the night-shift Live Activity. At most one runs at a time.
@available(iOS 16.2, *)
enum TRNightShiftActivities {
    static func apply(_ state: TRWidgetState?) {
        let running = Activity<TRNightShiftAttributes>.activities
        guard let state = state, let night = state.night, night.activity,
              ActivityAuthorizationInfo().areActivitiesEnabled, night.to.trDate > Date() else {
            for activity in running {
                Task { await activity.end(nil, dismissalPolicy: .immediate) }
            }
            return
        }
        let contentState = TRNightShiftAttributes.ContentState(
            from: night.from.trDate,
            to: night.to.trDate,
            title: state.labels.night,
            startsInLabel: night.startsInLabel ?? night.countdownLabel,
            endsInLabel: night.endsInLabel ?? night.countdownLabel,
            note: state.labels.note)
        let content = ActivityContent(state: contentState, staleDate: night.to.trDate)
        if let current = running.first, current.attributes.name == state.name {
            Task { await current.update(content) }
            for extra in running.dropFirst() {
                Task { await extra.end(nil, dismissalPolicy: .immediate) }
            }
            return
        }
        for activity in running {
            Task { await activity.end(nil, dismissalPolicy: .immediate) }
        }
        // Only works while the app is in the foreground; otherwise it is tried again on the next publish.
        _ = try? Activity<TRNightShiftAttributes>.request(
            attributes: TRNightShiftAttributes(name: state.name),
            content: content,
            pushType: nil)
    }
}
#endif

/// The app's web view controller, with the app's own plugin registered. SceneDelegate.swift creates this instead of
/// CAPBridgeViewController once this file is in the App target (docs/widgets.md).
class TrialRunBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(TrialRunWidgetsPlugin())
    }
}
