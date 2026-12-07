import SwiftUI

enum VibeBackdropRenderer {
    static func drawBackdrop(
        in context: inout GraphicsContext,
        width: Double,
        height: Double,
        elapsedMs: Double,
        palette: CockpitThemePalette,
        glowColor: Color,
        glowStrength: Double,
        gridStep: Double = 22,
        compactHud: Bool = false
    ) {
        if palette.id == .nothing {
            let pitch = max(14, (gridStep * 0.75).rounded())
            var x = pitch
            while x < width {
                var y = pitch
                while y < height {
                    context.fill(
                        Path(CGRect(x: x - 1, y: y - 1, width: 2, height: 2)),
                        with: .color(palette.grid.opacity(0.65))
                    )
                    y += pitch
                }
                x += pitch
            }
            if !compactHud {
                let mx = 18.0
                let myTop = 38.0
                let myBot = height - 34.0
                for (rx, ry) in [(mx, myTop), (width - mx, myTop), (mx, myBot), (width - mx, myBot)] {
                    context.fill(Path(CGRect(x: rx - 3, y: ry, width: 7, height: 1)), with: .color(palette.muted.opacity(0.42)))
                    context.fill(Path(CGRect(x: rx, y: ry - 3, width: 1, height: 7)), with: .color(palette.muted.opacity(0.42)))
                }
            }
            drawRadialGlow(in: &context, width: width, height: height, color: glowColor, strength: glowStrength * 0.35, radiusScale: 0.52)
            return
        }

        // Subtle grid
        let step = max(12, gridStep)
        var gx = step
        while gx < width {
            context.fill(Path(CGRect(x: gx, y: 0, width: 1, height: height)), with: .color(palette.grid.opacity(0.42)))
            gx += step
        }
        var gy = step
        while gy < height {
            context.fill(Path(CGRect(x: 0, y: gy, width: width, height: 1)), with: .color(palette.grid.opacity(0.42)))
            gy += step
        }

        drawRadialGlow(
            in: &context,
            width: width,
            height: height,
            color: glowColor,
            strength: palette.id == .amber ? glowStrength * 0.85 : glowStrength,
            radiusScale: 0.72
        )

        if palette.id == .phosphor {
            var sy = 2.0
            while sy < height {
                context.fill(Path(CGRect(x: 0, y: sy, width: width, height: 1)), with: .color(palette.primary.opacity(0.045)))
                sy += 4
            }
            let scanY = ((elapsedMs * 0.035).truncatingRemainder(dividingBy: height + 40)) - 20
            if scanY >= 0 && scanY < height {
                context.fill(Path(CGRect(x: 0, y: scanY.rounded(), width: width, height: 2)), with: .color(palette.primary.opacity(0.08)))
            }
        } else if palette.id == .amber && !compactHud {
            let tapeYTop = max(33, (height * 0.102).rounded())
            let tapeYBot = height - max(27, (height * 0.088).rounded())
            let startX = (width * 0.22).rounded()
            let endX = (width * 0.78).rounded()
            var tx = startX
            var idx = 0
            while tx <= endX {
                let len = idx.isMultiple(of: 3) ? 4.0 : 2.0
                context.fill(Path(CGRect(x: tx, y: tapeYTop, width: 1, height: len)), with: .color(palette.muted.opacity(0.32)))
                context.fill(Path(CGRect(x: tx, y: tapeYBot - len, width: 1, height: len)), with: .color(palette.muted.opacity(0.32)))
                tx += 24
                idx += 1
            }
        }
    }

    private static func drawRadialGlow(
        in context: inout GraphicsContext,
        width: Double,
        height: Double,
        color: Color,
        strength: Double,
        radiusScale: Double
    ) {
        guard strength > 0.01 else { return }
        let radius = min(width, height) * radiusScale
        let center = CGPoint(x: width * 0.5, y: height * 0.49)
        let grad = Gradient(stops: [
            .init(color: color.opacity(min(0.45, strength * 0.34)), location: 0),
            .init(color: color.opacity(min(0.18, strength * 0.12)), location: 0.55),
            .init(color: .clear, location: 1),
        ])
        context.fill(
            Path(CGRect(x: 0, y: 0, width: width, height: height)),
            with: .radialGradient(grad, center: center, startRadius: 6, endRadius: radius)
        )
    }
}

private struct StageTargetNode: Identifiable {
    let id: String
    let machineId: String?
    let label: String
    let sub: String
    let color: Color
    let active: Bool
    let foraging: Bool
    let waiting: Bool
    let intensity: Double
    let satelliteColors: [Color]
}

struct VibeStageView: View {
    let status: AmbientStatus
    let presentation: FleetLoadPresentation
    let selectedMachine: MachineStatus?
    let displayScope: DisplayScope
    let isFleet: Bool
    let skin: VibeSkin
    let paused: Bool
    let tickerText: String
    let onCycleSkin: () -> Void
    let onSelectMachine: (String) -> Void
    let onBackToFleet: () -> Void

    @Environment(\.cockpitTheme) private var palette
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @State private var startedAt = Date.now
    @State private var nodeHitFrames: [(machineId: String, center: CGPoint, radius: CGFloat)] = []

    private var activeVisual: LoadVisualState {
        if isFleet, displayScope == .fleet {
            return presentation.visual
        }
        return selectedMachine?.loadVisualState ?? presentation.visual
    }

    private var targets: [StageTargetNode] {
        if isFleet, displayScope == .fleet, !presentation.nodes.isEmpty {
            return presentation.nodes.enumerated().map { index, node in
                let tps = max(0, node.tps)
                let sessions = max(0, Int(node.sessions.rounded()))
                let waiting = node.status == "live" && node.petState == "waiting"
                let foraging = node.status == "live" && tps > 0
                let working = node.status == "live" && (tps > 0 || sessions > 0)
                let tone: Color = node.status == "error" || node.petState == "failed"
                    ? palette.danger
                    : (waiting || node.status == "stale")
                        ? palette.warn
                        : foraging
                            ? (index.isMultiple(of: 2) ? palette.primary : palette.secondary)
                            : working ? palette.secondary : palette.muted
                let sub = waiting ? "WAIT" : tps > 0 ? MetricFormat.tpsShort(tps) : (sessions > 0 ? "×\(sessions)" : node.status.uppercased())
                let satColors = (node.harnesses ?? [:])
                    .filter { $0.value.effectiveTps > 0 || ($0.value.activeSessions ?? 0) > 0 }
                    .sorted { $0.value.effectiveTps > $1.value.effectiveTps }
                    .prefix(4)
                    .map { palette.id.harnessColor(for: $0.key) }
                return StageTargetNode(
                    id: node.id,
                    machineId: node.id,
                    label: node.name,
                    sub: sub,
                    color: tone,
                    active: working,
                    foraging: foraging,
                    waiting: waiting,
                    intensity: foraging ? node.intensity : 0,
                    satelliteColors: satColors.isEmpty ? [tone] : Array(satColors)
                )
            }
        }
        if let harnesses = selectedMachine?.harnesses, !harnesses.isEmpty {
            let entries = harnesses
                .filter { $0.value.effectiveTps > 0 || ($0.value.activeSessions ?? 0) > 0 }
                .sorted { $0.value.effectiveTps > $1.value.effectiveTps }
            let total = max(1.0, entries.reduce(0.0) { $0 + $1.value.effectiveTps })
            return entries.prefix(6).map { key, metric in
                let tps = metric.effectiveTps
                let sess = max(0, Int((metric.activeSessions ?? 0).rounded()))
                let color = palette.id.harnessColor(for: key)
                return StageTargetNode(
                    id: key,
                    machineId: nil,
                    label: HarnessShortCode.displayLabel(for: key),
                    sub: tps > 0 ? MetricFormat.tpsShort(tps) : "×\(sess)",
                    color: color,
                    active: tps > 0 || sess > 0,
                    foraging: tps > 0,
                    waiting: false,
                    intensity: tps > 0 ? max(0.22, min(1, tps / total)) : 0,
                    satelliteColors: [color]
                )
            }
        }
        let m = selectedMachine
        let inputTps = (m?.oneMinute.inputTokens ?? 0) / 60
        let outputTps = (m?.oneMinute.outputTokens ?? 0) / 60
        let reasonTps = (m?.oneMinute.reasoningOutputTokens ?? 0) / 60
        let cache = m?.cachePercent ?? status.codex.cachePercent
        let active = activeVisual.activity > 0.04
        return [
            StageTargetNode(id: "input", machineId: nil, label: "INPUT", sub: MetricFormat.tpsShort(inputTps), color: palette.secondary, active: active && inputTps > 0, foraging: active && inputTps > 0, waiting: false, intensity: active ? 0.55 : 0, satelliteColors: [palette.secondary]),
            StageTargetNode(id: "cache", machineId: nil, label: "CACHE", sub: "\(Int(cache.rounded()))%", color: palette.primary, active: active && cache > 0, foraging: active && cache > 0, waiting: false, intensity: active ? 0.65 : 0, satelliteColors: [palette.primary]),
            StageTargetNode(id: "output", machineId: nil, label: "OUTPUT", sub: MetricFormat.tpsShort(outputTps), color: palette.accent, active: active && outputTps > 0, foraging: active && outputTps > 0, waiting: false, intensity: active ? 0.5 : 0, satelliteColors: [palette.accent]),
            StageTargetNode(id: "reason", machineId: nil, label: "REASON", sub: MetricFormat.tpsShort(reasonTps), color: palette.warn, active: active && reasonTps > 0, foraging: active && reasonTps > 0, waiting: false, intensity: active ? 0.45 : 0, satelliteColors: [palette.warn]),
        ]
    }

    var body: some View {
        ZStack {
            TimelineView(.animation(minimumInterval: reduceMotion ? 0.25 : 1.0 / 30.0, paused: paused)) { timeline in
                GeometryReader { geo in
                    let elapsedMs = reduceMotion ? 0 : max(0, timeline.date.timeIntervalSince(startedAt) * 1_000)
                    let computedTargets = targets
                    Canvas { context, size in
                        paintStage(in: &context, size: size, elapsedMs: elapsedMs, targets: computedTargets)
                    }
                    .contentShape(Rectangle())
                    .gesture(
                        SpatialTapGesture(count: 1)
                            .onEnded { value in
                                handleTap(at: value.location, size: geo.size, targets: computedTargets)
                            }
                    )
                    .simultaneousGesture(
                        TapGesture(count: 2)
                            .onEnded { onCycleSkin() }
                    )
                }
            }

            stageOverlay
        }
        .background(palette.background)
        .clipped()
    }

    private func handleTap(at point: CGPoint, size: CGSize, targets: [StageTargetNode]) {
        let positions = computeOrbitalPositions(width: size.width, height: size.height, count: targets.count)
        let center = CGPoint(x: size.width * 0.5, y: positions.centerY)
        if hypot(point.x - center.x, point.y - center.y) <= positions.hubRadius + 14, displayScope == .host, isFleet {
            onBackToFleet()
            return
        }
        for (idx, pos) in positions.nodes.enumerated() where idx < targets.count {
            if let machineId = targets[idx].machineId,
               hypot(point.x - pos.x, point.y - pos.y) <= positions.nodeRadius + 22 {
                onSelectMachine(machineId)
                return
            }
        }
    }

    private var stageOverlay: some View {
        let visual = activeVisual
        let stateColor = palette.statusColor(visual.state)
        return VStack {
            HStack(spacing: 8) {
                Button(action: onCycleSkin) {
                    HStack(spacing: 5) {
                        Image(systemName: skin.systemImage)
                            .font(.caption2.weight(.bold))
                        Text(skin.label)
                            .font(.caption2.weight(.bold))
                    }
                    .foregroundStyle(palette.text)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 5)
                    .background(palette.surface.opacity(0.84))
                    .overlay {
                        Capsule().stroke(palette.line, lineWidth: 1)
                    }
                    .clipShape(Capsule())
                }
                .buttonStyle(.plain)

                if displayScope == .host, isFleet {
                    Button(action: onBackToFleet) {
                        HStack(spacing: 4) {
                            Image(systemName: "arrow.uturn.backward")
                            Text("FLEET")
                        }
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(palette.secondary)
                        .padding(.horizontal, 9)
                        .padding(.vertical, 5)
                        .background(palette.surface.opacity(0.84))
                        .overlay { Capsule().stroke(palette.secondary.opacity(0.4), lineWidth: 1) }
                        .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                }

                Spacer(minLength: 8)

                HStack(spacing: 6) {
                    Circle()
                        .fill(stateColor)
                        .frame(width: 7, height: 7)
                    Text(LoadStatePalette.label(for: visual.state))
                        .font(.caption2.weight(.bold))
                        .foregroundStyle(stateColor)
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 5)
                .background(palette.surface.opacity(0.84))
                .overlay { Capsule().stroke(stateColor.opacity(0.35), lineWidth: 1) }
                .clipShape(Capsule())
            }
            .padding(.horizontal, 12)
            .padding(.top, 10)

            Spacer()

            HStack(spacing: 6) {
                Circle()
                    .fill(palette.primary)
                    .frame(width: 5, height: 5)
                Text(tickerText)
                    .font(.caption2.weight(.semibold).monospaced())
                    .foregroundStyle(palette.muted)
                    .lineLimit(1)
                Spacer(minLength: 4)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 7)
            .background(palette.background.opacity(0.75))
        }
    }

    private func paintStage(in context: inout GraphicsContext, size: CGSize, elapsedMs: Double, targets: [StageTargetNode]) {
        let width = size.width
        let height = size.height
        guard width > 10, height > 10 else { return }

        context.fill(Path(CGRect(origin: .zero, size: size)), with: .color(palette.background))

        let visual = activeVisual
        let stateColor = palette.statusColor(visual.state)
        VibeBackdropRenderer.drawBackdrop(
            in: &context,
            width: width,
            height: height,
            elapsedMs: elapsedMs,
            palette: palette,
            glowColor: stateColor,
            glowStrength: 0.25 + visual.activity * 0.55
        )

        switch skin {
        case .hive:
            paintHive(in: &context, width: width, height: height, elapsedMs: elapsedMs, visual: visual, targets: targets)
        case .piglets:
            paintPiglets(in: &context, width: width, height: height, elapsedMs: elapsedMs, visual: visual, targets: targets)
        case .fleet:
            paintFleet(in: &context, width: width, height: height, elapsedMs: elapsedMs, visual: visual, targets: targets)
        case .reactor:
            paintReactor(in: &context, width: width, height: height, elapsedMs: elapsedMs, visual: visual, targets: targets)
        }
    }

    private func computeOrbitalPositions(width: Double, height: Double, count: Int) -> (centerY: Double, hubRadius: Double, nodeRadius: Double, nodes: [CGPoint]) {
        let topSafe = max(44.0, height * 0.14)
        let bottomSafe = max(36.0, height * 0.12)
        let safeH = max(120.0, height - topSafe - bottomSafe)
        let hasBottom = count == 3 || count == 5
        let cy = topSafe + safeH * (hasBottom ? 0.43 : 0.47)
        let minDim = min(width, safeH)
        let hubRadius = max(24.0, min(36.0, minDim * 0.132))
        let nodeR = max(17.0, min(23.0, minDim * 0.088))
        let orbitRx = min(width * 0.38, max(hubRadius + nodeR + 34, width * 0.5 - nodeR - 22))
        let maxUp = max(52.0, cy - topSafe - nodeR - 8)
        let maxDown = max(52.0, height - bottomSafe - cy - nodeR - 24)
        let orbitRy = hasBottom ? min(safeH * 0.34, min(maxUp, maxDown)) : min(safeH * 0.36, min(maxUp, maxDown))

        let angles: [Double] = switch count {
        case 0, 1: [0]
        case 2: [.pi, 0]
        case 3: [-.pi * 0.8, -.pi * 0.2, .pi * 0.5]
        case 4: [-.pi * 0.77, -.pi * 0.23, .pi * 0.23, .pi * 0.77]
        case 5: [-.pi * 0.82, -.pi * 0.18, .pi * 0.18, .pi * 0.5, .pi * 0.82]
        default: (0..<count).map { -.pi * (2.0 / 3.0) + (Double($0) / Double(count)) * .pi * 2 }
        }
        let cx = width * 0.5
        let nodes = angles.map { angle in
            CGPoint(x: cx + cos(angle) * orbitRx, y: cy + sin(angle) * orbitRy)
        }
        return (cy, hubRadius, nodeR, nodes)
    }

    private func paintHive(in context: inout GraphicsContext, width: Double, height: Double, elapsedMs: Double, visual: LoadVisualState, targets: [StageTargetNode]) {
        let layout = computeOrbitalPositions(width: width, height: height, count: targets.count)
        let center = CGPoint(x: width * 0.5, y: layout.centerY)
        let stateColor = palette.statusColor(visual.state)

        // Subtle orbital ring
        let ringRect = CGRect(
            x: center.x - width * 0.34,
            y: center.y - layout.hubRadius * 2.2,
            width: width * 0.68,
            height: layout.hubRadius * 4.4
        )
        context.stroke(Path(ellipseIn: ringRect), with: .color(palette.grid.opacity(0.45)), style: StrokeStyle(lineWidth: 1, dash: [4, 6]))

        for (idx, target) in targets.enumerated() where idx < layout.nodes.count {
            let pos = layout.nodes[idx]
            var link = Path()
            link.move(to: center)
            let ctrl = CGPoint(x: (center.x + pos.x) * 0.5, y: (center.y + pos.y) * 0.5 + (idx.isMultiple(of: 2) ? -18.0 : 18.0))
            link.addQuadCurve(to: pos, control: ctrl)
            context.stroke(link, with: .color(target.color.opacity(target.active ? 0.34 : 0.14)), lineWidth: target.active ? 1.6 : 1.0)

            // Animated foraging worker bees along quadratic bezier
            if target.foraging {
                let count = max(3, min(14, Int((4 + target.intensity * 10).rounded())))
                let cycleMs = max(1_100, 3_000 - target.intensity * 1_600)
                for b in 0..<count {
                    let phase = ((elapsedMs / (cycleMs * (0.85 + Double(b % 3) * 0.1))) + Double(b) / Double(count) + Double(idx) * 0.19).truncatingRemainder(dividingBy: 1)
                    let t = phase
                    let u = 1 - t
                    let bx = u * u * center.x + 2 * u * t * ctrl.x + t * t * pos.x
                    let by = u * u * center.y + 2 * u * t * ctrl.y + t * t * pos.y + sin(phase * .pi * 4 + Double(b)) * 2.5
                    let beeColor = target.satelliteColors[b % target.satelliteColors.count]
                    let r = b.isMultiple(of: 4) ? 3.0 : 2.1
                    context.fill(
                        Path(ellipseIn: CGRect(x: bx - r, y: by - r, width: r * 2, height: r * 2)),
                        with: .color(beeColor.opacity(sin(phase * .pi) * 0.92))
                    )
                }
            }

            // Hexagon node cell
            let hex = hexagonPath(center: pos, radius: layout.nodeRadius)
            context.fill(hex, with: .color(palette.surface.opacity(0.92)))
            context.stroke(hex, with: .color(target.color.opacity(target.active ? 0.85 : 0.35)), lineWidth: target.waiting ? 2.4 : 1.6)

            if target.waiting {
                let pulse = 0.5 + 0.5 * sin(elapsedMs / 240)
                let ring = hexagonPath(center: pos, radius: layout.nodeRadius + 4 + pulse * 4)
                context.stroke(ring, with: .color(palette.warn.opacity(0.4 + pulse * 0.45)), lineWidth: 1.5)
            }

            context.draw(
                Text(target.sub).font(.system(size: 10, weight: .bold, design: .monospaced)).foregroundColor(target.color),
                at: pos,
                anchor: .center
            )
            drawNodePill(in: &context, label: target.label, at: CGPoint(x: pos.x, y: pos.y + layout.nodeRadius + 11), color: target.color)
        }

        // Central Hex Hub
        let pulse = 0.5 + 0.5 * sin(elapsedMs / 750)
        let outerHex = hexagonPath(center: center, radius: layout.hubRadius + 5 + pulse * 3)
        context.stroke(outerHex, with: .color(stateColor.opacity(0.28 + pulse * 0.25)), lineWidth: 1.4)
        let hubHex = hexagonPath(center: center, radius: layout.hubRadius)
        context.fill(hubHex, with: .color(palette.elevated))
        context.stroke(hubHex, with: .color(stateColor), lineWidth: 2.2)

        let centerTps = isFleet && displayScope == .fleet ? presentation.oneMinuteTps : (selectedMachine?.effectiveTps ?? presentation.oneMinuteTps)
        context.draw(
            Text(MetricFormat.tpsShort(centerTps)).font(.system(size: 13, weight: .bold, design: .rounded)).foregroundColor(palette.text),
            at: CGPoint(x: center.x, y: center.y - 4),
            anchor: .center
        )
        context.draw(
            Text("TPS").font(.system(size: 8, weight: .semibold, design: .monospaced)).foregroundColor(palette.muted),
            at: CGPoint(x: center.x, y: center.y + 10),
            anchor: .center
        )
    }

    private func paintPiglets(in context: inout GraphicsContext, width: Double, height: Double, elapsedMs: Double, visual: LoadVisualState, targets: [StageTargetNode]) {
        let meadowTop = height * 0.22
        let meadowBottom = height * 0.86
        let meadowH = max(80, meadowBottom - meadowTop)

        // Glowing paddock fence
        let paddockRect = CGRect(x: 22, y: meadowTop, width: max(60, width - 44), height: meadowH)
        context.fill(Path(roundedRect: paddockRect, cornerRadius: 12), with: .color(palette.surface.opacity(0.35)))
        context.stroke(Path(roundedRect: paddockRect, cornerRadius: 12), with: .color(palette.primary.opacity(0.28)), style: StrokeStyle(lineWidth: 1.4, dash: [8, 5]))

        let count = max(1, targets.count)
        for (idx, target) in targets.enumerated() {
            let laneY = meadowTop + (Double(idx) + 0.5) * (meadowH / Double(count))
            let penX = 48.0
            let troughX = width - 54.0

            // Track line
            context.fill(Path(CGRect(x: penX, y: laneY, width: max(20, troughX - penX), height: 1.5)), with: .color(target.color.opacity(target.active ? 0.26 : 0.1)))

            // Pixel Piglet sprite moving across lane when working
            let speed = target.foraging ? max(0.25, 0.45 + target.intensity * 0.9) : 0.1
            let phase = ((elapsedMs / (4_200 / speed)) + Double(idx) * 0.29).truncatingRemainder(dividingBy: 1)
            let pingPong = phase < 0.5 ? phase * 2 : (1 - phase) * 2
            let pigX = target.active ? (penX + 26 + pingPong * max(20, troughX - penX - 60)) : (penX + 36)
            let hop = target.foraging ? abs(sin(elapsedMs / 160 + Double(idx))) * 4.5 : sin(elapsedMs / 700 + Double(idx)) * 1.2
            let pigY = laneY - 6 - hop

            let bodyColor = target.waiting ? palette.warn : target.color
            // Pixel body (rounded rect + ears + snout + 2 legs)
            context.fill(Path(roundedRect: CGRect(x: pigX - 10, y: pigY - 6, width: 20, height: 12), cornerRadius: 4), with: .color(bodyColor))
            context.fill(Path(CGRect(x: pigX - 7, y: pigY - 9, width: 4, height: 3)), with: .color(bodyColor))
            context.fill(Path(CGRect(x: pigX + 2, y: pigY - 9, width: 4, height: 3)), with: .color(bodyColor))
            context.fill(Path(CGRect(x: pigX + 8, y: pigY - 2, width: 4, height: 4)), with: .color(palette.text.opacity(0.85)))
            context.fill(Path(CGRect(x: pigX - 6, y: pigY + 6, width: 3, height: 3)), with: .color(bodyColor.opacity(0.85)))
            context.fill(Path(CGRect(x: pigX + 3, y: pigY + 6, width: 3, height: 3)), with: .color(bodyColor.opacity(0.85)))

            // Left label & right trough metric
            context.draw(
                Text(target.label).font(.system(size: 10, weight: .bold, design: .monospaced)).foregroundColor(palette.text),
                at: CGPoint(x: penX, y: laneY - 14),
                anchor: .leading
            )
            context.draw(
                Text(target.sub).font(.system(size: 10, weight: .bold, design: .monospaced)).foregroundColor(target.color),
                at: CGPoint(x: troughX, y: laneY),
                anchor: .trailing
            )
        }
    }

    private func paintFleet(in context: inout GraphicsContext, width: Double, height: Double, elapsedMs: Double, visual: LoadVisualState, targets: [StageTargetNode]) {
        // Diagonal tactical cruise corridor (-12.6 deg)
        let cx = width * 0.54
        let cy = height * 0.50
        let heading = -0.22
        let cosH = cos(heading)
        let sinH = sin(heading)

        // Speed starfield streaks
        let starSpeed = 0.25 + visual.activity * 1.4
        for i in 0..<28 {
            let p = ((elapsedMs / (2_600 / starSpeed)) + (Double(i) * 0.754877).truncatingRemainder(dividingBy: 1)).truncatingRemainder(dividingBy: 1)
            let lane = (((Double(i) * 0.569840).truncatingRemainder(dividingBy: 1)) - 0.5) * height * 0.76
            let sx = width * (1 - p)
            let sy = height * 0.5 + lane - (sx - width * 0.5) * tan(heading)
            let streakLen = 6 + visual.activity * 22
            context.fill(
                Path(CGRect(x: sx, y: sy, width: streakLen, height: 1.4)),
                with: .color((i.isMultiple(of: 3) ? palette.secondary : palette.muted).opacity(0.28 + visual.activity * 0.35))
            )
        }

        // Flagship lead hull + escort formation
        let count = max(1, targets.count)
        for (idx, target) in targets.enumerated() {
            let rank = idx == 0 ? 0.0 : Double((idx + 1) / 2)
            let side = idx == 0 ? 0.0 : (idx % 2 == 1 ? -1.0 : 1.0)
            let localX = -rank * min(width * 0.14, 72)
            let localY = side * rank * min(height * 0.16, 48)
            let drift = sin(elapsedMs / 900 + Double(idx)) * 3.5

            let sx = cx + localX * cosH - (localY + drift) * sinH
            let sy = cy + localX * sinH + (localY + drift) * cosH

            let scale = idx == 0 ? 1.25 : 0.92
            var hull = Path()
            hull.move(to: CGPoint(x: sx + 18 * scale * cosH, y: sy + 18 * scale * sinH))
            hull.addLine(to: CGPoint(x: sx - 12 * scale * cosH - 11 * scale * sinH, y: sy - 12 * scale * sinH + 11 * scale * cosH))
            hull.addLine(to: CGPoint(x: sx - 6 * scale * cosH, y: sy - 6 * scale * sinH))
            hull.addLine(to: CGPoint(x: sx - 12 * scale * cosH + 11 * scale * sinH, y: sy - 12 * scale * sinH - 11 * scale * cosH))
            hull.closeSubpath()

            context.fill(hull, with: .color(target.color.opacity(target.active ? 0.88 : 0.32)))
            context.stroke(hull, with: .color(palette.text.opacity(0.7)), lineWidth: 1.1)

            // Ion thruster plume
            if target.foraging {
                let tailLen = 14 + target.intensity * 26 + sin(elapsedMs / 90 + Double(idx)) * 4
                var plume = Path()
                plume.move(to: CGPoint(x: sx - 8 * scale * cosH, y: sy - 8 * scale * sinH))
                plume.addLine(to: CGPoint(x: sx - (8 * scale + tailLen) * cosH, y: sy - (8 * scale + tailLen) * sinH))
                context.stroke(plume, with: .color(target.color.opacity(0.75)), lineWidth: 2.5)
            }

            drawNodePill(in: &context, label: "\(target.label) · \(target.sub)", at: CGPoint(x: sx, y: sy + 20 * scale), color: target.color)
        }
    }

    private func paintReactor(in context: inout GraphicsContext, width: Double, height: Double, elapsedMs: Double, visual: LoadVisualState, targets: [StageTargetNode]) {
        let cx = width * 0.5
        let cy = height * 0.50
        let maxR = max(56.0, min(width, height) * 0.34)
        let stateColor = palette.statusColor(visual.state)
        let spinSpeed = 0.28 + visual.tempo * 0.45

        // Rotating plasma rings
        for ringIdx in 0..<3 {
            let r = maxR * (0.42 + Double(ringIdx) * 0.25)
            let dir = ringIdx.isMultiple(of: 2) ? 1.0 : -1.0
            let baseAngle = (elapsedMs / 1_000) * spinSpeed * dir + Double(ringIdx)
            for arc in 0..<4 {
                let start = baseAngle + Double(arc) * (.pi / 2)
                var p = Path()
                p.addArc(center: CGPoint(x: cx, y: cy), radius: r, startAngle: Angle(radians: start), endAngle: Angle(radians: start + 0.95), clockwise: false)
                let ringColor = ringIdx == 0 ? stateColor : (ringIdx == 1 ? palette.secondary : palette.accent)
                context.stroke(p, with: .color(ringColor.opacity(0.45 + visual.activity * 0.45)), lineWidth: ringIdx == 0 ? 3 : 2)
            }
        }

        // Sector coils for each target
        let count = max(1, targets.count)
        for (idx, target) in targets.enumerated() {
            let a = (Double(idx) / Double(count)) * .pi * 2 - .pi / 2
            let px = cx + cos(a) * maxR
            let py = cy + sin(a) * maxR
            var spoke = Path()
            spoke.move(to: CGPoint(x: cx + cos(a) * (maxR * 0.3), y: cy + sin(a) * (maxR * 0.3)))
            spoke.addLine(to: CGPoint(x: px, y: py))
            context.stroke(spoke, with: .color(target.color.opacity(target.active ? 0.55 : 0.2)), lineWidth: 1.6)

            let nodeCircle = Path(ellipseIn: CGRect(x: px - 12, y: py - 12, width: 24, height: 24))
            context.fill(nodeCircle, with: .color(palette.surface))
            context.stroke(nodeCircle, with: .color(target.color), lineWidth: 2)
            drawNodePill(in: &context, label: "\(target.label) \(target.sub)", at: CGPoint(x: px, y: py + 21), color: target.color)
        }

        // Core plasma sphere
        let coreR = maxR * 0.26
        let pulse = 0.92 + 0.08 * sin(elapsedMs / 400)
        context.fill(
            Path(ellipseIn: CGRect(x: cx - coreR * pulse, y: cy - coreR * pulse, width: coreR * 2 * pulse, height: coreR * 2 * pulse)),
            with: .color(stateColor.opacity(0.22))
        )
        context.stroke(
            Path(ellipseIn: CGRect(x: cx - coreR, y: cy - coreR, width: coreR * 2, height: coreR * 2)),
            with: .color(stateColor),
            lineWidth: 2.2
        )
        let centerTps = isFleet && displayScope == .fleet ? presentation.oneMinuteTps : (selectedMachine?.effectiveTps ?? presentation.oneMinuteTps)
        context.draw(
            Text(MetricFormat.tpsShort(centerTps)).font(.system(size: 13, weight: .bold, design: .rounded)).foregroundColor(palette.text),
            at: CGPoint(x: cx, y: cy),
            anchor: .center
        )
    }

    private func hexagonPath(center: CGPoint, radius: Double) -> Path {
        var path = Path()
        for i in 0..<6 {
            let angle = Double(i) * .pi / 3.0 - .pi / 6.0
            let pt = CGPoint(x: center.x + cos(angle) * radius, y: center.y + sin(angle) * radius)
            if i == 0 {
                path.move(to: pt)
            } else {
                path.addLine(to: pt)
            }
        }
        path.closeSubpath()
        return path
    }

    private func drawNodePill(in context: inout GraphicsContext, label: String, at point: CGPoint, color: Color) {
        let text = label.count > 16 ? "\(label.prefix(15))…" : label
        let estW = max(44.0, Double(text.count) * 6.0 + 12.0)
        let rect = CGRect(x: point.x - estW * 0.5, y: point.y - 8, width: estW, height: 16)
        context.fill(Path(roundedRect: rect, cornerRadius: 4), with: .color(palette.background.opacity(0.86)))
        context.stroke(Path(roundedRect: rect, cornerRadius: 4), with: .color(color.opacity(0.36)), lineWidth: 1)
        context.draw(
            Text(text).font(.system(size: 9.5, weight: .semibold, design: .monospaced)).foregroundColor(palette.text),
            at: point,
            anchor: .center
        )
    }
}
