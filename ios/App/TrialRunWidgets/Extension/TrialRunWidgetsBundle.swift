// The TrialRunWidgets extension (docs/widgets.md): the home-screen widget (small and medium) and the night-shift Live
// Activity. Not in the Xcode project yet: the owner creates the Widget Extension target and adds these files, plus
// ../Shared/TRWidgetState.swift and ../Shared/TRNightShiftAttributes.swift. Deployment target: iOS 16.2.
import SwiftUI
import WidgetKit

@main
struct TrialRunWidgetsBundle: WidgetBundle {
    var body: some Widget {
        TrialRunHomeWidget()
        TRNightShiftLiveActivity()
    }
}
