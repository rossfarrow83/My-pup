// Shared by the App target (App/TrialRunWidgetsPlugin.swift) and the TrialRunWidgets extension (docs/widgets.md). Not
// in the Xcode project yet: the owner adds it to both targets when creating the widget extension.
//
// The state the web app hands over (www/js/app/features/widgets/index.js, widgetState()), as one JSON string kept in
// the App Group's UserDefaults. It holds only the puppy's name, its mood word, the next task and its time, the night
// shift's times and fixed wording in the person's language. Nothing is sent anywhere. Past "expires" it is ignored, so
// a widget never shows old details for long if the app is not opened again.
import Foundation

struct TRWidgetState: Codable {
    struct Next: Codable {
        var task: String
        var time: String
        var at: Double?
        var until: Double?
        var open: Bool
        var line: String
    }

    struct Night: Codable {
        var from: Double
        var to: Double
        var inShift: Bool
        var line: String
        var fromLine: String?
        var untilLine: String?
        var countdownLabel: String
        var startsInLabel: String?
        var endsInLabel: String?
        var activity: Bool
    }

    struct Labels: Codable {
        var title: String
        var next: String
        var night: String
        var note: String
    }

    var v: Int
    var updated: Double
    var expires: Double
    var name: String
    var mood: String
    var moodText: String
    var next: Next?
    var night: Night?
    var labels: Labels
}

enum TRWidgetStore {
    /// PLACEHOLDER: the App Group both targets share. Create it in the Apple Developer account (Identifiers, App Groups),
    /// tick it under Signing & Capabilities for the App and the TrialRunWidgets targets, and put its id here.
    static let appGroup = "group.com.example.trialrun"
    static let key = "trialrun.widgets.state"
    static let maxBytes = 16 * 1024

    static var defaults: UserDefaults? { UserDefaults(suiteName: appGroup) }

    static func decode(_ json: String) -> TRWidgetState? {
        guard json.utf8.count <= maxBytes, let data = json.data(using: .utf8),
              let state = try? JSONDecoder().decode(TRWidgetState.self, from: data), state.v == 1 else { return nil }
        return state
    }

    static func save(json: String) {
        defaults?.set(json, forKey: key)
    }

    static func clear() {
        defaults?.removeObject(forKey: key)
    }

    /// The state to show at `now`, or nil: nothing saved, unreadable, or expired.
    static func load(now: Date = Date()) -> TRWidgetState? {
        guard let json = defaults?.string(forKey: key), let state = decode(json) else { return nil }
        if state.expires > 0 && now.timeIntervalSince1970 * 1000 > state.expires { return nil }
        return state
    }
}

extension Double {
    /// A time in milliseconds since 1970 (as JavaScript keeps it), as a Date.
    var trDate: Date { Date(timeIntervalSince1970: self / 1000) }
}
