// The home-screen widget, small and medium (docs/widgets.md). It reads what the app saved in the App Group
// (TRWidgetStore) and shows the puppy's name, its mood word and the next task; the medium size adds the night shift's
// countdown during a live trial and the "practice, not advice; phone your vet" note. Tapping it opens the app. With
// nothing saved, or once the state has expired, it shows the app's name only.
import SwiftUI
import UIKit
import WidgetKit

struct TREntry: TimelineEntry {
    let date: Date
    let state: TRWidgetState?
}

struct TRProvider: TimelineProvider {
    func placeholder(in context: Context) -> TREntry {
        TREntry(date: Date(), state: nil)
    }

    func getSnapshot(in context: Context, completion: @escaping (TREntry) -> Void) {
        completion(TREntry(date: Date(), state: TRWidgetStore.load()))
    }

    /// One entry now, and one at each moment the widget should change by itself: the next task's window closing, the
    /// night shift starting and ending, and the state expiring. The app reloads the timeline whenever it changes.
    func getTimeline(in context: Context, completion: @escaping (Timeline<TREntry>) -> Void) {
        let now = Date()
        var dates: [Date] = [now]
        if let state = TRWidgetStore.load(now: now) {
            let times: [Double?] = [state.next?.until, state.night?.from, state.night?.to, state.expires]
            for ms in times.compactMap({ $0 }) where ms.trDate > now {
                dates.append(ms.trDate)
            }
        }
        let entries = dates.sorted().map { TREntry(date: $0, state: TRWidgetStore.load(now: $0)) }
        completion(Timeline(entries: entries, policy: .after(now.addingTimeInterval(30 * 60))))
    }
}

struct TRWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: TREntry

    var body: some View {
        content
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .trWidgetBackground()
    }

    @ViewBuilder private var content: some View {
        if let state = entry.state {
            VStack(alignment: .leading, spacing: 4) {
                Text(state.name).font(.headline).lineLimit(1)
                Text(state.moodText).font(.subheadline).foregroundColor(.accentColor).lineLimit(1)
                if let next = state.next, !next.line.isEmpty, (next.until ?? .infinity) > entry.date.timeIntervalSince1970 * 1000 {
                    Text(state.labels.next).font(.caption).foregroundColor(.secondary).padding(.top, 4)
                    Text(next.line).font(.footnote).lineLimit(2)
                }
                if family != .systemSmall {
                    if let night = state.night, night.to.trDate > entry.date {
                        nightView(state, night)
                    }
                    Spacer(minLength: 0)
                    Text(state.labels.note).font(.caption2).foregroundColor(.secondary).lineLimit(2)
                }
            }
        } else {
            VStack(alignment: .leading, spacing: 4) {
                Text("Pawprentice").font(.headline)
                Text("Open the app to see your puppy.").font(.footnote).foregroundColor(.secondary)
            }
        }
    }

    private func nightView(_ state: TRWidgetState, _ night: TRWidgetState.Night) -> some View {
        let inShift = entry.date >= night.from.trDate
        let target = inShift ? night.to.trDate : night.from.trDate
        let line = (inShift ? night.untilLine : night.fromLine) ?? night.line
        let label = (inShift ? night.endsInLabel : night.startsInLabel) ?? night.countdownLabel
        return VStack(alignment: .leading, spacing: 2) {
            Text(state.labels.night + " · " + line).font(.caption).bold().lineLimit(1)
            HStack(spacing: 4) {
                Text(label).font(.caption).foregroundColor(.secondary)
                Text(target, style: .timer).font(.caption).monospacedDigit()
            }
        }
        .padding(.top, 4)
    }
}

extension View {
    /// iOS 17 asks widgets to give their background this way; earlier versions take an ordinary background.
    @ViewBuilder func trWidgetBackground() -> some View {
        if #available(iOS 17.0, *) {
            containerBackground(Color(UIColor.systemBackground), for: .widget)
        } else {
            padding().background(Color(UIColor.systemBackground))
        }
    }
}

struct TrialRunHomeWidget: Widget {
    let kind = "TrialRunHomeWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: TRProvider()) { entry in
            TRWidgetView(entry: entry)
        }
        .configurationDisplayName("Pawprentice")
        .description("Your practice puppy at a glance: name, mood, the next task and the night shift.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}
