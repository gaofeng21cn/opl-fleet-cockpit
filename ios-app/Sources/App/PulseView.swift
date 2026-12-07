import SwiftUI

struct PulseView: View {
    let status: AmbientStatus
    let network: NetworkStatus
    let fleet: FleetLoadPresentation
    let selectedMachine: MachineStatus?
    let hostHistory: [LoadHistoryPoint]
    let fleetHistory: [LoadHistoryPoint]
    let displayScope: DisplayScope
    let isFleet: Bool
    let paused: Bool
    let onSelectMachine: (String) -> Void
    let onOpenMachines: () -> Void

    @Environment(\.cockpitTheme) private var palette
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var largeCanvas: Bool { horizontalSizeClass == .regular }
    private var scopedFleet: Bool { isFleet && displayScope == .fleet }

    private var activeTps: Double {
        scopedFleet ? fleet.oneMinuteTps : (selectedMachine?.effectiveTps ?? status.codex.oneMinuteTps)
    }

    private var fiveMinuteTps: Double {
        scopedFleet ? fleet.fiveMinuteTps : (selectedMachine?.fiveMinutes.tps ?? status.codex.fiveMinuteTps)
    }

    private var activeCache: Double {
        scopedFleet ? (status.fleet?.cachePercent ?? status.codex.cachePercent) : (selectedMachine?.cachePercent ?? status.codex.cachePercent)
    }

    private var activeCpu: Double? {
        scopedFleet ? fleet.cpuPercent : selectedMachine?.cpuPercent
    }

    private var activeMem: Double? {
        scopedFleet ? (status.fleet?.memoryPercent ?? status.codex.memoryPercent) : selectedMachine?.memoryPercent
    }

    private var activeDownload: Double? {
        scopedFleet ? network.downloadMbps : (selectedMachine?.network?.downloadMbps ?? network.downloadMbps)
    }

    private var activeUpload: Double? {
        scopedFleet ? network.uploadMbps : (selectedMachine?.network?.uploadMbps ?? network.uploadMbps)
    }

    private var tpsValues: [Double] {
        if scopedFleet {
            return fleetHistory.map(\.tps)
        }
        return hostHistory.map(\.tps)
    }

    var body: some View {
        GeometryReader { proxy in
            let showRail = proxy.size.width >= 760 && !dynamicTypeSize.isAccessibilitySize
            let stackKPIs = proxy.size.width < 430 || dynamicTypeSize.isAccessibilitySize
            ScrollView {
                VStack(spacing: 12) {
                    topStrip(compact: stackKPIs)

                    HStack(alignment: .top, spacing: 12) {
                        VStack(spacing: 12) {
                            scopeCard
                                .frame(height: max(210, min(360, proxy.size.height * 0.50)))
                            bottomStrip(compact: stackKPIs)
                        }
                        .frame(maxWidth: .infinity)

                        if showRail {
                            nodesRail
                                .frame(width: 228)
                        }
                    }
                }
                .padding(largeCanvas ? 16 : 12)
            }
        }
        .background(palette.background)
    }

    @ViewBuilder
    private func topStrip(compact: Bool) -> some View {
        let cols = compact
            ? [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)]
            : [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)]

        LazyVGrid(columns: cols, spacing: 8) {
            PulseStatCell(label: "DOWNLOAD", value: MetricFormat.decimal(activeDownload), unit: "Mbps", color: palette.secondary)
            PulseStatCell(label: "UPLOAD", value: MetricFormat.decimal(activeUpload), unit: "Mbps", color: palette.accent)
            PulseStatCell(label: scopedFleet ? "FLEET TPS" : "HOST TPS", value: MetricFormat.tps(activeTps), unit: "t/s", color: palette.primary)
            if scopedFleet {
                let lat = network.latencyMs
                PulseStatCell(
                    label: "LATENCY",
                    value: MetricFormat.decimal(lat),
                    unit: lat == nil ? "" : "ms",
                    color: (lat ?? 0) >= 80 ? palette.warn : palette.text
                )
            } else {
                let rpm = selectedMachine?.oneMinute.requests ?? 0
                PulseStatCell(label: "HOST RPM", value: MetricFormat.integer(rpm), unit: "req/m", color: palette.primary)
            }
        }
    }

    private var scopeCard: some View {
        let dlValues = network.history.map(\.downloadMbps)
        let ulValues = network.history.map(\.uploadMbps)

        return ZStack(alignment: .topLeading) {
            OscilloscopeCanvasView(
                primaryValues: dlValues,
                secondaryValues: ulValues,
                overlayValues: tpsValues,
                palette: palette,
                paused: paused,
                reduceMotion: reduceMotion
            )

            HStack(spacing: 10) {
                legendChip("DL", color: palette.secondary)
                legendChip("UL", color: palette.accent)
                legendChip("TPS", color: palette.primary)
                Spacer(minLength: 4)
                Text(scopedFleet ? (network.source?.uppercased() ?? "GATEWAY") : (selectedMachine?.machineName.uppercased() ?? "HOST"))
                    .font(.caption2.weight(.bold).monospaced())
                    .foregroundStyle(palette.muted)
                    .lineLimit(1)
            }
            .padding(10)
            .background(palette.background.opacity(0.66))
        }
        .background(palette.surface)
        .overlay {
            RoundedRectangle(cornerRadius: 10).stroke(palette.line)
        }
        .clipShape(RoundedRectangle(cornerRadius: 10))
    }

    @ViewBuilder
    private func bottomStrip(compact: Bool) -> some View {
        let cpuText = activeCpu.map { "\(Int($0.rounded()))" } ?? "—"
        let memText = activeMem.map { "\(Int($0.rounded()))" } ?? "—"
        let cpuColor: Color = (activeCpu ?? 0) >= 88 ? palette.danger : (activeCpu ?? 0) >= 75 ? palette.warn : palette.text

        let cols = compact
            ? [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)]
            : [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)]

        LazyVGrid(columns: cols, spacing: 8) {
            PulseFactCell(label: "5M TPS", value: MetricFormat.tps(fiveMinuteTps), color: palette.text)
            PulseFactCell(label: "CACHE", value: "\(Int(activeCache.rounded()))%", color: palette.primary)
            PulseFactCell(label: "CPU / MEM", value: "\(cpuText)/\(memText)%", color: cpuColor)
            if scopedFleet {
                PulseFactCell(label: "CLIENTS", value: network.clients.map { MetricFormat.integer($0) } ?? "—", color: palette.text)
            } else {
                let sess = Int((selectedMachine?.effectiveSessions ?? 0).rounded())
                PulseFactCell(label: "SESSIONS", value: sess > 0 ? "×\(sess)" : "0", color: palette.text)
            }
        }
    }

    private var nodesRail: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Text("NODES (\(status.machines.count))")
                    .font(.caption.weight(.bold))
                    .foregroundStyle(palette.muted)
                Spacer()
                Button("ALL", action: onOpenMachines)
                    .font(.caption2.weight(.bold))
                    .foregroundStyle(palette.secondary)
            }
            Divider().overlay(palette.line)
            ForEach(status.machines.prefix(6)) { machine in
                Button {
                    onSelectMachine(machine.machineId)
                } label: {
                    HStack(spacing: 8) {
                        Circle()
                            .fill(palette.statusColor(machine.isAwaitingInput ? "waiting" : machine.status))
                            .frame(width: 7, height: 7)
                        Text(machine.machineName)
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(palette.text)
                            .lineLimit(1)
                        Spacer(minLength: 4)
                        Text(machine.isAwaitingInput ? "WAIT" : MetricFormat.tpsShort(machine.effectiveTps))
                            .font(.caption.weight(.bold).monospacedDigit())
                            .foregroundStyle(machine.isAwaitingInput ? palette.warn : palette.primary)
                    }
                    .padding(.vertical, 6)
                    .padding(.horizontal, 8)
                    .background(selectedMachine?.machineId == machine.machineId ? palette.elevated : palette.background.opacity(0.45))
                    .clipShape(RoundedRectangle(cornerRadius: 6))
                }
                .buttonStyle(.plain)
            }
        }
        .padding(12)
        .background(palette.surface)
        .overlay {
            RoundedRectangle(cornerRadius: 10).stroke(palette.line)
        }
        .clipShape(RoundedRectangle(cornerRadius: 10))
    }

    private func legendChip(_ title: String, color: Color) -> some View {
        HStack(spacing: 4) {
            RoundedRectangle(cornerRadius: 1)
                .fill(color)
                .frame(width: 10, height: 3)
            Text(title)
                .font(.caption2.weight(.bold).monospaced())
                .foregroundStyle(palette.text)
        }
    }
}

private struct PulseStatCell: View {
    let label: String
    let value: String
    let unit: String
    let color: Color
    @Environment(\.cockpitTheme) private var palette

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label)
                .font(.caption2.weight(.semibold))
                .foregroundStyle(palette.muted)
                .lineLimit(1)
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(value)
                    .font(.system(.title3, design: .rounded, weight: .bold))
                    .foregroundStyle(color)
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.65)
                if !unit.isEmpty {
                    Text(unit)
                        .font(.caption2.weight(.medium))
                        .foregroundStyle(palette.muted)
                }
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(palette.surface)
        .overlay {
            RoundedRectangle(cornerRadius: 8).stroke(palette.line)
        }
        .clipShape(RoundedRectangle(cornerRadius: 8))
    }
}

private struct PulseFactCell: View {
    let label: String
    let value: String
    let color: Color
    @Environment(\.cockpitTheme) private var palette

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(label)
                .font(.caption2.weight(.semibold))
                .foregroundStyle(palette.muted)
                .lineLimit(1)
            Text(value)
                .font(.system(.subheadline, design: .monospaced, weight: .bold))
                .foregroundStyle(color)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(palette.surface)
        .overlay {
            RoundedRectangle(cornerRadius: 8).stroke(palette.line)
        }
        .clipShape(RoundedRectangle(cornerRadius: 8))
    }
}

private struct OscilloscopeCanvasView: View {
    let primaryValues: [Double]
    let secondaryValues: [Double]
    let overlayValues: [Double]
    let palette: CockpitThemePalette
    let paused: Bool
    let reduceMotion: Bool

    @State private var startedAt = Date.now

    var body: some View {
        TimelineView(.animation(minimumInterval: reduceMotion ? 0.5 : 1.0 / 24.0, paused: paused)) { timeline in
            let elapsed = timeline.date.timeIntervalSince(startedAt)
            Canvas { context, size in
                drawScope(in: &context, size: size, elapsed: elapsed)
            }
        }
    }

    private func drawScope(in context: inout GraphicsContext, size: CGSize, elapsed: Double) {
        let w = size.width
        let h = size.height
        guard w > 20, h > 20 else { return }

        // Background + Phosphor grid
        context.fill(Path(CGRect(origin: .zero, size: size)), with: .color(palette.background))
        let topPad = 34.0
        let bottomPad = 14.0
        let plotH = max(40.0, h - topPad - bottomPad)

        for row in 0...4 {
            let y = topPad + (Double(row) / 4.0) * plotH
            context.fill(Path(CGRect(x: 0, y: y, width: w, height: 1)), with: .color(palette.grid.opacity(0.42)))
        }
        for col in 0...6 {
            let x = (Double(col) / 6.0) * w
            context.fill(Path(CGRect(x: x, y: topPad, width: 1, height: plotH)), with: .color(palette.grid.opacity(0.32)))
        }

        let hasAny = primaryValues.count > 1 || overlayValues.count > 1
        guard hasAny else {
            context.draw(
                Text("COLLECTING TELEMETRY SAMPLES")
                    .font(.caption.weight(.semibold).monospaced())
                    .foregroundColor(palette.muted),
                at: CGPoint(x: w * 0.5, y: topPad + plotH * 0.5),
                anchor: .center
            )
            return
        }

        let netMax = max(1.0, (primaryValues + secondaryValues).max() ?? 1.0) * 1.15
        let tpsMax = max(1.0, overlayValues.max() ?? 1.0) * 1.15

        drawSeries(in: &context, values: secondaryValues, maxValue: netMax, width: w, topPad: topPad, plotH: plotH, color: palette.accent, fillAlpha: 0.08, elapsed: elapsed)
        drawSeries(in: &context, values: primaryValues, maxValue: netMax, width: w, topPad: topPad, plotH: plotH, color: palette.secondary, fillAlpha: 0.14, elapsed: elapsed)
        drawSeries(in: &context, values: overlayValues, maxValue: tpsMax, width: w, topPad: topPad, plotH: plotH, color: palette.primary, fillAlpha: 0.10, elapsed: elapsed)
    }

    private func drawSeries(
        in context: inout GraphicsContext,
        values: [Double],
        maxValue: Double,
        width: Double,
        topPad: Double,
        plotH: Double,
        color: Color,
        fillAlpha: Double,
        elapsed: Double
    ) {
        guard values.count > 1 else { return }
        var line = Path()
        var area = Path()
        let count = values.count

        var lastPoint = CGPoint.zero
        for (idx, val) in values.enumerated() {
            let x = (Double(idx) / Double(count - 1)) * width
            let ratio = min(1, max(0, val / maxValue))
            let y = topPad + plotH * (1 - ratio)
            let pt = CGPoint(x: x, y: y)
            if idx == 0 {
                line.move(to: pt)
                area.move(to: CGPoint(x: x, y: topPad + plotH))
                area.addLine(to: pt)
            } else {
                line.addLine(to: pt)
                area.addLine(to: pt)
            }
            lastPoint = pt
        }
        area.addLine(to: CGPoint(x: width, y: topPad + plotH))
        area.closeSubpath()

        context.fill(
            area,
            with: .linearGradient(
                Gradient(colors: [color.opacity(fillAlpha), .clear]),
                startPoint: CGPoint(x: 0, y: topPad),
                endPoint: CGPoint(x: 0, y: topPad + plotH)
            )
        )
        context.stroke(line, with: .color(color), style: StrokeStyle(lineWidth: 2, lineCap: .round, lineJoin: .round))

        let pulse = reduceMotion ? 0.5 : (0.5 + 0.5 * sin(elapsed * 4.5))
        let r = 3.0 + pulse * 2.5
        context.fill(
            Path(ellipseIn: CGRect(x: lastPoint.x - r, y: lastPoint.y - r, width: r * 2, height: r * 2)),
            with: .color(color.opacity(0.35))
        )
        context.fill(
            Path(ellipseIn: CGRect(x: lastPoint.x - 2.5, y: lastPoint.y - 2.5, width: 5, height: 5)),
            with: .color(color)
        )
    }
}
