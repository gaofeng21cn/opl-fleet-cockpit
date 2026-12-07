import SwiftUI

enum CockpitNavDestination: String, Hashable, Codable {
    case home
    case machines
    case display
    case settings
    case stageVibe
    case stagePet
    case stageMatrix
    case stagePulse
    case stageChrono

    var displayMode: DisplayMode? {
        switch self {
        case .stageVibe: .vibe
        case .stagePet: .pet
        case .stageMatrix: .matrix
        case .stagePulse: .pulse
        case .stageChrono: .chrono
        default: nil
        }
    }

    static func forDisplayMode(_ mode: DisplayMode) -> CockpitNavDestination {
        switch mode {
        case .vibe: .stageVibe
        case .pet: .stagePet
        case .matrix: .stageMatrix
        case .pulse: .stagePulse
        case .chrono: .stageChrono
        }
    }
}

@main
struct OPLFleetCockpitApp: App {
    @State private var store = OPLFleetCockpitStore()
    @FocusedValue(\.cockpitWindowActions) private var windowActions

    var body: some Scene {
        WindowGroup {
            RootSceneView(store: store)
                .preferredColorScheme(.dark)
                .environment(\.cockpitTheme, store.theme.palette)
                .tint(store.theme.palette.primary)
                .transaction { transaction in
                    if store.launchOverrides.disableAnimations {
                        transaction.disablesAnimations = true
                    }
                }
        }
        .commands {
            CommandMenu("Cockpit") {
                Button("Home") {
                    windowActions?.selectTab(.home)
                }
                .keyboardShortcut("1", modifiers: .command)

                Button("Machines") {
                    windowActions?.selectTab(.machines)
                }
                .keyboardShortcut("2", modifiers: .command)

                Button("Display") {
                    windowActions?.selectTab(.display)
                }
                .keyboardShortcut("3", modifiers: .command)

                Button("Settings") {
                    windowActions?.selectTab(.settings)
                }
                .keyboardShortcut("4", modifiers: .command)

                Divider()

                Button("Vibe Stage") {
                    windowActions?.openDisplay(.vibe)
                }
                .keyboardShortcut("1", modifiers: [.command, .shift])

                Button("Pet Stage") {
                    windowActions?.openDisplay(.pet)
                }
                .keyboardShortcut("2", modifiers: [.command, .shift])

                Button("Matrix Stage") {
                    windowActions?.openDisplay(.matrix)
                }
                .keyboardShortcut("3", modifiers: [.command, .shift])

                Button("Pulse Stage") {
                    windowActions?.openDisplay(.pulse)
                }
                .keyboardShortcut("4", modifiers: [.command, .shift])

                Button("Chrono Stage") {
                    windowActions?.openDisplay(.chrono)
                }
                .keyboardShortcut("5", modifiers: [.command, .shift])

                Divider()

                Button("Refresh Telemetry") {
                    Task { await store.refresh() }
                }
                .keyboardShortcut("r", modifiers: .command)

                Button("Cycle Theme") {
                    store.cycleTheme()
                }
                .keyboardShortcut("t", modifiers: .command)

                Button("Cycle Vibe Skin") {
                    store.cycleVibeSkin()
                }
                .keyboardShortcut("s", modifiers: [.command, .shift])

                Button("Toggle Fleet / Host Scope") {
                    windowActions?.toggleScope()
                }
                .keyboardShortcut("f", modifiers: .command)
            }
        }
    }
}

private struct CockpitWindowActions {
    let selectTab: (AppTabSection) -> Void
    let openDisplay: (DisplayMode) -> Void
    let toggleScope: () -> Void
}

private struct CockpitWindowActionsKey: FocusedValueKey {
    typealias Value = CockpitWindowActions
}

extension FocusedValues {
    fileprivate var cockpitWindowActions: CockpitWindowActions? {
        get { self[CockpitWindowActionsKey.self] }
        set { self[CockpitWindowActionsKey.self] = newValue }
    }
}

private struct RootSceneView: View {
    @Bindable var store: OPLFleetCockpitStore
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Environment(\.cockpitTheme) private var palette

    @SceneStorage("cockpit.nav") private var storedNav: String = CockpitNavDestination.home.rawValue
    @SceneStorage("cockpit.displayMode") private var storedDisplayMode: String = ""
    @SceneStorage("cockpit.displayScope") private var storedDisplayScope: String = ""
    @SceneStorage("cockpit.selectedMachineID") private var storedMachineID: String = ""
    @SceneStorage("cockpit.matrixMode") private var storedMatrixMode: String = MatrixViewMode.auto.rawValue

    @State private var appliedLaunchOverrides = false
    @State private var sceneID = UUID()
    @State private var selection: CockpitNavDestination = .home
    @State private var sceneDisplayMode: DisplayMode = .vibe
    @State private var sceneDisplayScope: DisplayScope = .fleet
    @State private var sceneMachineID: String? = nil
    @State private var matrixMode: MatrixViewMode = .auto

    var body: some View {
        TabView(selection: Binding(
            get: { selection },
            set: { next in
                selection = next
                storedNav = next.rawValue
                if let stageMode = next.displayMode {
                    sceneDisplayMode = stageMode
                    storedDisplayMode = stageMode.rawValue
                    store.displayMode = stageMode
                }
            }
        )) {
            Tab("Home", systemImage: "square.grid.2x2", value: CockpitNavDestination.home) {
                HomeView(store: store, openDisplay: { mode in
                    if let selectedID = store.selectedMachineID {
                        sceneMachineID = selectedID
                        storedMachineID = selectedID
                    }
                    openStage(mode)
                })
            }

            Tab(
                store.isFleet ? "Machines" : "Machine",
                systemImage: "laptopcomputer.and.iphone",
                value: CockpitNavDestination.machines
            ) {
                MachinesView(store: store, openDisplay: { mode in
                    if let selectedID = store.selectedMachineID {
                        sceneMachineID = selectedID
                        storedMachineID = selectedID
                    }
                    openStage(mode)
                })
            }

            Tab("Display", systemImage: "rectangle.inset.filled", value: CockpitNavDestination.display) {
                displayContainer
            }

            Tab("Settings", systemImage: "gearshape", value: CockpitNavDestination.settings) {
                SettingsView(store: store)
            }

            TabSection("Stages") {
                ForEach(DisplayMode.allCases) { mode in
                    Tab(mode.label, systemImage: mode.systemImage, value: CockpitNavDestination.forDisplayMode(mode)) {
                        displayContainer
                    }
                    .tabPlacement(.sidebarOnly)
                }
            }
        }
        .tabViewStyle(.sidebarAdaptable)
        .background(palette.background)
        .focusedSceneValue(
            \.cockpitWindowActions,
            CockpitWindowActions(
                selectTab: { tab in
                    switch tab {
                    case .home: selection = .home
                    case .machines: selection = .machines
                    case .display: selection = .display
                    case .settings: selection = .settings
                    }
                    storedNav = selection.rawValue
                },
                openDisplay: { mode in
                    openStage(mode)
                },
                toggleScope: {
                    if store.isFleet {
                        let next: DisplayScope = sceneDisplayScope == .fleet ? .host : .fleet
                        sceneDisplayScope = next
                        storedDisplayScope = next.rawValue
                        store.displayScope = next
                    }
                }
            )
        )
        .onAppear {
            restoreOrApplyLaunchState()
            if scenePhase == .active {
                store.sceneActivated(id: sceneID)
            }
            UITabBar.appearance().unselectedItemTintColor = UIColor(palette.muted)
        }
        .onDisappear {
            store.sceneDeactivated(id: sceneID)
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active {
                store.sceneActivated(id: sceneID)
            } else {
                store.sceneDeactivated(id: sceneID)
            }
        }
        .onChange(of: store.theme) { _, _ in
            UITabBar.appearance().unselectedItemTintColor = UIColor(store.theme.palette.muted)
        }
        .onChange(of: sceneDisplayMode) { _, mode in
            storedDisplayMode = mode.rawValue
            store.displayMode = mode
            if selection.displayMode != nil {
                selection = CockpitNavDestination.forDisplayMode(mode)
                storedNav = selection.rawValue
            }
        }
        .onChange(of: sceneDisplayScope) { _, scope in
            storedDisplayScope = scope.rawValue
            store.displayScope = scope
        }
        .onChange(of: sceneMachineID) { _, id in
            storedMachineID = id ?? ""
            store.selectMachine(id)
        }
        .onChange(of: matrixMode) { _, next in
            storedMatrixMode = next.rawValue
        }
        .onOpenURL { url in
            guard url.scheme == "oplfleetcockpit",
                  url.host == "display" else {
                return
            }
            let pathKey = url.path.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
            let mode = DisplayMode.fromStored(pathKey) ?? .vibe
            openStage(mode)
        }
    }

    private var displayContainer: some View {
        DisplayView(
            store: store,
            displayMode: $sceneDisplayMode,
            displayScope: $sceneDisplayScope,
            selectedMachineID: $sceneMachineID,
            matrixViewMode: $matrixMode,
            onOpenMachines: {
                selection = .machines
                storedNav = CockpitNavDestination.machines.rawValue
            }
        )
    }

    private func openStage(_ mode: DisplayMode) {
        sceneDisplayMode = mode
        storedDisplayMode = mode.rawValue
        store.displayMode = mode
        if horizontalSizeClass == .regular {
            selection = CockpitNavDestination.forDisplayMode(mode)
        } else {
            selection = .display
        }
        storedNav = selection.rawValue
    }

    private func restoreOrApplyLaunchState() {
        let overrides = store.launchOverrides
        let hasLaunchOverride = overrides.initialTab != nil
            || overrides.displayMode != nil
            || overrides.displayScope != nil
            || overrides.matrixMode != nil
            || overrides.machineID != nil

        if !appliedLaunchOverrides && hasLaunchOverride {
            appliedLaunchOverrides = true
            let mode = overrides.displayMode ?? store.displayMode
            sceneDisplayMode = mode
            storedDisplayMode = mode.rawValue
            if let forcedScope = overrides.displayScope {
                sceneDisplayScope = forcedScope
                storedDisplayScope = forcedScope.rawValue
            } else {
                sceneDisplayScope = store.displayScope
            }
            if let forcedMachine = overrides.machineID {
                sceneMachineID = forcedMachine
                storedMachineID = forcedMachine
            } else {
                sceneMachineID = store.selectedMachineID
            }
            if let forcedMatrix = overrides.matrixMode {
                matrixMode = forcedMatrix
                storedMatrixMode = forcedMatrix.rawValue
            }
            if let initialTab = overrides.initialTab {
                switch initialTab {
                case .home: selection = .home
                case .machines: selection = .machines
                case .display:
                    selection = horizontalSizeClass == .regular ? CockpitNavDestination.forDisplayMode(mode) : .display
                case .settings: selection = .settings
                }
                storedNav = selection.rawValue
            } else if let forcedDisplay = overrides.displayMode {
                openStage(forcedDisplay)
            }
            return
        }
        appliedLaunchOverrides = true

        if let restoredNav = CockpitNavDestination(rawValue: storedNav) {
            selection = restoredNav
            if let stageMode = restoredNav.displayMode {
                sceneDisplayMode = stageMode
            }
        }
        if let restoredDisplay = DisplayMode.fromStored(storedDisplayMode) {
            sceneDisplayMode = restoredDisplay
        } else {
            sceneDisplayMode = store.displayMode
        }
        if let restoredScope = DisplayScope(rawValue: storedDisplayScope) {
            sceneDisplayScope = restoredScope
        } else {
            sceneDisplayScope = store.displayScope
        }
        if !storedMachineID.isEmpty {
            sceneMachineID = storedMachineID
        } else {
            sceneMachineID = store.selectedMachineID
        }
        if let restoredMatrix = MatrixViewMode(rawValue: storedMatrixMode) {
            matrixMode = restoredMatrix
        }
    }
}
