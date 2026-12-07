import Charts
import SwiftUI

struct HomeView: View {
    @Bindable var store: OPLFleetCockpitStore
    let openDisplay: (DisplayMode) -> Void
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.cockpitTheme) private var palette
    @ScaledMetric(relativeTo: .largeTitle) private var heroMetricSize: CGFloat = 38

    private var largeCanvas: Bool { horizontalSizeClass == .regular }

    var body: some View {
        NavigationStack {
            GeometryReader { proxy in
                let width = proxy.size.width
                let isAX = dynamicTypeSize.isAccessibilitySize
                let isWide = width >= 900 && !isAX
                let isMedium = width >= 560 && !isAX

                ScrollView {
                    LazyVStack(spacing: 12) {
                        if isWide {
                            HStack(alignment: .top, spacing: 12) {
                                attentionPanel
                                    .frame(maxWidth: .infinity)
                                quickStagesAndThemesPanel(compact: false)
                                    .frame(width: min(380, width * 0.36))
                            }
                            HStack(alignment: .top, spacing: 12) {
                                codexMetrics
                                    .frame(maxWidth: .infinity)
                                if store.status.capabilities.supportsNetwork {
                                    networkPanel
                                        .frame(maxWidth: .infinity)
                                }
                            }
                        } else if isMedium {
                            attentionPanel
                            quickStagesAndThemesPanel(compact: true)
                            HStack(alignment: .top, spacing: 12) {
                                codexMetrics
                                    .frame(maxWidth: .infinity)
                                if store.status.capabilities.supportsNetwork {
                                    networkPanel
                                        .frame(maxWidth: .infinity)
                                }
                            }
                        } else {
                            attentionPanel
                            quickStagesAndThemesPanel(compact: true)
                            codexMetrics
                            if store.status.capabilities.supportsNetwork {
                                networkPanel
                            }
                        }

                        machineSummary(width: width, isAX: isAX)
                    }
                    .padding(.horizontal, largeCanvas ? 20 : 16)
                    .padding(.top, 8)
                    .padding(.bottom, 24)
                }
                .refreshable { await store.refresh() }
            }
            .background(palette.background)
            .navigationTitle(store.status.site.name)
            .navigationBarTitleDisplayMode(verticalSizeClass == .compact ? .inline : .large)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    HStack(spacing: 8) {
                        if store.status.waitingMachine != nil {
                            ToolbarStatusLabel(status: "waiting", label: String(localized: "Needs input"))
                        }
                        Text(largeCanvas ? store.providerLabel : compactProviderLabel)
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(palette.muted)
                            .lineLimit(1)
                            .fixedSize(horizontal: true, vertical: false)
                        connectionLabel
                    }
                }
            }
        }
    }

    private func quickStagesAndThemesPanel(compact: Bool) -> some View {
        OpsPanel("Cockpit Stages & Theme") {
            LazyVGrid(
                columns: [GridItem(.adaptive(minimum: compact ? 96 : 108, maximum: 150), spacing: 8)],
                spacing: 8
            ) {
                ForEach(DisplayMode.allCases) { mode in
                    Button {
                        openDisplay(mode)
                    } label: {
                        HStack(spacing: 5) {
                            Image(systemName: mode.systemImage)
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(palette.primary)
                            Text(LocalizedStringKey(mode.label))
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(palette.text)
                                .lineLimit(1)
                                .minimumScaleFactor(0.78)
                        }
                        .padding(.horizontal, 8)
                        .padding(.vertical, 8)
                        .frame(maxWidth: .infinity)
                        .background(palette.elevated)
                        .overlay {
                            RoundedRectangle(cornerRadius: 7)
                                .stroke(store.displayMode == mode ? palette.primary.opacity(0.6) : palette.line)
                        }
                        .clipShape(RoundedRectangle(cornerRadius: 7))
                    }
                    .buttonStyle(.plain)
                }
            }

            Divider().overlay(palette.line)

            HStack(spacing: 6) {
                ForEach(CockpitThemeID.allCases) { themeID in
                    let isSelected = store.theme == themeID
                    Button {
                        store.setTheme(themeID, syncSkin: true)
                    } label: {
                        HStack(spacing: 5) {
                            Circle()
                                .fill(themeID.palette.primary)
                                .frame(width: 7, height: 7)
                            Text(themeID.label)
                                .font(.caption2.weight(.bold))
                                .lineLimit(1)
                                .minimumScaleFactor(0.75)
                        }
                        .foregroundStyle(isSelected ? themeID.palette.background : palette.text)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 6)
                        .frame(maxWidth: .infinity)
                        .background(isSelected ? themeID.palette.primary : palette.elevated)
                        .overlay {
                            RoundedRectangle(cornerRadius: 6)
                                .stroke(isSelected ? themeID.palette.primary : palette.line)
                        }
                        .clipShape(RoundedRectangle(cornerRadius: 6))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private var connectionLabel: some View {
        Group {
            switch store.connectionState {
            case .demo:
                ToolbarStatusLabel(status: "active", label: "DEMO")
            case .disconnected:
                ToolbarStatusLabel(status: "idle", label: "OFFLINE")
            case .loading:
                ProgressView().controlSize(.small)
            case .live:
                ToolbarStatusLabel(status: "live", label: store.transport.badgeLabel)
            case .stale:
                ToolbarStatusLabel(status: "stale")
            case .error:
                ToolbarStatusLabel(status: "error")
            }
        }
    }

    private struct ToolbarStatusLabel: View {
        let status: String
        var label: String? = nil
        @Environment(\.cockpitTheme) private var palette

        var body: some View {
            let color = palette.statusColor(status)
            HStack(spacing: 5) {
                Circle()
                    .fill(color)
                    .frame(width: 7, height: 7)
                Text(label ?? status.uppercased())
                    .font(.caption2.weight(.bold))
                    .lineLimit(1)
            }
            .foregroundStyle(color)
            .fixedSize(horizontal: true, vertical: false)
            .accessibilityElement(children: .combine)
        }
    }

    private var attentionPanel: some View {
        let visual = attentionVisual
        let waitingHost = activeWaitingHost
        let statusKey = waitingHost != nil ? "waiting" : (visual?.state ?? "error")
        let accentColor = palette.statusColor(statusKey)

        return Button { openDisplay(.vibe) } label: {
            OpsPanel {
                HStack(alignment: .top, spacing: 14) {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack(spacing: 8) {
                            Text(attentionTitle)
                                .font(largeCanvas ? .title3.weight(.semibold) : .headline)
                                .foregroundStyle(palette.text)
                            if waitingHost != nil {
                                StatusPill(status: "waiting", label: String(localized: "Needs input"))
                            }
                        }
                        Text(visual.map { LoadStatePalette.label(for: $0.state) } ?? "NO DATA")
                            .font(.system(size: min(52, heroMetricSize), weight: .semibold, design: .rounded))
                            .foregroundStyle(accentColor)
                            .lineLimit(1)
                            .minimumScaleFactor(0.65)
                        Text(attentionDescription)
                            .font(largeCanvas ? .body : .subheadline)
                            .foregroundStyle(waitingHost != nil ? palette.warn : palette.muted)
                    }
                    Spacer(minLength: 6)
                    Image(systemName: "arrow.up.right")
                        .font(.headline)
                        .foregroundStyle(palette.muted)
                }
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(attentionAccessibilityLabel)
    }

    private var codexMetrics: some View {
        OpsPanel("Codex activity") {
            Grid(horizontalSpacing: 14, verticalSpacing: 14) {
                GridRow {
                    MetricValue(
                        label: "1 minute",
                        value: MetricFormat.tps(store.status.codex.oneMinuteTps),
                        unit: "TPS",
                        color: palette.primary
                    )
                    MetricValue(
                        label: "Active",
                        value: MetricFormat.integer(store.status.codex.activeSessions),
                        unit: "sessions"
                    )
                }
                Divider().overlay(palette.line).gridCellColumns(2)
                GridRow {
                    MetricValue(
                        label: "CPU",
                        value: MetricFormat.percent(store.status.codex.cpuPercent),
                        unit: store.status.codex.cpuPercent == nil ? nil : "host avg",
                        color: cpuColor(store.status.codex.cpuPercent)
                    )
                    MetricValue(
                        label: "Machines",
                        value: "\(Int(store.status.codex.liveMachineCount))/\(Int(store.status.codex.machineCount))",
                        unit: "live"
                    )
                }
            }
            if activeHarnessLine != nil || (store.status.daily?.totalTokens ?? 0) > 0 {
                Divider().overlay(palette.line)
                HStack(spacing: 10) {
                    if let harnessLine = activeHarnessLine {
                        Text("\(String(localized: "Engines")): \(harnessLine)")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(palette.secondary)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 4)
                    if let totalTokens = store.status.daily?.totalTokens, totalTokens > 0 {
                        Text("\(String(localized: "Today")) \(MetricFormat.compactTokens(totalTokens))")
                            .font(.caption.monospacedDigit().weight(.semibold))
                            .foregroundStyle(palette.muted)
                            .lineLimit(1)
                    }
                }
            }
        }
    }

    private var networkPanel: some View {
        let network = store.displayNetwork
        return OpsPanel("Network") {
            HStack {
                MetricValue(
                    label: "Download",
                    value: MetricFormat.decimal(network.downloadMbps),
                    unit: "Mbps",
                    color: palette.secondary
                )
                Spacer()
                MetricValue(
                    label: "Upload",
                    value: MetricFormat.decimal(network.uploadMbps),
                    unit: "Mbps",
                    color: palette.accent
                )
            }
            NetworkMiniChart(points: network.history)
                .frame(height: 84)
        }
    }

    private func machineSummary(width: CGFloat, isAX: Bool) -> some View {
        let minColWidth: CGFloat = isAX ? 300 : 280
        let columns = width >= 540 && !isAX
            ? [GridItem(.adaptive(minimum: minColWidth, maximum: 480), spacing: 10)]
            : [GridItem(.flexible())]

        return OpsPanel(store.isFleet ? "Machines" : "Machine") {
            LazyVGrid(columns: columns, spacing: 10) {
                ForEach(store.status.machines.prefix(6)) { machine in
                    Button {
                        store.selectMachine(machine.machineId)
                        openDisplay(machine.pet != nil ? .pet : .vibe)
                    } label: {
                        HStack(spacing: 10) {
                            Image(systemName: machineIcon(machine.platform))
                                .foregroundStyle(palette.statusColor(machine.isAwaitingInput ? "waiting" : machine.status))
                                .frame(width: 24)
                            VStack(alignment: .leading, spacing: 3) {
                                Text(machine.machineName)
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(palette.text)
                                    .lineLimit(1)
                                Text(machine.harnessSummary.map { "\(machine.platform) · \($0)" } ?? machine.platform)
                                    .font(.caption)
                                    .foregroundStyle(palette.muted)
                                    .lineLimit(1)
                                    .minimumScaleFactor(0.8)
                            }
                            Spacer(minLength: 4)
                            VStack(alignment: .trailing, spacing: 3) {
                                Text("\(MetricFormat.tps(machine.oneMinute.tps)) TPS")
                                    .font(.subheadline.monospacedDigit())
                                    .foregroundStyle(palette.text)
                                    .lineLimit(1)
                                Text(machine.isAwaitingInput ? String(localized: "Needs input").uppercased() : LoadStatePalette.label(for: machine.loadVisualState.state))
                                    .font(.caption2.weight(.bold))
                                    .foregroundStyle(palette.statusColor(machine.isAwaitingInput ? "waiting" : machine.loadVisualState.state))
                            }
                        }
                        .padding(10)
                        .background(palette.elevated.opacity(0.65))
                        .overlay {
                            RoundedRectangle(cornerRadius: 8).stroke(palette.line)
                        }
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private var compactProviderLabel: String {
        guard store.isFleet else { return "DIRECT" }
        return store.displayScope == .fleet ? "FLEET" : "HOST"
    }

    private var activeWaitingHost: MachineStatus? {
        if store.isFleet, store.displayScope == .fleet {
            return store.status.waitingMachine
        }
        guard let selected = store.selectedMachine, selected.isAwaitingInput else { return nil }
        return selected
    }

    private var activeHarnessLine: String? {
        if store.isFleet, store.displayScope == .fleet {
            return store.status.harnessSummary
        }
        return store.selectedMachine?.harnessSummary ?? store.status.harnessSummary
    }

    private var attentionTitle: String {
        if store.isFleet, store.displayScope == .fleet {
            return String(localized: "Fleet activity")
        }
        return store.selectedMachine?.machineName ?? String(localized: "No machine")
    }

    private var attentionVisual: LoadVisualState? {
        if store.isFleet, store.displayScope == .fleet {
            return store.fleetLoadPresentation.visual
        }
        return store.selectedMachine?.loadVisualState
    }

    private var attentionDescription: String {
        if let waitingHost = activeWaitingHost {
            return String(localized: "Awaiting approval on \(waitingHost.machineName)")
        }
        if store.isFleet, store.displayScope == .fleet {
            return switch store.fleetLoadPresentation.visual.state {
            case "quiet": String(localized: "Fleet standing by")
            case "active": String(localized: "Nodes in motion")
            case "heavy": String(localized: "Parallel fleet work")
            case "constrained": String(localized: "Host pressure detected")
            default: String(localized: "Fleet activity")
            }
        }
        guard let machine = store.selectedMachine else {
            return String(localized: "Connect a server or use Demo Mode.")
        }
        return switch machine.loadVisualState.state {
        case "quiet": String(localized: "Codex is standing by.")
        case "active": String(localized: "Focused work is moving steadily.")
        case "heavy": String(localized: "Several work streams are active.")
        case "constrained": String(localized: "Host pressure is limiting active work.")
        default: String(localized: "Current development load.")
        }
    }

    private var attentionAccessibilityLabel: String {
        store.isFleet && store.displayScope == .fleet
            ? String(localized: "Open Fleet load display")
            : String(localized: "Open focused machine load display")
    }

    private func cpuColor(_ cpu: Double?) -> Color {
        guard let cpu else { return palette.muted }
        if cpu >= 88 { return palette.danger }
        if cpu >= 72 { return palette.warn }
        return palette.text
    }
}

struct NetworkMiniChart: View {
    let points: [NetworkHistoryPoint]
    @Environment(\.cockpitTheme) private var palette

    var body: some View {
        VStack(spacing: 5) {
            NetworkSeriesChart(
                points: points,
                keyPath: \.downloadMbps,
                color: palette.secondary
            )
            NetworkSeriesChart(
                points: points,
                keyPath: \.uploadMbps,
                color: palette.accent
            )
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Download and upload throughput trends")
    }
}

private struct NetworkSeriesChart: View {
    let points: [NetworkHistoryPoint]
    let keyPath: KeyPath<NetworkHistoryPoint, Double>
    let color: Color

    var body: some View {
        Chart(points) { point in
            LineMark(
                x: .value("Time", point.at),
                y: .value("Throughput", point[keyPath: keyPath])
            )
            .foregroundStyle(color)
            .interpolationMethod(.catmullRom)
        }
        .chartYScale(domain: 0...scale)
        .chartXAxis(.hidden)
        .chartYAxis(.hidden)
        .chartLegend(.hidden)
    }

    private var scale: Double {
        max(1, points.map { $0[keyPath: keyPath] }.max() ?? 1) * 1.12
    }
}

func machineIcon(_ platform: String) -> String {
    switch platform.lowercased() {
    case let value where value.contains("mac"): "macbook"
    case let value where value.contains("windows"): "desktopcomputer"
    case let value where value.contains("linux"): "server.rack"
    default: "desktopcomputer"
    }
}
