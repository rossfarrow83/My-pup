// Shared by the App target (App/TrialRunWidgetsPlugin.swift) and the TrialRunWidgets extension (docs/widgets.md). Not
// in the Xcode project yet: the owner adds it to both targets when creating the widget extension.
//
// The night-shift Live Activity (iOS 16.2 and later): a countdown on the Lock Screen and in the Dynamic Island during a
// live trial, from 2 hours before the night shift until it ends, only when the person turned it on in Me. The puppy's
// name and the fixed wording are all it shows (docs/legal-review-list.md P129, P130).
#if canImport(ActivityKit)
import ActivityKit
import Foundation

@available(iOS 16.1, *)
struct TRNightShiftAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        var from: Date
        var to: Date
        var title: String
        var startsInLabel: String
        var endsInLabel: String
        var note: String
    }

    var name: String
}
#endif
