// The night-shift Live Activity (docs/widgets.md): on the Lock Screen and in the Dynamic Island, a countdown to the
// start of the night shift, then to its end. Started, updated and ended by the app (TrialRunWidgetsPlugin), never by
// push. It shows the puppy's name, the fixed wording and the note; nothing else.
import ActivityKit
import SwiftUI
import WidgetKit

private func trTarget(_ state: TRNightShiftAttributes.ContentState, at now: Date) -> Date {
    now < state.from ? state.from : state.to
}

struct TRNightShiftLockView: View {
    let name: String
    let state: TRNightShiftAttributes.ContentState

    var body: some View {
        let now = Date()
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Image(systemName: "moon.stars").accessibilityHidden(true)
                Text(state.title + " · " + name).font(.headline).lineLimit(1)
            }
            HStack(spacing: 6) {
                Text(now < state.from ? state.startsInLabel : state.endsInLabel).foregroundColor(.secondary)
                Text(trTarget(state, at: now), style: .timer).monospacedDigit().font(.title3.bold())
            }
            Text(state.note).font(.caption2).foregroundColor(.secondary).lineLimit(2)
        }
        .padding()
    }
}

struct TRNightShiftLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: TRNightShiftAttributes.self) { context in
            TRNightShiftLockView(name: context.attributes.name, state: context.state)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Text(context.attributes.name).font(.headline).lineLimit(1)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text(trTarget(context.state, at: Date()), style: .timer).monospacedDigit().frame(maxWidth: 80)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    Text(context.state.title).font(.caption)
                }
            } compactLeading: {
                Image(systemName: "moon.stars").accessibilityLabel(Text(context.state.title))
            } compactTrailing: {
                Text(trTarget(context.state, at: Date()), style: .timer).monospacedDigit().frame(maxWidth: 56)
            } minimal: {
                Image(systemName: "moon.stars").accessibilityLabel(Text(context.state.title))
            }
        }
    }
}
