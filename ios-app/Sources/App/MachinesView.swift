import SwiftUI

struct MachinesView: View {
    @Bindable var store: OPLFleetCockpitStore
    let openDisplay: (DisplayMode) -> Void
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.cockpitTheme) private var palette

    @State private var inspectedMachineID: String? = nil

    private var machines: [MachineStatus] {
        store.status.machines.sorted {
            let left = priority($0)
            let right = priority($1)
            if left != right { return left < right }
            return $0.loadVisualState.score > $1.loadVisualState.score
        }
    }

    private var inspectedMachine: MachineStatus? {
        if let inspectedMachineID,
           let matched = machines.first(where: { $0.machineId == inspectedMachineID }) {
            return matched
        }
        return store.selectedMachine ?? machines.first
    }

    var body: some View {
        GeometryReader { proxy in
            let isAX = dynamicTypeSize.isAccessibilitySize
            let useSplitInspector = proxy.size.width >= 820 && !isAX && !machines.isEmpty

            if useSplitInspector {
                HStack(spacing: 0) {
                    NavigationStack {
                        gridBody(width: proxy.size.width - 340, isAX: isAX, splitSelection: true)
                            .navigationTitle(store.isFleet ? "Machines" : "Machine")
                    }
                    .frame(maxWidth: .infinity)

                    Divider().overlay(palette.line)

                    if let machine = inspectedMachine {
                        MachineDetailView(
                            machine: machine,
                            serverURL: OPLFleetCockpitClient.normalizedServerURL(store.serverAddress),
                            onFocus: {
                                store.selectMachine(machine.machineId)
                            },
                            onOpenPet: {
                                store.selectMachine(machine.machineId)
                                openDisplay(.pet)
                            }
                        )
                        .frame(width: 340)
                        .background(palette.background)
                    }
                }
            } else {
                NavigationStack {
                    gridBody(width: proxy.size.width, isAX: isAX, splitSelection: false)
                        .navigationTitle(store.isFleet ? "Machines" : "Machine")
                        .navigationDestination(for: MachineStatus.self) { machine in
                            MachineDetailView(
                                machine: machine,
                                serverURL: OPLFleetCockpitClient.normalizedServerURL(store.serverAddress),
                                onFocus: {
                                    store.selectMachine(machine.machineId)
                                },
                                onOpenPet: {
                                    store.selectMachine(machine.machineId)
                                    openDisplay(.pet)
                                }
                            )
                        }
                }
            }
        }
        .background(palette.background)
    }

    @ViewBuilder
    private func gridBody(width: CGFloat, isAX: Bool, splitSelection: Bool) -> some View {
        let minCardWidth: CGFloat = isAX ? 320 : 276
        let columns = [GridItem(.adaptive(minimum: min(minCardWidth, max(220, width - 32)), maximum: 460), spacing: 12)]

        ScrollView {
            LazyVGrid(columns: columns, spacing: 12) {
                ForEach(machines) { machine in
                    let focused = store.selectedMachine?.machineId == machine.machineId
                    let selectedInSplit = splitSelection && inspectedMachine?.machineId == machine.machineId
                    if splitSelection {
                        Button {
                            inspectedMachineID = machine.machineId
                        } label: {
                            MachineCard(machine: machine, isFocused: focused, isSelected: selectedInSplit)
                        }
                        .buttonStyle(.plain)
                    } else {
                        NavigationLink(value: machine) {
                            MachineCard(machine: machine, isFocused: focused, isSelected: false)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
        }
        .refreshable { await store.refresh() }
        .background(palette.background)
        .overlay {
            if machines.isEmpty {
                ContentUnavailableView(
                    "No machines",
                    systemImage: "desktopcomputer.trianglebadge.exclamationmark",
                    description: Text("No Codex hosts are reporting to this server.")
                )
            }
        }
    }

    private func priority(_ machine: MachineStatus) -> Int {
        switch machine.status {
        case "error": return 0
        case "stale": return 1
        default:
            if machine.isAwaitingInput { return 1 }
            return machine.loadVisualState.state == "constrained" ? 2 : 3
        }
    }
}

private struct MachineCard: View {
    let machine: MachineStatus
    let isFocused: Bool
    let isSelected: Bool
    @Environment(\.cockpitTheme) private var palette

    var body: some View {
        let stateKey = machine.isAwaitingInput ? "waiting" : (machine.status == "live" ? machine.loadVisualState.state : machine.status)
        let accentColor = palette.statusColor(stateKey)

        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 10) {
                Image(systemName: machineIcon(machine.platform))
                    .font(.title3)
                    .foregroundStyle(accentColor)
                    .frame(width: 28)
                VStack(alignment: .leading, spacing: 2) {
                    HStack(spacing: 6) {
                        Text(machine.machineName)
                            .font(.headline)
                            .foregroundStyle(palette.text)
                            .lineLimit(1)
                        if isFocused {
                            Image(systemName: "scope")
                                .font(.caption)
                                .foregroundStyle(palette.primary)
                                .accessibilityLabel("Focused machine")
                        }
                    }
                    Text(machine.harnessSummary.map { "\(machine.platform) · \($0)" } ?? machine.platform)
                        .font(.caption)
                        .foregroundStyle(palette.muted)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
                Spacer(minLength: 6)
                Text(secondaryState)
                    .font(.caption2.weight(.bold))
                    .foregroundStyle(accentColor)
                Image(systemName: "chevron.right")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(palette.muted)
            }

            Divider().overlay(palette.line)

            HStack(alignment: .bottom, spacing: 14) {
                cardMetric(
                    "TPS",
                    MetricFormat.tps(machine.oneMinute.tps),
                    color: palette.primary,
                    primary: true
                )
                cardMetric("Active", MetricFormat.integer(machine.activeSessions))
                cardMetric("CPU", MetricFormat.percent(machine.cpuPercent))
            }

            Divider().overlay(palette.line)

            HStack(alignment: .bottom, spacing: 14) {
                cardMetric("5 min", MetricFormat.tps(machine.fiveMinutes.tps), compact: true)
                cardMetric("Memory", MetricFormat.percent(machine.memoryPercent), compact: true)
                cardMetric("Cache", MetricFormat.percent(machine.cachePercent), compact: true)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, minHeight: 196, alignment: .topLeading)
        .background(isSelected ? palette.elevated : palette.surface)
        .overlay {
            RoundedRectangle(cornerRadius: 10)
                .stroke(isSelected ? palette.secondary : (isFocused ? palette.primary.opacity(0.5) : palette.line), lineWidth: isSelected ? 1.6 : 1)
        }
        .clipShape(RoundedRectangle(cornerRadius: 10))
        .accessibilityElement(children: .combine)
    }

    private func cardMetric(
        _ label: String,
        _ value: String,
        color: Color? = nil,
        primary: Bool = false,
        compact: Bool = false
    ) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(label.uppercased())
                .font(.caption2.weight(.semibold))
                .foregroundStyle(palette.muted)
                .lineLimit(1)
            Text(value)
                .font(.system(
                    primary ? .title2 : (compact ? .headline : .title3),
                    design: .rounded,
                    weight: .semibold
                ))
                .foregroundStyle(color ?? palette.text)
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.65)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var secondaryState: String {
        if machine.isAwaitingInput {
            return "WAIT"
        }
        return machine.status == "live"
            ? LoadStatePalette.label(for: machine.loadVisualState.state)
            : machine.status.uppercased()
    }
}

struct MachineDetailView: View {
    let machine: MachineStatus
    let serverURL: URL?
    let onFocus: () -> Void
    let onOpenPet: () -> Void
    @Environment(\.cockpitTheme) private var palette

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                OpsPanel {
                    HStack {
                        VStack(alignment: .leading, spacing: 6) {
                            Text(machine.machineName)
                                .font(.title3.weight(.bold))
                                .foregroundStyle(palette.text)
                                .lineLimit(1)
                            Text(machine.platform.uppercased())
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(palette.muted)
                            Text(machine.isAwaitingInput ? String(localized: "Needs input").uppercased() : LoadStatePalette.label(for: machine.loadVisualState.state))
                                .font(.system(.largeTitle, design: .rounded, weight: .semibold))
                                .foregroundStyle(palette.statusColor(machine.isAwaitingInput ? "waiting" : machine.loadVisualState.state))
                                .minimumScaleFactor(0.65)
                                .lineLimit(1)
                        }
                        Spacer()
                        StatusPill(status: machine.isAwaitingInput ? "waiting" : machine.status)
                    }
                    HStack(spacing: 8) {
                        Button(action: onFocus) {
                            Label {
                                Text("Use for Display")
                                    .lineLimit(1)
                                    .minimumScaleFactor(0.75)
                            } icon: {
                                Image(systemName: "scope")
                            }
                        }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.small)

                        Button(action: onOpenPet) {
                            Label {
                                Text("Open Pet Stage")
                                    .lineLimit(1)
                                    .minimumScaleFactor(0.75)
                            } icon: {
                                Image(systemName: "bird")
                            }
                        }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                    }
                }

                OpsPanel("Current work") {
                    metricGrid
                }

                if let harnesses = machine.harnesses, !harnesses.isEmpty {
                    OpsPanel("Engines") {
                        VStack(spacing: 8) {
                            ForEach(harnesses.keys.sorted(), id: \.self) { key in
                                if let entry = harnesses[key] {
                                    HStack {
                                        Text(HarnessShortCode.displayLabel(for: key))
                                            .font(.caption.weight(.bold).monospaced())
                                            .foregroundStyle(palette.id.harnessColor(for: key))
                                        Spacer()
                                        Text("\(MetricFormat.tps(entry.effectiveTps)) TPS")
                                            .font(.caption.monospacedDigit().weight(.semibold))
                                            .foregroundStyle(palette.text)
                                        Text("×\(Int((entry.activeSessions ?? 0).rounded()))")
                                            .font(.caption.monospacedDigit())
                                            .foregroundStyle(palette.muted)
                                    }
                                }
                            }
                        }
                    }
                }

                if machine.pet != nil {
                    OpsPanel("Companion") {
                        PetStageView(
                            machine: machine,
                            serverURL: serverURL,
                            paused: false,
                            allowPatrol: false,
                            showChrome: false
                        )
                        .frame(height: 190)
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                    }
                }

                if machine.cpuPercent == nil {
                    Label(
                        "CPU telemetry is not reported by this host. OPL Fleet Cockpit keeps it unknown instead of treating it as zero.",
                        systemImage: "info.circle"
                    )
                    .font(.footnote)
                    .foregroundStyle(palette.muted)
                    .padding(12)
                }
            }
            .padding(16)
        }
        .background(palette.background)
        .navigationTitle(machine.machineName)
        .navigationBarTitleDisplayMode(.inline)
    }

    private var metricGrid: some View {
        Grid(horizontalSpacing: 12, verticalSpacing: 14) {
            GridRow {
                MetricValue(
                    label: "1 minute",
                    value: MetricFormat.tps(machine.oneMinute.tps),
                    unit: "TPS",
                    color: palette.primary
                )
                MetricValue(
                    label: "5 minute",
                    value: MetricFormat.tps(machine.fiveMinutes.tps),
                    unit: "TPS"
                )
            }
            Divider().overlay(palette.line).gridCellColumns(2)
            GridRow {
                MetricValue(
                    label: "Active",
                    value: MetricFormat.integer(machine.activeSessions),
                    unit: "sessions"
                )
                MetricValue(
                    label: "CPU",
                    value: MetricFormat.percent(machine.cpuPercent),
                    unit: machine.cpuPercent == nil ? nil : "host"
                )
            }
            Divider().overlay(palette.line).gridCellColumns(2)
            GridRow {
                MetricValue(
                    label: "Memory",
                    value: MetricFormat.percent(machine.memoryPercent),
                    unit: machine.memoryPercent == nil ? nil : "host"
                )
                MetricValue(
                    label: "Cache",
                    value: MetricFormat.percent(machine.cachePercent),
                    unit: "input"
                )
            }
        }
    }
}
