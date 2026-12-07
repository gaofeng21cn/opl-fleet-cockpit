import SwiftUI

struct MatrixCockpitView: View {
    let status: AmbientStatus
    let liveMatrix: MatrixLiveSnapshot
    let selectedMachine: MachineStatus?
    let displayScope: DisplayScope
    let isFleet: Bool
    @Binding var viewMode: MatrixViewMode
    let paused: Bool
    let onSelectMachine: (String) -> Void

    @Environment(\.cockpitTheme) private var palette
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @State private var slots: [MatrixPaneSlot] = []
    @State private var buffers: [String: [MatrixBufferLine]] = [:]
    @State private var seqByPane: [String: Int] = [:]
    @State private var pinnedIds: Set<String> = []
    @State private var lockedRadarMachineId: String? = nil
    @State private var tickSeq: Int = 0
    @State private var radarState = RadarAnimationState()

    private struct RadarRainColumn {
        let side: Bool
        let slot: Int
        var y: Double
        let speed: Double
        let seed: Int
    }

    private final class RadarAnimationState {
        var sweepAngle: Double = MatrixCockpitModel.normalizeAngle(-.pi / 2)
        var coreAngle: Double = 0
        var elapsedTotal: Double = 0
        var lastDate: Date? = nil
        var nodeBlips: [String: Date] = [:]
        var rainCols: [RadarRainColumn] = (0..<14).map { idx in
            RadarRainColumn(
                side: idx < 7,
                slot: idx % 7,
                y: Double((idx * 79) % 460),
                speed: Double(14 + (idx % 4) * 7),
                seed: idx * 17
            )
        }
    }

    private var showRadar: Bool {
        switch viewMode {
        case .radar: true
        case .wall: false
        case .auto: slots.isEmpty
        }
    }

    private var hasLiveCli: Bool {
        slots.contains { $0.stream.kind == .cli }
    }

    var body: some View {
        VStack(spacing: 0) {
            hudBar
            Divider().overlay(palette.line)

            GeometryReader { proxy in
                let useBspWall = proxy.size.width >= 520
                ZStack {
                    if showRadar {
                        radarView(size: proxy.size)
                    } else if useBspWall {
                        bspWall(size: proxy.size)
                    } else {
                        compactStackedWall
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .background(palette.background)
        .onAppear { reconcileStreams(emitTick: false) }
        .onChange(of: status.generatedAt) { _, _ in reconcileStreams(emitTick: true) }
        .onChange(of: liveMatrix.updatedAt) { _, _ in reconcileStreams(emitTick: false) }
        .onChange(of: displayScope) { _, _ in reconcileStreams(emitTick: false) }
        .onChange(of: selectedMachine?.machineId) { _, _ in reconcileStreams(emitTick: false) }
        .onChange(of: viewMode) { _, _ in reconcileStreams(emitTick: false) }
        .task(id: paused) {
            guard !paused else { return }
            while !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(1_250))
                guard !Task.isCancelled else { return }
                reconcileStreams(emitTick: true)
            }
        }
    }

    private var hudBar: some View {
        HStack(spacing: 10) {
            Picker("Matrix mode", selection: $viewMode) {
                ForEach(MatrixViewMode.allCases) { mode in
                    Text(mode.label).tag(mode)
                }
            }
            .pickerStyle(.segmented)
            .frame(maxWidth: 220)

            Text(showRadar ? "RADAR" : (hasLiveCli ? "LIVE CLI" : "TELEMETRY"))
                .font(.caption2.weight(.bold).monospaced())
                .foregroundStyle(showRadar ? palette.secondary : palette.primary)
                .padding(.horizontal, 7)
                .padding(.vertical, 3)
                .background((showRadar ? palette.secondary : palette.primary).opacity(0.14))
                .clipShape(RoundedRectangle(cornerRadius: 4))

            Spacer(minLength: 4)

            Text(showRadar ? "\(status.machines.count) NODES" : "\(slots.count) PANES")
                .font(.caption2.weight(.semibold).monospacedDigit())
                .foregroundStyle(palette.muted)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(palette.surface.opacity(0.76))
    }

    @ViewBuilder
    private func bspWall(size: CGSize) -> some View {
        let aspect = max(0.2, size.width / max(1, size.height))
        let rects = MatrixCockpitModel.computeCockpitBspRects(ids: slots.map(\.id), aspect: aspect)
        let rectMap = Dictionary(uniqueKeysWithValues: rects.map { ($0.id, $0) })
        let pad: CGFloat = slots.count >= 6 ? 3 : 5

        ZStack(alignment: .topLeading) {
            ForEach(slots) { slot in
                if let rect = rectMap[slot.id] {
                    let frameW = max(80, size.width * (rect.w / 100.0) - pad * 2)
                    let frameH = max(80, size.height * (rect.h / 100.0) - pad * 2)
                    let offsetX = size.width * (rect.x / 100.0) + pad
                    let offsetY = size.height * (rect.y / 100.0) + pad

                    MatrixTerminalPaneView(
                        slot: slot,
                        lines: buffers[slot.id] ?? [],
                        dense: slots.count >= 4,
                        paused: paused,
                        reduceMotion: reduceMotion,
                        onTogglePin: { togglePin(slot.id) },
                        onSelectMachine: onSelectMachine
                    )
                    .frame(width: frameW, height: frameH)
                    .offset(x: offsetX, y: offsetY)
                }
            }
        }
        .frame(width: size.width, height: size.height, alignment: .topLeading)
        .animation(reduceMotion ? nil : .easeInOut(duration: 0.24), value: slots.map(\.id))
    }

    private var compactStackedWall: some View {
        ScrollView {
            LazyVStack(spacing: 10) {
                ForEach(slots) { slot in
                    MatrixTerminalPaneView(
                        slot: slot,
                        lines: buffers[slot.id] ?? [],
                        dense: false,
                        paused: paused,
                        reduceMotion: reduceMotion,
                        onTogglePin: { togglePin(slot.id) },
                        onSelectMachine: onSelectMachine
                    )
                    .frame(minHeight: 170, maxHeight: 220)
                }
            }
            .padding(10)
        }
    }

    private func radarView(size: CGSize) -> some View {
        TimelineView(.animation(minimumInterval: reduceMotion ? 0.5 : 1.0 / 30.0, paused: paused)) { timeline in
            let now = timeline.date
            Canvas { context, canvasSize in
                drawRadar(in: &context, size: canvasSize, now: now)
            }
            .contentShape(Rectangle())
            .gesture(
                SpatialTapGesture()
                    .onEnded { value in
                        handleRadarTap(at: value.location, size: size)
                    }
            )
        }
    }

    private func handleRadarTap(at point: CGPoint, size: CGSize) {
        let cx = size.width * 0.5
        let cy = size.height * 0.5
        let baseR = max(66.0, min(size.width, size.height) * 0.37)
        let machines = status.machines
        for (idx, m) in machines.enumerated() {
            let isLive = m.status == "live"
            let ring = isLive ? 0.54 : 0.86
            let nodeAngle = MatrixCockpitModel.normalizeAngle(-0.65 + (Double(idx) / Double(max(1, machines.count))) * .pi * 2)
            let nx = cx + cos(nodeAngle) * baseR * ring
            let ny = cy + sin(nodeAngle) * baseR * ring
            if hypot(point.x - nx, point.y - ny) <= 28 {
                if lockedRadarMachineId == m.machineId {
                    lockedRadarMachineId = nil
                } else {
                    lockedRadarMachineId = m.machineId
                    onSelectMachine(m.machineId)
                }
                return
            }
        }
        lockedRadarMachineId = nil
    }

    private func drawRadar(in context: inout GraphicsContext, size: CGSize, now: Date) {
        let w = size.width
        let h = size.height
        guard w > 20, h > 20 else { return }

        let dt = radarState.lastDate.map { max(0, min(0.05, now.timeIntervalSince($0))) } ?? 0.016
        radarState.lastDate = now

        let animate = !reduceMotion && !paused
        let prevSweep = radarState.sweepAngle
        if animate {
            radarState.sweepAngle = MatrixCockpitModel.advanceRadarSweep(prevAngle: prevSweep, dtSec: dt, periodSec: 5.0)
            radarState.coreAngle = MatrixCockpitModel.normalizeAngle(radarState.coreAngle - dt * 0.58)
            radarState.elapsedTotal += dt
        }

        context.fill(Path(CGRect(origin: .zero, size: size)), with: .color(palette.background))
        let cx = w * 0.5
        let cy = h * 0.5
        let baseR = max(66.0, min(w, h) * 0.37)

        // Perspective grid
        let step = 38.0
        var gx = cx.truncatingRemainder(dividingBy: step)
        while gx < w {
            context.fill(Path(CGRect(x: gx, y: 0, width: 1, height: h)), with: .color(palette.grid.opacity(0.45)))
            gx += step
        }
        var gy = cy.truncatingRemainder(dividingBy: step)
        while gy < h {
            context.fill(Path(CGRect(x: 0, y: gy, width: w, height: 1)), with: .color(palette.grid.opacity(0.45)))
            gy += step
        }

        // Edge hex depth rain
        if animate && w >= 420 {
            let chars = Array("0123456789ABCDEF#/+:")
            for i in radarState.rainCols.indices {
                radarState.rainCols[i].y = (radarState.rainCols[i].y + radarState.rainCols[i].speed * dt * 1.45).truncatingRemainder(dividingBy: h + 90)
                let col = radarState.rainCols[i]
                let x = col.side ? 10.0 + Double(col.slot) * 10.0 : w - 18.0 - Double(col.slot) * 10.0
                for k in 0..<6 {
                    let yy = ((col.y - Double(k * 13) + h + 90).truncatingRemainder(dividingBy: h + 90)) - 30
                    guard yy >= 0, yy <= h else { continue }
                    let alpha = k == 0 ? 0.16 : max(0.02, 0.08 - Double(k) * 0.012)
                    let ch = chars[(col.seed + k + Int(radarState.elapsedTotal * 3)) % chars.count]
                    context.draw(
                        Text(String(ch)).font(.system(size: 10, design: .monospaced)).foregroundColor(palette.primary.opacity(alpha)),
                        at: CGPoint(x: x, y: yy),
                        anchor: .topLeading
                    )
                }
            }
        }

        // Crosshairs
        context.fill(Path(CGRect(x: cx - baseR, y: cy, width: baseR * 2, height: 1)), with: .color(palette.primary.opacity(0.14)))
        context.fill(Path(CGRect(x: cx, y: cy - baseR, width: 1, height: baseR * 2)), with: .color(palette.primary.opacity(0.14)))

        // 4 concentric rings
        for (idx, ratio) in [0.25, 0.54, 0.78, 0.98].enumerated() {
            let r = baseR * ratio
            let alpha = idx == 0 ? 0.45 : idx == 3 ? 0.28 : 0.18
            let style = idx == 2 ? StrokeStyle(lineWidth: 1, dash: [4, 6]) : StrokeStyle(lineWidth: 1)
            context.stroke(
                Path(ellipseIn: CGRect(x: cx - r, y: cy - r, width: r * 2, height: r * 2)),
                with: .color(palette.primary.opacity(alpha)),
                style: style
            )
        }

        // Degree ticks
        for deg in stride(from: 0, to: 360, by: 5) {
            let major = deg.isMultiple(of: 30)
            let a = (Double(deg) * .pi) / 180.0 - .pi / 2
            let rIn = baseR * (major ? 0.93 : 0.958)
            let rOut = baseR * 0.98
            var tick = Path()
            tick.move(to: CGPoint(x: cx + cos(a) * rIn, y: cy + sin(a) * rIn))
            tick.addLine(to: CGPoint(x: cx + cos(a) * rOut, y: cy + sin(a) * rOut))
            context.stroke(tick, with: .color(palette.primary.opacity(major ? 0.52 : 0.20)), lineWidth: 1)
        }

        let headingFont = Font.system(size: 9, weight: .semibold, design: .monospaced)
        context.draw(Text("000").font(headingFont).foregroundColor(palette.muted.opacity(0.65)), at: CGPoint(x: cx, y: cy - baseR * 1.04), anchor: .bottom)
        context.draw(Text("180").font(headingFont).foregroundColor(palette.muted.opacity(0.65)), at: CGPoint(x: cx, y: cy + baseR * 1.06), anchor: .top)
        context.draw(Text("090").font(headingFont).foregroundColor(palette.muted.opacity(0.65)), at: CGPoint(x: cx + baseR * 1.04, y: cy), anchor: .leading)
        context.draw(Text("270").font(headingFont).foregroundColor(palette.muted.opacity(0.65)), at: CGPoint(x: cx - baseR * 1.04, y: cy), anchor: .trailing)

        // Trailing phosphor sweep sector + beam
        if !reduceMotion {
            let outerR = baseR * 0.98
            let trailSpan = 0.62
            let steps = 12
            for s in 0..<steps {
                let a0 = radarState.sweepAngle - trailSpan + (Double(s) / Double(steps)) * trailSpan
                let a1 = radarState.sweepAngle - trailSpan + (Double(s + 1) / Double(steps)) * trailSpan
                var wedge = Path()
                wedge.move(to: CGPoint(x: cx, y: cy))
                wedge.addArc(center: CGPoint(x: cx, y: cy), radius: outerR, startAngle: Angle(radians: a0), endAngle: Angle(radians: a1), clockwise: false)
                wedge.closeSubpath()
                let alpha = (Double(s + 1) / Double(steps)) * 0.34
                context.fill(wedge, with: .color(palette.primary.opacity(alpha)))
            }

            let tipX = cx + cos(radarState.sweepAngle) * outerR
            let tipY = cy + sin(radarState.sweepAngle) * outerR
            var beam = Path()
            beam.move(to: CGPoint(x: cx, y: cy))
            beam.addLine(to: CGPoint(x: tipX, y: tipY))
            context.stroke(beam, with: .color(palette.primary.opacity(0.94)), lineWidth: 2)
            context.fill(Path(ellipseIn: CGRect(x: tipX - 2.5, y: tipY - 2.5, width: 5, height: 5)), with: .color(palette.text))
        }

        // Core segmented reticle
        for s in 0..<3 {
            let a0 = radarState.coreAngle + (Double(s) * .pi * 2) / 3.0
            var arc = Path()
            arc.addArc(center: CGPoint(x: cx, y: cy), radius: baseR * 0.19, startAngle: Angle(radians: a0), endAngle: Angle(radians: a0 + 1.05), clockwise: false)
            context.stroke(arc, with: .color(palette.primary.opacity(0.82)), lineWidth: 1.6)
        }
        context.fill(Path(ellipseIn: CGRect(x: cx - 4, y: cy - 4, width: 8, height: 8)), with: .color(palette.primary))

        let degRaw = Int(((radarState.sweepAngle * 180.0 / .pi) + 90.0).rounded()) % 360
        let bearingDeg = String(format: "%03d", degRaw < 0 ? degRaw + 360 : degRaw)
        context.draw(Text("GATEWAY CORE").font(.system(size: 10, weight: .bold, design: .monospaced)).foregroundColor(palette.primary), at: CGPoint(x: cx, y: cy + 18), anchor: .center)
        context.draw(Text("BRG \(bearingDeg)°").font(.system(size: 9, weight: .semibold, design: .monospaced)).foregroundColor(palette.secondary.opacity(0.8)), at: CGPoint(x: cx, y: cy + 30), anchor: .center)

        // Machine blips
        let machines = status.machines
        for (idx, m) in machines.enumerated() {
            let isLive = m.status == "live"
            let isWait = m.isAwaitingInput
            let ring = isLive ? 0.54 : 0.86
            let nodeAngle = MatrixCockpitModel.normalizeAngle(-0.65 + (Double(idx) / Double(max(1, machines.count))) * .pi * 2)

            if animate && MatrixCockpitModel.didSweepCrossAngle(prevAngle: prevSweep, nextAngle: radarState.sweepAngle, targetAngle: nodeAngle) {
                radarState.nodeBlips[m.machineId] = now
            }
            let blipAge = radarState.nodeBlips[m.machineId].map { now.timeIntervalSince($0) } ?? 99
            let blipIntensity = blipAge < 1.5 ? max(0, 1 - blipAge / 1.5) : 0

            let nx = cx + cos(nodeAngle) * baseR * ring
            let ny = cy + sin(nodeAngle) * baseR * ring
            let nodeColor = isWait ? palette.warn : (isLive ? palette.primary : palette.muted)
            let focused = lockedRadarMachineId == m.machineId

            let ctrl = CGPoint(x: (cx + nx) * 0.5 + (ny - cy) * 0.12, y: (cy + ny) * 0.5 - (nx - cx) * 0.12)
            var curve = Path()
            curve.move(to: CGPoint(x: cx, y: cy))
            curve.addQuadCurve(to: CGPoint(x: nx, y: ny), control: ctrl)
            context.stroke(
                curve,
                with: .color(nodeColor.opacity(focused ? 0.92 : min(0.85, (isLive ? 0.42 : 0.20) + blipIntensity * 0.35))),
                style: isLive ? StrokeStyle(lineWidth: focused ? 1.8 : 1) : StrokeStyle(lineWidth: 1, dash: [4, 5])
            )

            if isLive && !reduceMotion && !paused {
                let t = (radarState.elapsedTotal * 0.45 + nodeAngle).truncatingRemainder(dividingBy: 1)
                let u = 1 - t
                let px = u * u * cx + 2 * u * t * ctrl.x + t * t * nx
                let py = u * u * cy + 2 * u * t * ctrl.y + t * t * ny
                context.fill(Path(ellipseIn: CGRect(x: px - 2.2, y: py - 2.2, width: 4.4, height: 4.4)), with: .color(nodeColor.opacity(0.92)))
            }

            if blipIntensity > 0 {
                let pingR = 5 + (1 - blipIntensity) * 20
                context.stroke(
                    Path(ellipseIn: CGRect(x: nx - pingR, y: ny - pingR, width: pingR * 2, height: pingR * 2)),
                    with: .color(nodeColor.opacity(blipIntensity * 0.8)),
                    lineWidth: 1.4
                )
            }

            let dotR = focused ? 5.5 : 4.0 + blipIntensity * 1.5
            context.fill(Path(ellipseIn: CGRect(x: nx - dotR, y: ny - dotR, width: dotR * 2, height: dotR * 2)), with: .color(nodeColor))

            if focused {
                context.stroke(Path(ellipseIn: CGRect(x: nx - 10, y: ny - 10, width: 20, height: 20)), with: .color(nodeColor), lineWidth: 1.3)
            }

            let tps = m.effectiveTps
            let labelText = tps > 0.05 ? "\(m.machineName) · \(MetricFormat.tpsShort(tps))" : m.machineName
            let labelPoint = CGPoint(x: nx >= cx ? nx + 10 : nx - 10, y: ny)
            context.draw(
                Text(labelText).font(.system(size: 10, weight: .semibold, design: .monospaced)).foregroundColor(palette.text.opacity(0.76 + blipIntensity * 0.24)),
                at: labelPoint,
                anchor: nx >= cx ? .leading : .trailing
            )
        }
    }

    private func togglePin(_ paneId: String) {
        if pinnedIds.contains(paneId) {
            pinnedIds.remove(paneId)
        } else {
            pinnedIds.insert(paneId)
        }
        slots = slots.map { slot in
            guard slot.id == paneId else { return slot }
            var next = slot
            next.pinned = pinnedIds.contains(paneId)
            return next
        }
        let stamp = formatStamp()
        let isPinned = pinnedIds.contains(paneId)
        appendLines(paneId, [("secondary", "[\(stamp)] [\(isPinned ? "PIN   " : "UNPIN ")] PANE \(isPinned ? "LOCKED ON WALL" : "AUTO RECLAIM")")])
    }

    private func reconcileStreams(emitTick: Bool) {
        let nowMs = Date.now.timeIntervalSince1970 * 1_000
        let streams = MatrixCockpitModel.deriveMatrixStreams(
            status: status,
            liveMatrix: liveMatrix,
            displayScope: displayScope,
            selected: selectedMachine,
            forceWall: viewMode == .wall
        )
        var nextSlots = MatrixCockpitModel.reconcilePaneSlots(prevSlots: slots, nextStreams: streams, nowMs: nowMs)
        for idx in nextSlots.indices {
            nextSlots[idx].pinned = pinnedIds.contains(nextSlots[idx].id)
        }
        slots = nextSlots

        let stamp = formatStamp()
        for slot in nextSlots where slot.stream.kind != .cli {
            if buffers[slot.id] == nil {
                let initLines = MatrixCockpitModel.formatStreamInitLines(slot.stream, stamp: stamp)
                appendLines(slot.id, initLines)
            } else if emitTick && (slot.lifecycle == .running || slot.lifecycle == .spawning) {
                let seq = seqByPane[slot.id, default: 0]
                seqByPane[slot.id] = seq + 1
                let tickLines = MatrixCockpitModel.formatStreamTickLines(slot.stream, prevStream: slot.prevStream, stamp: stamp, seq: seq)
                appendLines(slot.id, tickLines)
            }
        }
    }

    private func appendLines(_ paneId: String, _ newLines: [(tone: String, text: String)]) {
        guard !newLines.isEmpty else { return }
        var list = buffers[paneId, default: []]
        for ln in newLines {
            tickSeq += 1
            list.append(MatrixBufferLine(id: "\(paneId):\(tickSeq)", tone: ln.tone, text: ln.text))
        }
        if list.count > 48 {
            list = Array(list.suffix(48))
        }
        buffers[paneId] = list
    }

    private func formatStamp() -> String {
        let tz = TimeZone(identifier: status.site.timeZone) ?? TimeZone(identifier: "Asia/Shanghai") ?? .current
        let fmt = DateFormatter()
        fmt.timeZone = tz
        fmt.dateFormat = "HH:mm:ss"
        return fmt.string(from: .now)
    }
}

private struct MatrixTerminalPaneView: View {
    let slot: MatrixPaneSlot
    let lines: [MatrixBufferLine]
    let dense: Bool
    let paused: Bool
    let reduceMotion: Bool
    let onTogglePin: () -> Void
    let onSelectMachine: (String) -> Void

    @Environment(\.cockpitTheme) private var palette

    private var accent: Color {
        if slot.stream.kind == .cli {
            if slot.stream.status == "failed" || slot.stream.status == "timed_out" { return palette.danger }
            if slot.stream.status == "completed" { return palette.primary }
            return palette.id.harnessColor(for: slot.stream.originCarrier)
        }
        if slot.stream.kind == .bus { return palette.secondary }
        if slot.stream.kind == .sys { return palette.accent }
        return palette.id.harnessColor(for: slot.stream.harnessKey)
    }

    private var badgeText: String {
        if slot.stream.kind == .cli {
            return HarnessShortCode.short(for: slot.stream.originCarrier)
        }
        if slot.stream.kind == .bus { return "BUS" }
        if slot.stream.kind == .sys { return "SYS" }
        return HarnessShortCode.short(for: slot.stream.harnessKey)
    }

    private var isWorking: Bool {
        if slot.stream.kind == .cli { return slot.stream.status == "running" }
        return slot.lifecycle != .lingering && slot.lifecycle != .collapsing && (slot.stream.tps > 0.05 || slot.stream.activeSessions > 0 || slot.stream.kind == .bus || slot.stream.kind == .sys)
    }

    private var displayLines: [MatrixBufferLine] {
        if slot.stream.kind == .cli {
            if slot.stream.cliLines.isEmpty {
                return [MatrixBufferLine(id: "\(slot.id):cmd", tone: "dim", text: "$ \(slot.stream.commandSummary)")]
            }
            return slot.stream.cliLines.enumerated().map { idx, ln in
                MatrixBufferLine(id: "\(slot.id):cli:\(idx):\(ln.text.count)", tone: ln.tone, text: ln.text)
            }
        }
        return lines
    }

    var body: some View {
        let isCli = slot.stream.kind == .cli
        let isLingering = slot.lifecycle == .lingering
        let stateColor: Color = slot.stream.waiting ? palette.warn : isWorking ? palette.primary : isLingering ? palette.muted : palette.secondary

        VStack(alignment: .leading, spacing: 0) {
            // Top accent progress strip
            GeometryReader { geo in
                let ratio = isLingering ? max(0.05, min(1, slot.lingerRemainingMs / MatrixCockpitModel.defaultLingerMs)) : 1.0
                Rectangle()
                    .fill(accent.opacity(isWorking ? 0.9 : 0.45))
                    .frame(width: geo.size.width * ratio, height: 2)
            }
            .frame(height: 2)

            // Header
            HStack(spacing: 6) {
                Text(badgeText)
                    .font(.system(size: 9, weight: .bold, design: .monospaced))
                    .foregroundStyle(palette.background)
                    .padding(.horizontal, 5)
                    .padding(.vertical, 2)
                    .background(accent)
                    .clipShape(RoundedRectangle(cornerRadius: 3))

                Button {
                    if slot.stream.machineId != "fleet" {
                        onSelectMachine(slot.stream.machineId)
                    }
                } label: {
                    Text(slot.stream.machineName)
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(palette.text)
                        .lineLimit(1)
                }
                .buttonStyle(.plain)

                if isCli, !slot.stream.commandSummary.isEmpty {
                    Text(slot.stream.commandSummary)
                        .font(.system(size: 10, design: .monospaced))
                        .foregroundStyle(palette.muted)
                        .lineLimit(1)
                }

                Spacer(minLength: 4)

                Text(stateBadgeText)
                    .font(.system(size: 9, weight: .bold, design: .monospaced))
                    .foregroundStyle(stateColor)

                if !isCli {
                    Text("\(MetricFormat.tpsShort(slot.stream.tps)) t/s")
                        .font(.system(size: 10, weight: .bold, design: .monospaced))
                        .foregroundStyle(accent)
                        .lineLimit(1)
                }

                if slot.stream.kind != .bus && !isCli {
                    Button(action: onTogglePin) {
                        Text("PIN")
                            .font(.system(size: 8.5, weight: .bold, design: .monospaced))
                            .foregroundStyle(slot.pinned ? palette.background : palette.muted)
                            .padding(.horizontal, 5)
                            .padding(.vertical, 2)
                            .background(slot.pinned ? accent : palette.elevated)
                            .clipShape(RoundedRectangle(cornerRadius: 3))
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 5)
            .background(palette.elevated.opacity(0.78))

            Divider().overlay(palette.line)

            // Log stream body
            ScrollViewReader { scrollProxy in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 2) {
                        ForEach(Array(displayLines.enumerated()), id: \.element.id) { idx, line in
                            HStack(spacing: 4) {
                                Text(line.text)
                                    .font(.system(size: dense ? 9.5 : 10.5, design: .monospaced))
                                    .foregroundStyle(toneColor(line.tone))
                                    .fixedSize(horizontal: false, vertical: true)
                                if idx == displayLines.count - 1 && isWorking && !paused && !reduceMotion {
                                    Text("▋")
                                        .font(.system(size: dense ? 9.5 : 10.5, design: .monospaced))
                                        .foregroundStyle(accent)
                                }
                            }
                            .id(line.id)
                        }
                    }
                    .padding(.horizontal, 8)
                    .padding(.vertical, 6)
                }
                .onChange(of: displayLines.last?.id) { _, lastID in
                    if let lastID {
                        scrollProxy.scrollTo(lastID, anchor: .bottom)
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)

            Divider().overlay(palette.line)

            // Footer metrics
            HStack(spacing: 10) {
                if isCli {
                    Text("\(slot.stream.originCarrier.uppercased()) · \(slot.stream.routeChannel.uppercased())")
                    Spacer()
                    Text(slot.stream.taskCategory.uppercased())
                    if let rss = slot.stream.peakRssMb {
                        Text("RSS \(Int(rss.rounded()))MB")
                    } else if let exit = slot.stream.exitCode {
                        Text("EXIT \(exit)")
                    } else {
                        Text("LIVE")
                    }
                } else if slot.stream.kind == .bus {
                    let dl = slot.stream.fleetNetwork?.downloadMbps.map { "\(Int($0.rounded()))Mb" } ?? "--"
                    let ul = slot.stream.fleetNetwork?.uploadMbps.map { "\(Int($0.rounded()))Mb" } ?? "--"
                    Text("DL \(dl)")
                    Text("UL \(ul)")
                    Spacer()
                    Text("CCH \(Int(slot.stream.cachePercent.rounded()))%")
                } else {
                    let cpu = slot.stream.cpuPercent.map { "\(Int($0.rounded()))%" } ?? "--"
                    let mem = slot.stream.memoryPercent.map { "\(Int($0.rounded()))%" } ?? "--"
                    Text("CPU \(cpu)")
                    Text("MEM \(mem)")
                    Spacer()
                    Text("CCH \(Int(slot.stream.cachePercent.rounded()))%")
                }
            }
            .font(.system(size: 9, weight: .semibold, design: .monospaced))
            .foregroundStyle(palette.muted)
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .background(palette.elevated.opacity(0.55))
        }
        .background(palette.surface.opacity(isLingering ? 0.72 : 0.96))
        .overlay {
            RoundedRectangle(cornerRadius: 7)
                .stroke(slot.stream.waiting ? palette.warn : (slot.pinned ? accent : palette.line), lineWidth: slot.stream.waiting || slot.pinned ? 1.5 : 1)
        }
        .clipShape(RoundedRectangle(cornerRadius: 7))
    }

    private var stateBadgeText: String {
        if slot.stream.kind == .cli {
            switch slot.stream.status {
            case "running": return slot.stream.woken ? "WOL" : "RUN"
            case "completed": return "OK"
            case "timed_out": return "TIMEOUT"
            default: return slot.stream.exitCode.map { "ERR \($0)" } ?? "FAIL"
            }
        }
        if slot.stream.waiting { return "WAIT" }
        if slot.lifecycle == .collapsing { return "CLOSE" }
        if slot.lifecycle == .lingering { return String(format: "%.1fs", slot.lingerRemainingMs / 1_000) }
        if slot.pinned { return "PIN" }
        return isWorking ? "LIVE" : "READY"
    }

    private func toneColor(_ tone: String) -> Color {
        switch tone {
        case "primary": palette.primary
        case "secondary": palette.secondary
        case "warn": palette.warn
        case "danger": palette.danger
        case "dim": palette.muted
        default: palette.text
        }
    }
}
