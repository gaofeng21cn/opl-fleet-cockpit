import Charts
import SwiftUI

enum DisplayCanvasArrangement: Equatable, Sendable {
    case sideBySide
    case stacked
}

enum DisplayLayoutProfile {
    static let compactLandscapeTabBarClearance: CGFloat = 0

    static func tabBarClearance(compactLandscape: Bool) -> CGFloat {
        0
    }

    static func arrangement(for size: CGSize, isAccessibilitySize: Bool) -> DisplayCanvasArrangement {
        let aspect = size.width / max(1, size.height)
        if size.width >= 680 && aspect >= 1.15 && !isAccessibilitySize {
            return .sideBySide
        }
        return .stacked
    }
}

struct DisplayView: View {
    @Bindable var store: OPLFleetCockpitStore
    @Binding var displayMode: DisplayMode
    @Binding var displayScope: DisplayScope
    @Binding var selectedMachineID: String?
    @Binding var matrixViewMode: MatrixViewMode
    let onOpenMachines: () -> Void

    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.cockpitTheme) private var palette
    @Environment(\.scenePhase) private var scenePhase

    private var largeCanvas: Bool { horizontalSizeClass == .regular }
    private var paused: Bool { scenePhase != .active && !store.isDemoMode }
    private var activeScope: DisplayScope { store.isFleet ? displayScope : .host }
    private var focusedMachine: MachineStatus? { store.status.focusedMachine(preferredID: selectedMachineID) }

    var body: some View {
        GeometryReader { proxy in
            let arrangement = DisplayLayoutProfile.arrangement(
                for: proxy.size,
                isAccessibilitySize: dynamicTypeSize.isAccessibilitySize
            )
            let compactHeader = proxy.size.width < 900

            VStack(spacing: 0) {
                displayHeader(compact: compactHeader, availableWidth: proxy.size.width)
                Divider().overlay(palette.line)

                Group {
                    switch displayMode {
                    case .vibe:
                        VibeDisplayContent(
                            store: store,
                            selectedMachine: focusedMachine,
                            displayScope: activeScope,
                            arrangement: arrangement,
                            containerSize: proxy.size,
                            paused: paused,
                            onSelectMachine: { id in
                                selectedMachineID = id
                                if store.isFleet { displayScope = .host }
                            },
                            onBackToFleet: { displayScope = .fleet }
                        )
                    case .pet:
                        if let machine = focusedMachine {
                            PetDisplayContent(
                                machine: machine,
                                serverURL: OPLFleetCockpitClient.normalizedServerURL(store.serverAddress),
                                arrangement: arrangement,
                                containerSize: proxy.size,
                                paused: paused
                            )
                        } else {
                            unavailable
                        }
                    case .matrix:
                        MatrixCockpitView(
                            status: store.status,
                            liveMatrix: store.liveMatrix,
                            selectedMachine: focusedMachine,
                            displayScope: activeScope,
                            isFleet: store.isFleet,
                            viewMode: $matrixViewMode,
                            paused: paused,
                            onSelectMachine: { id in
                                selectedMachineID = id
                                if store.isFleet { displayScope = .host }
                            }
                        )
                    case .pulse:
                        PulseView(
                            status: store.status,
                            network: store.displayNetwork,
                            fleet: store.fleetLoadPresentation,
                            selectedMachine: focusedMachine,
                            hostHistory: focusedMachine.flatMap { store.loadHistory[$0.machineId] } ?? [],
                            fleetHistory: store.fleetLoadHistory,
                            displayScope: activeScope,
                            isFleet: store.isFleet,
                            paused: paused,
                            onSelectMachine: { id in
                                selectedMachineID = id
                                if store.isFleet { displayScope = .host }
                            },
                            onOpenMachines: onOpenMachines
                        )
                    case .chrono:
                        ChronoView(
                            status: store.status,
                            fleet: store.fleetLoadPresentation,
                            selectedMachine: focusedMachine,
                            displayScope: activeScope,
                            isFleet: store.isFleet,
                            paused: paused
                        )
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            .background(palette.background)
        }
    }

    @ViewBuilder
    private func displayHeader(compact: Bool, availableWidth: CGFloat) -> some View {
        if availableWidth < 680 {
            VStack(spacing: 6) {
                HStack(spacing: 8) {
                    scopeControl(compact: true)
                    displayIdentity
                    Spacer(minLength: 4)
                    themeMenu
                    StatusPill(status: store.status.overallStatus, label: store.transport.badgeLabel)
                }
                displayModePicker(compact: true)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(palette.surface.opacity(0.6))
        } else {
            HStack(spacing: compact ? 10 : 12) {
                scopeControl(compact: compact)
                displayIdentity
                Spacer(minLength: 6)
                displayModePicker(compact: compact)
                    .frame(maxWidth: compact ? 310 : 440)
                Spacer(minLength: 6)
                themeMenu
                StatusPill(status: store.status.overallStatus, label: store.transport.badgeLabel)
            }
            .padding(.horizontal, largeCanvas ? 16 : 12)
            .frame(height: 52)
            .background(palette.surface.opacity(0.6))
        }
    }

    private var themeMenu: some View {
        Menu {
            ForEach(CockpitThemeID.allCases) { themeID in
                Button {
                    store.setTheme(themeID, syncSkin: true)
                } label: {
                    Label(themeID.label, systemImage: store.theme == themeID ? "checkmark" : "circle.fill")
                }
            }
        } label: {
            HStack(spacing: 4) {
                Circle()
                    .fill(palette.primary)
                    .frame(width: 7, height: 7)
                if largeCanvas {
                    Text(store.theme.label)
                        .font(.caption2.weight(.bold))
                        .lineLimit(1)
                }
            }
            .foregroundStyle(palette.text)
            .padding(.horizontal, 8)
            .padding(.vertical, 5)
            .background(palette.elevated)
            .overlay {
                RoundedRectangle(cornerRadius: 6).stroke(palette.line)
            }
            .clipShape(RoundedRectangle(cornerRadius: 6))
        }
    }

    @ViewBuilder
    private func scopeControl(compact: Bool) -> some View {
        if store.isFleet && displayMode != .pet {
            Picker(
                "Display scope",
                selection: $displayScope
            ) {
                ForEach(DisplayScope.allCases) { scope in
                    if compact {
                        Label(scope.label, systemImage: scope.systemImage)
                            .labelStyle(.iconOnly)
                            .tag(scope)
                    } else {
                        Label(scope.label, systemImage: scope.systemImage)
                            .tag(scope)
                    }
                }
            }
            .pickerStyle(.segmented)
            .frame(width: compact ? 88 : 160)
        } else {
            Text(store.isFleet ? "FLEET" : "DIRECT")
                .font(.caption2.weight(.bold))
                .foregroundStyle(store.isFleet ? palette.secondary : palette.primary)
        }
    }

    @ViewBuilder
    private var displayIdentity: some View {
        if store.isFleet && activeScope == .fleet && displayMode != .pet {
            HStack(spacing: 5) {
                Image(systemName: "network")
                Text("\(store.fleetLoadPresentation.liveNodeCount)/\(store.fleetLoadPresentation.totalNodeCount)")
                    .lineLimit(1)
            }
            .font((largeCanvas ? Font.subheadline : .caption).weight(.semibold))
            .foregroundStyle(palette.secondary)
        } else {
            Menu {
                ForEach(store.status.machines) { machine in
                    Button {
                        selectedMachineID = machine.machineId
                        if store.isFleet { displayScope = .host }
                    } label: {
                        Label(machine.machineName, systemImage: machineIcon(machine.platform))
                    }
                }
            } label: {
                HStack(spacing: 5) {
                    Image(systemName: machineIcon(focusedMachine?.platform ?? ""))
                    Text(focusedMachine?.machineName ?? String(localized: "No machine"))
                        .lineLimit(1)
                    Image(systemName: "chevron.up.chevron.down")
                        .font(.caption2)
                }
                .font((largeCanvas ? Font.subheadline : .caption).weight(.semibold))
                .foregroundStyle(palette.text)
            }
        }
    }

    private func displayModePicker(compact: Bool) -> some View {
        Picker("Display mode", selection: $displayMode) {
            ForEach(store.availableDisplayModes) { mode in
                if compact {
                    Label {
                        Text(LocalizedStringKey(mode.label))
                    } icon: {
                        Image(systemName: mode.systemImage)
                    }
                    .labelStyle(.iconOnly)
                    .tag(mode)
                } else {
                    Label {
                        Text(LocalizedStringKey(mode.label))
                    } icon: {
                        Image(systemName: mode.systemImage)
                    }
                    .tag(mode)
                }
            }
        }
        .pickerStyle(.segmented)
    }

    private var unavailable: some View {
        ContentUnavailableView(
            "No machine",
            systemImage: "desktopcomputer.trianglebadge.exclamationmark",
            description: Text("Connect a server or enable Demo Mode.")
        )
    }
}

private struct VibeDisplayContent: View {
    @Bindable var store: OPLFleetCockpitStore
    let selectedMachine: MachineStatus?
    let displayScope: DisplayScope
    let arrangement: DisplayCanvasArrangement
    let containerSize: CGSize
    let paused: Bool
    let onSelectMachine: (String) -> Void
    let onBackToFleet: () -> Void
    @Environment(\.cockpitTheme) private var palette

    private var isFleetScope: Bool { store.isFleet && displayScope == .fleet }

    private var tickerText: String {
        if let latest = store.tickerEntries.first {
            return latest.text
        }
        let tps = MetricFormat.tps(isFleetScope ? store.fleetLoadPresentation.oneMinuteTps : (selectedMachine?.effectiveTps ?? 0))
        return "\(store.fleetLoadPresentation.liveNodeCount)/\(store.fleetLoadPresentation.totalNodeCount) NODES ONLINE · \(tps) TOK/S"
    }

    var body: some View {
        let stage = VibeStageView(
            status: store.status,
            presentation: store.fleetLoadPresentation,
            selectedMachine: selectedMachine,
            displayScope: displayScope,
            isFleet: store.isFleet,
            skin: store.vibeSkin,
            paused: paused,
            tickerText: tickerText,
            onCycleSkin: { store.cycleVibeSkin() },
            onSelectMachine: onSelectMachine,
            onBackToFleet: onBackToFleet
        )

        if arrangement == .sideBySide {
            HStack(spacing: 0) {
                stage
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                Divider().overlay(palette.line)
                ScrollView {
                    sidebarMetrics
                }
                .frame(width: min(330, max(270, containerSize.width * 0.30)))
                .background(palette.surface)
            }
        } else {
            VStack(spacing: 0) {
                stage
                    .frame(height: max(220, min(containerSize.height * 0.56, containerSize.width * 0.85)))
                Divider().overlay(palette.line)
                ScrollView {
                    sidebarMetrics
                }
                .background(palette.surface)
            }
        }
    }

    private var sidebarMetrics: some View {
        let visual = isFleetScope ? store.fleetLoadPresentation.visual : (selectedMachine?.loadVisualState ?? store.fleetLoadPresentation.visual)
        let tps = isFleetScope ? store.fleetLoadPresentation.oneMinuteTps : (selectedMachine?.effectiveTps ?? 0)
        let fiveMin = isFleetScope ? store.fleetLoadPresentation.fiveMinuteTps : (selectedMachine?.fiveMinutes.tps ?? 0)
        let sessions = isFleetScope ? store.fleetLoadPresentation.activeSessions : (selectedMachine?.effectiveSessions ?? 0)
        let cpu = isFleetScope ? store.fleetLoadPresentation.cpuPercent : selectedMachine?.cpuPercent
        let mem = isFleetScope ? (store.status.fleet?.memoryPercent ?? store.status.codex.memoryPercent) : selectedMachine?.memoryPercent
        let cache = isFleetScope ? (store.status.fleet?.cachePercent ?? store.status.codex.cachePercent) : (selectedMachine?.cachePercent ?? 0)
        let history = isFleetScope ? store.fleetLoadHistory : (selectedMachine.flatMap { store.loadHistory[$0.machineId] } ?? [])
        let stateColor = palette.statusColor(visual.state)

        return VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                HStack {
                    Text(isFleetScope ? "FLEET THROUGHPUT" : "HOST THROUGHPUT")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(palette.muted)
                    Spacer()
                    Text("5M \(MetricFormat.tps(fiveMin))")
                        .font(.caption2.monospacedDigit())
                        .foregroundStyle(palette.muted)
                }
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(MetricFormat.tps(tps))
                        .font(.system(.largeTitle, design: .rounded, weight: .bold))
                        .foregroundStyle(stateColor)
                        .monospacedDigit()
                        .lineLimit(1)
                        .minimumScaleFactor(0.65)
                    Text("TPS")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(palette.muted)
                }
                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        Capsule().fill(palette.line)
                        Capsule()
                            .fill(stateColor)
                            .frame(width: max(4, geo.size.width * visual.normalizedScore))
                    }
                }
                .frame(height: 6)
            }

            Divider().overlay(palette.line)

            Grid(horizontalSpacing: 12, verticalSpacing: 12) {
                GridRow {
                    MetricValue(label: "Active", value: MetricFormat.integer(sessions), unit: "sessions", color: palette.primary)
                    MetricValue(label: "CPU", value: MetricFormat.percent(cpu), color: (cpu ?? 0) >= 88 ? palette.danger : palette.text)
                }
                GridRow {
                    MetricValue(label: "Memory", value: MetricFormat.percent(mem))
                    MetricValue(label: "Cache", value: MetricFormat.percent(cache), color: palette.secondary)
                }
            }

            if !history.isEmpty {
                Divider().overlay(palette.line)
                VStack(alignment: .leading, spacing: 6) {
                    Text("\(max(1, LoadHistorySeries.coveredMinutes(history))) MIN TREND")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(palette.muted)
                    Chart(history) { point in
                        LineMark(
                            x: .value("Time", point.at),
                            y: .value("TPS", point.tps)
                        )
                        .foregroundStyle(palette.primary)
                        .lineStyle(StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))
                    }
                    .chartXAxis(.hidden)
                    .chartYAxis(.hidden)
                    .frame(height: 56)
                }
            }

            if let daily = store.status.daily {
                Divider().overlay(palette.line)
                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("TODAY").font(.caption2.weight(.semibold)).foregroundStyle(palette.muted)
                        Text(MetricFormat.compactTokens(daily.totalTokens)).font(.caption.weight(.bold).monospacedDigit())
                    }
                    Spacer()
                    VStack(alignment: .leading, spacing: 2) {
                        Text("PEAK").font(.caption2.weight(.semibold)).foregroundStyle(palette.muted)
                        Text(daily.peakOneMinuteTps.map { MetricFormat.tps($0) } ?? "—").font(.caption.weight(.bold).monospacedDigit())
                    }
                    Spacer()
                    VStack(alignment: .trailing, spacing: 2) {
                        Text("STREAK").font(.caption2.weight(.semibold)).foregroundStyle(palette.muted)
                        Text(MetricFormat.duration(daily.currentStreakSeconds)).font(.caption.weight(.bold).monospacedDigit())
                    }
                }
            }
        }
        .padding(14)
    }
}

private struct PetDisplayContent: View {
    let machine: MachineStatus
    let serverURL: URL?
    let arrangement: DisplayCanvasArrangement
    let containerSize: CGSize
    let paused: Bool
    @Environment(\.cockpitTheme) private var palette

    var body: some View {
        let stage = PetStageView(
            machine: machine,
            serverURL: serverURL,
            paused: paused,
            allowPatrol: true,
            showChrome: true
        )

        if arrangement == .sideBySide {
            HStack(spacing: 0) {
                stage
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                Divider().overlay(palette.line)
                ScrollView {
                    petMetrics
                }
                .frame(width: min(320, max(264, containerSize.width * 0.30)))
                .background(palette.surface)
            }
        } else {
            VStack(spacing: 0) {
                stage
                    .frame(height: max(240, min(containerSize.height * 0.62, containerSize.width * 0.96)))
                Divider().overlay(palette.line)
                ScrollView {
                    petMetrics
                }
                .background(palette.surface)
            }
        }
    }

    private var petMetrics: some View {
        let petState = machine.pet?.state ?? "idle"
        let stateColor = palette.statusColor(machine.isAwaitingInput ? "waiting" : petState)

        return VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text("1 MINUTE")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(stateColor)
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(MetricFormat.tps(machine.effectiveTps))
                        .font(.system(.largeTitle, design: .rounded, weight: .bold))
                        .foregroundStyle(stateColor)
                        .monospacedDigit()
                        .lineLimit(1)
                        .minimumScaleFactor(0.65)
                    Text("TPS")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(palette.muted)
                }
            }

            Divider().overlay(palette.line)

            Grid(horizontalSpacing: 14, verticalSpacing: 12) {
                GridRow {
                    MetricValue(label: "Input", value: tokenRate(machine.oneMinute.inputTokens), unit: "TPS", color: palette.secondary)
                    MetricValue(label: "Output", value: tokenRate(machine.oneMinute.outputTokens), unit: "TPS", color: palette.accent)
                }
                GridRow {
                    MetricValue(label: "Reason", value: tokenRate(machine.oneMinute.reasoningOutputTokens), unit: "TPS", color: palette.warn)
                    MetricValue(label: "Cache", value: MetricFormat.percent(machine.cachePercent), color: palette.primary)
                }
                GridRow {
                    MetricValue(label: "Active", value: MetricFormat.integer(machine.effectiveSessions), unit: "sessions")
                    MetricValue(label: "CPU", value: MetricFormat.percent(machine.cpuPercent))
                }
            }
        }
        .padding(14)
    }

    private func tokenRate(_ total: Double?) -> String {
        guard let total else { return "N/A" }
        return MetricFormat.tps(total / 60)
    }
}
