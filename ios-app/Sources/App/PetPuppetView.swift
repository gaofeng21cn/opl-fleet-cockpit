import ImageIO
import SwiftUI
import UIKit

struct BundledPuppetAssets: Sendable {
    let species: PuppetSpecies
    let rig: PuppetRig
    let parts: [String: CGImage]
}

@MainActor
final class PuppetAssetRepository {
    static let shared = PuppetAssetRepository()

    private var cache: [PuppetSpecies: BundledPuppetAssets] = [:]

    func load(species: PuppetSpecies) -> BundledPuppetAssets? {
        if let cached = cache[species] {
            return cached
        }
        let prefix = species == .xunxun ? "xunxun" : "ledger-owl"
        guard let rigURL = locateResource(name: "\(prefix)-rig", ext: "json"),
              let atlasURL = locateResource(name: "\(prefix)-atlas", ext: "webp"),
              let rigData = try? Data(contentsOf: rigURL),
              let rig = try? JSONDecoder().decode(PuppetRig.self, from: rigData),
              let atlasCG = decodeCGImage(from: atlasURL) else {
            return nil
        }

        var parts: [String: CGImage] = [:]
        for (key, spec) in rig.parts {
            let cropRect = CGRect(x: spec.x, y: spec.y, width: spec.w, height: spec.h)
            if let cropped = atlasCG.cropping(to: cropRect) {
                parts[key] = cropped
            }
        }
        let assets = BundledPuppetAssets(species: species, rig: rig, parts: parts)
        cache[species] = assets
        return assets
    }

    private func locateResource(name: String, ext: String) -> URL? {
        let bundles = [Bundle.main, Bundle(for: PuppetAssetRepository.self)]
        for bundle in bundles {
            if let direct = bundle.url(forResource: name, withExtension: ext, subdirectory: "BundledPets") {
                return direct
            }
            if let flat = bundle.url(forResource: name, withExtension: ext) {
                return flat
            }
        }
        return nil
    }

    private func decodeCGImage(from url: URL) -> CGImage? {
        if let image = UIImage(contentsOfFile: url.path)?.cgImage {
            return image
        }
        if let source = CGImageSourceCreateWithURL(url as CFURL, nil) {
            return CGImageSourceCreateImageAtIndex(source, 0, nil)
        }
        return nil
    }
}

enum DotMatrixGlyphs {
    static let bitmaps: [Character: [String]] = [
        "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
        "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
        "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
        "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
        "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
        "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
        "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
        "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
        "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
        "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
        ":": ["0", "1", "1", "0", "1", "1", "0"],
        "Z": ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
        "!": ["00100", "00100", "00100", "00100", "00100", "00000", "00100"],
    ]

    static func draw(
        _ glyph: Character,
        in context: inout GraphicsContext,
        x: Double,
        y: Double,
        dotSize: Double,
        color: Color,
        alpha: Double
    ) {
        guard let rows = bitmaps[glyph], alpha > 0.01 else { return }
        context.drawLayer { layer in
            layer.opacity = alpha
            let w = max(1.0, dotSize - 0.5)
            for (rIdx, row) in rows.enumerated() {
                for (cIdx, ch) in row.enumerated() where ch == "1" {
                    let rect = CGRect(
                        x: (x + Double(cIdx) * dotSize).rounded(),
                        y: (y + Double(rIdx) * dotSize).rounded(),
                        width: w,
                        height: w
                    )
                    layer.fill(Path(rect), with: .color(color))
                }
            }
        }
    }
}

struct PetStageView: View {
    let machine: MachineStatus
    let serverURL: URL?
    let paused: Bool
    var allowPatrol: Bool = true
    var showChrome: Bool = true

    @Environment(\.cockpitTheme) private var palette
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @State private var tracker = PetActTracker()
    @State private var act: EffectivePetAct? = nil
    @State private var pokedAt: Date? = nil

    private var effectiveAct: EffectivePetAct {
        act ?? PetActArbiter.resolveEffectiveAct(machine: machine)
    }

    private var statusBubble: PetStatusBubbleInfo {
        let outTokens = machine.oneMinute.outputTokens ?? 0
        let reasonTokens = machine.oneMinute.reasoningOutputTokens ?? 0
        let reasonPct = outTokens > 0 ? min(100, (reasonTokens / outTokens) * 100) : 0
        let hour = Calendar.current.component(.hour, from: .now)
        return PetActArbiter.resolveStatusBubble(
            petState: machine.pet?.state ?? "idle",
            effectiveAct: effectiveAct.act,
            tps: machine.effectiveTps,
            cpu: machine.cpuPercent,
            cachePercent: machine.cachePercent,
            reasonPercent: reasonPct,
            localHour: hour
        )
    }

    var body: some View {
        let currentAct = effectiveAct
        ZStack {
            PetPedestalCanvas(
                machine: machine,
                effectiveAct: currentAct,
                palette: palette,
                paused: paused,
                reduceMotion: reduceMotion
            )

            if let pet = machine.pet {
                if let species = PetPuppetMath.resolveBundledPuppetSpecies(for: pet),
                   let assets = PuppetAssetRepository.shared.load(species: species) {
                    PetPuppetCanvas(
                        assets: assets,
                        machineName: machine.machineName,
                        pet: pet,
                        effectiveAct: currentAct,
                        allowPatrol: allowPatrol,
                        paused: paused,
                        reduceMotion: reduceMotion,
                        pokedAt: pokedAt
                    ) {
                        let now = Date.now
                        if let prev = pokedAt, now.timeIntervalSince(prev) < 0.42 {
                            return
                        }
                        pokedAt = now
                    }
                } else {
                    PetSceneView(pet: pet, serverURL: serverURL)
                        .allowsHitTesting(false)
                }
            } else if let defaultOwl = PuppetAssetRepository.shared.load(species: .ledgerOwl) {
                let fallbackPet = PetStatus(
                    id: "ledger-owl",
                    displayName: "Ledger Owl",
                    spriteVersionNumber: 2,
                    assetHash: DemoFixtures.ledgerOwlV2Hash,
                    state: currentAct.timelineState,
                    stateSince: machine.generatedAt,
                    assetUrl: nil
                )
                PetPuppetCanvas(
                    assets: defaultOwl,
                    machineName: machine.machineName,
                    pet: fallbackPet,
                    effectiveAct: currentAct,
                    allowPatrol: allowPatrol,
                    paused: paused,
                    reduceMotion: reduceMotion,
                    pokedAt: pokedAt
                ) {
                    pokedAt = .now
                }
            }

            if showChrome {
                stageChrome(currentAct)
            }
        }
        .clipped()
        .onAppear { syncAct() }
        .onChange(of: machine) { _, _ in syncAct() }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(machine.machineName) \(machine.pet?.displayName ?? "Ledger Owl") \(currentAct.label)")
    }

    private func syncAct() {
        let nowMs = Date.now.timeIntervalSince1970 * 1_000
        let hour = Calendar.current.component(.hour, from: .now)
        let resolved = PetActArbiter.resolveEffectiveAct(
            machine: machine,
            previousTracker: tracker,
            nowMs: nowMs,
            localHour: hour
        )
        tracker = resolved.tracker
        act = resolved
    }

    @ViewBuilder
    private func stageChrome(_ currentAct: EffectivePetAct) -> some View {
        let bubble = statusBubble
        let bubbleColor = toneColor(bubble.tone)
        let actColor = toneColor(currentAct.act == "waiting" ? "warn" : currentAct.act == "failed" ? "danger" : currentAct.act == "review" ? "accent" : currentAct.act == "sleep" ? "secondary" : "primary")

        VStack {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(machine.pet?.displayName ?? "Ledger Owl")
                        .font(.title3.weight(.semibold))
                        .foregroundStyle(palette.text)
                    HStack(spacing: 6) {
                        Circle()
                            .fill(actColor)
                            .frame(width: 7, height: 7)
                        Text(currentAct.label)
                            .font(.caption.weight(.bold))
                            .foregroundStyle(actColor)
                    }
                }
                Spacer(minLength: 8)
                HStack(spacing: 5) {
                    Image(systemName: bubble.symbol)
                        .font(.caption2.weight(.bold))
                    Text(bubble.label)
                        .font(.caption2.weight(.bold))
                }
                .foregroundStyle(bubbleColor)
                .padding(.horizontal, 10)
                .padding(.vertical, 5)
                .background(palette.surface.opacity(0.86))
                .overlay {
                    Capsule().stroke(bubbleColor.opacity(0.45), lineWidth: 1)
                }
                .clipShape(Capsule())
            }
            .padding(14)

            Spacer()

            HStack(spacing: 8) {
                Text(machine.machineName.uppercased())
                    .font(.caption2.weight(.bold))
                    .foregroundStyle(palette.text)
                if let summary = machine.harnessSummary {
                    Text("· \(summary)")
                        .font(.caption2.weight(.semibold))
                        .foregroundStyle(palette.secondary)
                        .lineLimit(1)
                }
                Spacer()
                Text("TAP TO CHEER")
                    .font(.caption2.weight(.medium))
                    .foregroundStyle(palette.muted)
            }
            .padding(.horizontal, 14)
            .padding(.bottom, 10)
        }
        .allowsHitTesting(false)
    }

    private func toneColor(_ tone: String) -> Color {
        switch tone {
        case "danger": palette.danger
        case "warn": palette.warn
        case "accent": palette.accent
        case "secondary": palette.secondary
        default: palette.primary
        }
    }
}

private struct PetPedestalCanvas: View {
    let machine: MachineStatus
    let effectiveAct: EffectivePetAct
    let palette: CockpitThemePalette
    let paused: Bool
    let reduceMotion: Bool

    @State private var startedAt = Date.now

    var body: some View {
        TimelineView(.animation(minimumInterval: reduceMotion ? 0.25 : 1.0 / 30.0, paused: paused)) { timeline in
            Canvas { context, size in
                let elapsedMs = reduceMotion ? 0 : max(0, timeline.date.timeIntervalSince(startedAt) * 1_000)
                paintPedestal(context: &context, size: size, elapsedMs: elapsedMs)
            }
        }
    }

    private func paintPedestal(context: inout GraphicsContext, size: CGSize, elapsedMs: Double) {
        let width = size.width
        let height = size.height
        guard width > 10, height > 10 else { return }

        context.fill(Path(CGRect(origin: .zero, size: size)), with: .color(palette.background))

        let act = effectiveAct.act
        let tps = effectiveAct.tps
        let hasTps = tps > 0.05 && act != "sleep" && act != "failed"
        let activity = min(1, max(0, machine.loadVisualState.activity))
        let sessions = max(0, Int(effectiveAct.sessions.rounded()))
        let cpuRatio = machine.cpuPercent.map { min(1, max(0, $0 / 100)) }
        let memRatio = machine.memoryPercent.map { min(1, max(0, $0 / 100)) }
        let cacheRatio = min(1, max(0, machine.cachePercent / 100))
        let outTps = (machine.oneMinute.outputTokens ?? 0) / 60
        let reasonTps = (machine.oneMinute.reasoningOutputTokens ?? 0) / 60
        let reasonRatio = outTps > 0 ? min(1, max(0, reasonTps / outTps)) : 0

        let hotAccent = palette.id == .nothing ? palette.accent : palette.warn
        let stateColor: Color = switch act {
        case "waiting": palette.warn
        case "failed": palette.danger
        case "review": palette.accent
        case "turbo": hotAccent
        default: palette.statusColor(machine.loadVisualState.state)
        }

        let localHour = Calendar.current.component(.hour, from: .now)
        let isNight = localHour >= 21 || localHour < 7
        let cx = width * 0.5
        let cy = height * 0.5
        let baseY = (height * 0.755).rounded()
        let spanX = min(width * 0.43, height * 0.6)
        let px = max(2.0, (min(width, height) / 124.0).rounded())

        VibeBackdropRenderer.drawBackdrop(
            in: &context,
            width: width,
            height: height,
            elapsedMs: elapsedMs,
            palette: palette,
            glowColor: stateColor,
            glowStrength: act == "sleep" ? 0.04 : activity * 0.75,
            gridStep: px * 10,
            compactHud: true
        )

        if isNight || act == "sleep" {
            if palette.id != .nothing {
                let gradient = Gradient(colors: [
                    palette.warn.opacity(act == "sleep" ? 0.09 : 0.14),
                    stateColor.opacity(0.08 + activity * 0.10),
                    .clear,
                ])
                context.fill(
                    Path(CGRect(origin: .zero, size: size)),
                    with: .radialGradient(
                        gradient,
                        center: CGPoint(x: cx, y: height * 0.1),
                        startRadius: 6,
                        endRadius: max(width, height) * 0.64
                    )
                )
            }
            for i in 0..<14 {
                let sx = (((Double(i + 1) * 0.754877 + 0.13).truncatingRemainder(dividingBy: 1)) * 0.88 + 0.06) * width
                let sy = (((Double(i + 1) * 0.569840 + 0.17).truncatingRemainder(dividingBy: 1)) * 0.34 + 0.07) * height
                let twinkle = 0.25 + 0.75 * (0.5 + 0.5 * sin(elapsedMs / Double(1050 + (i % 5) * 320) + Double(i) * 1.9))
                context.fill(
                    Path(CGRect(x: sx.rounded(), y: sy.rounded(), width: px, height: px)),
                    with: .color((i.isMultiple(of: 4) ? palette.warn : palette.text).opacity(twinkle * (act == "sleep" ? 0.58 : 0.42)))
                )
            }
        }

        // 1. Left Pixel Server Rack (CPU & MEM 8-segment columns)
        let rackW = px * 13
        let rackH = px * 26
        let rackX = max(px * 4, (cx - spanX * 0.96 - rackW * 0.35).rounded())
        let rackY = (baseY - rackH - px * 2).rounded()
        drawServerRack(in: &context, x: rackX, y: rackY, w: rackW, h: rackH, px: px, cpu: cpuRatio, mem: memRatio, hasTps: hasTps, act: act, elapsedMs: elapsedMs, stateColor: stateColor)

        // 2. Right Operator Terminal + 6-cartridge Session Dock
        let termW = px * 16
        let termH = px * 22
        let termX = min(width - termW - px * 4, (cx + spanX * 0.96 - termW * 0.65).rounded())
        let termY = (baseY - termH - px * 5.5).rounded()
        drawTerminalDock(in: &context, x: termX, y: termY, w: termW, h: termH, px: px, tps: tps, hasTps: hasTps, sessions: sessions, cacheRatio: cacheRatio, reasonRatio: reasonRatio, act: act, elapsedMs: elapsedMs, stateColor: stateColor)

        // 3. Workbench Deck + Token Pipeline Conveyor
        let deckLeft = max(px * 3, rackX - px * 2)
        let deckRight = min(width - px * 3, termX + termW + px * 2)
        let deckW = max(px * 20, deckRight - deckLeft)
        let deckH = px * 6

        context.fill(Path(CGRect(x: deckLeft, y: baseY, width: deckW, height: deckH)), with: .color(palette.background.opacity(0.94)))
        context.fill(Path(CGRect(x: deckLeft, y: baseY, width: deckW, height: max(1, (px * 0.8).rounded()))), with: .color(stateColor.opacity(act == "sleep" ? 0.28 : 0.72)))
        context.fill(Path(CGRect(x: deckLeft + px * 2, y: baseY + deckH, width: deckW - px * 4, height: max(1, (px * 0.7).rounded()))), with: .color(palette.secondary.opacity(0.22)))

        let slotStep = px * 4
        var slotX = deckLeft + px * 3
        while slotX < deckRight - px * 3 {
            context.fill(Path(CGRect(x: slotX, y: baseY + px * 2.4, width: px * 2, height: max(1, (px * 0.8).rounded()))), with: .color(palette.grid.opacity(0.55)))
            slotX += slotStep
        }

        let padW = (spanX * 0.92).rounded()
        let padX = (cx - padW * 0.5).rounded()
        context.fill(Path(CGRect(x: padX, y: baseY - px, width: padW, height: px * 2)), with: .color(stateColor.opacity(act == "sleep" ? 0.14 : 0.24 + activity * 0.22)))
        context.fill(Path(CGRect(x: padX, y: baseY - px, width: px * 1.5, height: px * 1.5)), with: .color(stateColor.opacity(0.82)))
        context.fill(Path(CGRect(x: padX + padW - px * 1.5, y: baseY - px, width: px * 1.5, height: px * 1.5)), with: .color(stateColor.opacity(0.82)))

        if hasTps {
            let packetCount = act == "turbo" ? 10 : max(4, min(8, 3 + Int((activity * 5).rounded())))
            let cycleMs = max(1_100, 2_600 - activity * 1_200)
            let startX = rackX + rackW + px
            let endX = termX - px * 2
            let span = max(px * 8, endX - startX)
            for i in 0..<packetCount {
                let period = cycleMs * (0.9 + Double(i % 3) * 0.11)
                let phase = ((elapsedMs / period) + Double(i) / Double(packetCount)).truncatingRemainder(dividingBy: 1)
                let pktX = ((startX + span * phase) / px).rounded() * px
                let isOut = phase >= 0.5
                let pktColor: Color = (isOut && reasonRatio > 0.15 && i.isMultiple(of: 2))
                    ? hotAccent
                    : isOut ? palette.accent : (!isOut && cacheRatio > 0.25 && i % 2 == 1 ? palette.primary : palette.secondary)
                let hopY = (sin(phase * .pi * 4) * px * 0.6).rounded()
                context.fill(
                    Path(CGRect(x: pktX, y: baseY - px * 2.2 + hopY, width: px * 1.8, height: px * 1.8)),
                    with: .color(pktColor.opacity(sin(phase * .pi) * 0.92))
                )
            }
        }

        // 4. State VFX (Zzz / Waiting ! / Turbo sparks / Done celebration)
        if act == "sleep" {
            for i in 0..<3 {
                let phase = ((elapsedMs / 3_800) + Double(i) / 3.0).truncatingRemainder(dividingBy: 1)
                let dx = cx + spanX * 0.34 + phase * 22 + sin(phase * .pi * 2 + Double(i)) * 4
                let dy = cy * 0.54 - phase * 46
                DotMatrixGlyphs.draw("Z", in: &context, x: dx, y: dy, dotSize: 1.6 + phase * 1.4, color: palette.secondary, alpha: sin(phase * .pi) * 0.72)
            }
        } else if act == "waiting" {
            let pulse = 0.5 + 0.5 * sin(elapsedMs / 210)
            let offset = spanX * 0.68 * 0.76
            let bCy = cy * 0.46
            for dir in [-1.0, 1.0] {
                let bx = cx + dir * offset
                var bracket = Path()
                bracket.move(to: CGPoint(x: bx - dir * 7, y: bCy - 24))
                bracket.addLine(to: CGPoint(x: bx, y: bCy - 24))
                bracket.addLine(to: CGPoint(x: bx, y: bCy + 24))
                bracket.addLine(to: CGPoint(x: bx - dir * 7, y: bCy + 24))
                context.stroke(bracket, with: .color(palette.warn.opacity(0.45 + pulse * 0.5)), lineWidth: 2)
            }
            DotMatrixGlyphs.draw("!", in: &context, x: cx - offset - 14, y: bCy - 8, dotSize: 2.2, color: palette.warn, alpha: 0.55 + pulse * 0.42)
            DotMatrixGlyphs.draw("!", in: &context, x: cx + offset + 5, y: bCy - 8, dotSize: 2.2, color: palette.warn, alpha: 0.55 + pulse * 0.42)
        } else if act == "done" {
            let colors = [palette.primary, palette.warn, palette.secondary, palette.accent]
            for i in 0..<12 {
                let phase = ((elapsedMs / 1_100) + Double(i) / 12.0).truncatingRemainder(dividingBy: 1)
                let angle = -.pi * 0.88 + (Double(i) / 11.0) * .pi * 0.76
                let dist = spanX * 0.75 * (0.28 + phase * 0.82)
                let sx = cx + cos(angle) * dist
                let sy = cy * 0.58 + sin(angle) * dist + phase * phase * 18
                context.fill(
                    Path(CGRect(x: sx.rounded() - 2, y: sy.rounded() - 2, width: 4, height: 4)),
                    with: .color(colors[i % colors.count].opacity((1 - phase) * 0.92))
                )
            }
        } else if act == "work" || act == "turbo" {
            let isTurbo = act == "turbo"
            let count = isTurbo ? 16 : 7
            let cycle = isTurbo ? 1_250.0 : 2_300.0
            let colors = [palette.primary, palette.secondary, palette.warn, palette.accent]
            for i in 0..<count {
                let p = ((elapsedMs / (cycle * (0.85 + Double(i % 4) * 0.1))) + (Double(i) * 0.754877).truncatingRemainder(dividingBy: 1)).truncatingRemainder(dividingBy: 1)
                let side = i.isMultiple(of: 2) ? -1.0 : 1.0
                let lane = 0.36 + Double((i * 37) % 10) / 20.0
                let sx = cx + side * spanX * 0.58 * lane + sin(p * .pi * 2 + Double(i)) * 3
                let sy = (baseY - px * 2) - p * (height * (isTurbo ? 0.62 : 0.44))
                let sh = isTurbo ? (i.isMultiple(of: 3) ? 6.0 : 4.0) : 3.0
                context.fill(
                    Path(CGRect(x: sx.rounded(), y: sy.rounded(), width: 2, height: sh)),
                    with: .color(colors[i % colors.count].opacity(sin(p * .pi) * (isTurbo ? 0.85 : 0.54)))
                )
            }
        }
    }

    private func drawServerRack(
        in context: inout GraphicsContext,
        x: Double,
        y: Double,
        w: Double,
        h: Double,
        px: Double,
        cpu: Double?,
        mem: Double?,
        hasTps: Bool,
        act: String,
        elapsedMs: Double,
        stateColor: Color
    ) {
        let fontPx = max(7.0, (px * 2.4).rounded())
        let labelOpacity = act == "sleep" ? 0.45 : 0.86
        context.draw(
            Text("CPU").font(.system(size: fontPx, weight: .bold, design: .monospaced)).foregroundColor(palette.primary.opacity(labelOpacity)),
            at: CGPoint(x: x + px * 3.5, y: y - 4),
            anchor: .bottom
        )
        context.draw(
            Text("MEM").font(.system(size: fontPx, weight: .bold, design: .monospaced)).foregroundColor(palette.secondary.opacity(labelOpacity)),
            at: CGPoint(x: x + w - px * 3.5, y: y - 4),
            anchor: .bottom
        )

        let rect = CGRect(x: x, y: y, width: w, height: h)
        context.fill(Path(rect), with: .color(palette.background.opacity(0.94)))
        let borderColor = act == "waiting" ? palette.warn : hasTps ? stateColor : palette.muted
        context.stroke(Path(rect), with: .color(borderColor.opacity(act == "sleep" ? 0.38 : 0.78)), lineWidth: max(1, px * 0.65))

        let blink = Int(elapsedMs / (hasTps ? 260 : 900)).isMultiple(of: 2)
        let beaconColor: Color = (cpu ?? 0) >= 0.88 ? palette.danger : act == "waiting" ? palette.warn : hasTps ? palette.primary : palette.secondary
        context.fill(
            Path(CGRect(x: x + px * 2, y: y + px * 1.6, width: px * 2, height: px * 1.4)),
            with: .color(beaconColor.opacity(blink ? 0.92 : 0.35))
        )
        context.fill(
            Path(CGRect(x: x + px * 5.5, y: y + px * 1.8, width: w - px * 7.5, height: px)),
            with: .color(palette.muted.opacity(0.45))
        )

        let segs = 8
        let colW = px * 3.6
        let segH = px * 1.6
        let segGap = px * 0.85
        let startY = y + h - px * 2.5 - segH
        let columns: [(Double?, Double, Color)] = [
            (cpu, x + px * 2.1, palette.primary),
            (mem, x + w - px * 2.1 - colW, palette.secondary),
        ]

        for (ratio, colX, activeColor) in columns {
            let lit = ratio.map { Int(($0 * Double(segs)).rounded()) } ?? 0
            let hot = (ratio ?? 0) >= 0.88
            let warm = (ratio ?? 0) >= 0.75
            for s in 0..<segs {
                let sy = (startY - Double(s) * (segH + segGap)).rounded()
                let segRect = CGRect(x: colX.rounded(), y: sy, width: colW.rounded(), height: segH.rounded())
                if s >= lit {
                    context.fill(Path(segRect), with: .color(palette.grid.opacity(ratio == nil ? 0.22 : 0.42)))
                } else {
                    let segColor: Color = s >= 7 && hot ? palette.danger : (s >= 6 && (hot || warm)) ? palette.warn : activeColor
                    context.fill(Path(segRect), with: .color(segColor.opacity(act == "sleep" ? 0.45 : 0.9)))
                }
            }
        }
    }

    private func drawTerminalDock(
        in context: inout GraphicsContext,
        x: Double,
        y: Double,
        w: Double,
        h: Double,
        px: Double,
        tps: Double,
        hasTps: Bool,
        sessions: Int,
        cacheRatio: Double,
        reasonRatio: Double,
        act: String,
        elapsedMs: Double,
        stateColor: Color
    ) {
        let fontPx = max(7.0, (px * 2.4).rounded())
        let headerColor = act == "waiting" ? palette.warn : hasTps ? stateColor : palette.muted
        context.draw(
            Text(hasTps ? "\(MetricFormat.tpsShort(tps)) TPS" : "STANDBY")
                .font(.system(size: fontPx, weight: .bold, design: .monospaced))
                .foregroundColor(headerColor.opacity(act == "sleep" ? 0.45 : 0.88)),
            at: CGPoint(x: x + w * 0.5, y: y - 4),
            anchor: .bottom
        )

        let monH = (h * 0.62).rounded()
        let monRect = CGRect(x: x, y: y, width: w, height: monH)
        context.fill(Path(monRect), with: .color(palette.background.opacity(0.94)))
        context.stroke(
            Path(monRect),
            with: .color((act == "waiting" ? palette.warn : hasTps ? palette.secondary : palette.muted).opacity(act == "sleep" ? 0.38 : 0.78)),
            lineWidth: max(1, px * 0.65)
        )
        context.fill(
            Path(CGRect(x: (x + w * 0.38).rounded(), y: y + monH, width: (w * 0.24).rounded(), height: px * 2)),
            with: .color(palette.muted.opacity(0.5))
        )

        let innerX = x + px * 2
        let innerY = y + px * 2
        let innerW = w - px * 4
        if act == "waiting" {
            let pulse = 0.45 + 0.55 * (0.5 + 0.5 * sin(elapsedMs / 190))
            DotMatrixGlyphs.draw("!", in: &context, x: x + w * 0.5 - px * 1.5, y: innerY + px * 0.5, dotSize: px * 0.95, color: palette.warn, alpha: pulse)
        } else {
            let stepMs = max(75.0, 340.0 - min(240.0, sqrt(tps) * 4.5))
            let scrollStep = hasTps ? Int(elapsedMs / stepMs) : 0
            for r in 0..<4 {
                let seed = (r + scrollStep) % 7
                let frac = hasTps ? (0.34 + Double((seed * 37) % 10) * 0.062) : (r == 0 ? 0.28 : 0)
                guard frac > 0 else { continue }
                let ly = (innerY + Double(r) * px * 2.3).rounded()
                let lineColor: Color = r.isMultiple(of: 3) ? palette.primary : (reasonRatio > 0.2 && r % 2 == 1) ? palette.accent : cacheRatio > 0.4 ? palette.secondary : palette.primary
                let alpha = act == "sleep" ? 0.25 : (hasTps ? 0.86 : (Int(elapsedMs / 520).isMultiple(of: 2) ? 0.7 : 0.2))
                context.fill(
                    Path(CGRect(x: innerX, y: ly, width: max(px * 2, (innerW * frac).rounded()), height: max(1, (px * 1.1).rounded()))),
                    with: .color(lineColor.opacity(alpha))
                )
            }
        }

        let dockY = y + monH + px * 2
        let dockH = h - monH - px * 2
        let dockRect = CGRect(x: x, y: dockY, width: w, height: dockH)
        context.fill(Path(dockRect), with: .color(palette.background.opacity(0.94)))
        context.stroke(Path(dockRect), with: .color(palette.muted.opacity(0.5)), lineWidth: max(1, px * 0.65))

        let maxSlots = 6
        let litSlots = min(maxSlots, sessions)
        let slotAreaW = w - px * 3
        let slotW = max(px, floor(slotAreaW / Double(maxSlots)) - px * 0.6)
        for s in 0..<maxSlots {
            let sx = (x + px * 1.6 + Double(s) * (slotAreaW / Double(maxSlots))).rounded()
            let sy = (dockY + px * 1.4).rounded()
            let sh = max(px * 2, dockH - px * 2.8)
            let isLit = s < litSlots
            let color = isLit ? (hasTps ? stateColor : palette.secondary) : palette.grid
            let alpha = isLit ? (hasTps ? 0.92 : 0.72) : 0.32
            context.fill(Path(CGRect(x: sx, y: sy, width: slotW, height: sh)), with: .color(color.opacity(alpha)))
        }

        context.draw(
            Text(sessions > 0 ? "×\(sessions)" : "×0")
                .font(.system(size: fontPx, weight: .bold, design: .monospaced))
                .foregroundColor((sessions > 0 ? palette.text : palette.muted).opacity(act == "sleep" ? 0.42 : 0.82)),
            at: CGPoint(x: x + w * 0.5, y: dockY + dockH + 3),
            anchor: .top
        )
    }
}

private struct PetPuppetCanvas: View {
    let assets: BundledPuppetAssets
    let machineName: String
    let pet: PetStatus
    let effectiveAct: EffectivePetAct
    let allowPatrol: Bool
    let paused: Bool
    let reduceMotion: Bool
    let pokedAt: Date?
    let onTap: () -> Void

    @State private var startedAt = Date.now
    @State private var smoothPoseState = SmoothPoseBox()

    private final class SmoothPoseBox {
        var pose: PuppetPose? = nil
        var lastDate: Date? = nil
    }

    var body: some View {
        TimelineView(.animation(minimumInterval: reduceMotion ? 0.11 : (effectiveAct.act == "sleep" ? 0.045 : 1.0 / 60.0), paused: paused)) { timeline in
            Canvas { context, size in
                drawPuppet(in: &context, size: size, now: timeline.date)
            }
        }
        .contentShape(Rectangle())
        .onTapGesture(perform: onTap)
    }

    private func drawPuppet(in context: inout GraphicsContext, size: CGSize, now: Date) {
        let width = size.width
        let height = size.height
        guard width > 20, height > 20 else { return }

        let elapsedMs = max(0, now.timeIntervalSince(startedAt) * 1_000)
        let pokedAgoMs = pokedAt.map { max(0, now.timeIntervalSince($0) * 1_000) } ?? .infinity

        let rig = assets.rig
        var fitScale = min(width / rig.logicalWidth, height / rig.logicalHeight) * 0.96
        let floorCanvasY = min(height - 14, height * 0.756)
        let topSafeY = max(34, height * 0.105)
        let availStageH = max(80, floorCanvasY - topSafeY)
        let maxScaleForStage = availStageH / (rig.groundY + 18)
        fitScale = min(fitScale, maxScaleForStage)

        let maxPatrolLogical = allowPatrol
            ? min(48, max(20, (width * 0.25) / max(0.05, fitScale)))
            : 0

        let timelineState = PetActArbiter.normalizeTimelineState(effectiveAct.timelineState)
        let target = PetPuppetMath.samplePose(
            species: assets.species,
            elapsedMs: elapsedMs,
            state: timelineState,
            effectiveAct: effectiveAct.act,
            tps: effectiveAct.tps,
            allowPatrol: allowPatrol,
            maxPatrolPx: maxPatrolLogical,
            reduceMotion: reduceMotion,
            seedKey: "\(machineName):\(pet.id)",
            pokedAgoMs: pokedAgoMs
        )

        let dtSec = smoothPoseState.lastDate.map { max(0.004, min(0.08, now.timeIntervalSince($0))) } ?? 0.016
        smoothPoseState.lastDate = now
        if smoothPoseState.pose == nil || reduceMotion {
            smoothPoseState.pose = target
        } else {
            let k = 1 - exp(-dtSec * 11.5)
            smoothPoseState.pose?.blend(toward: target, factor: k)
        }
        let pose = smoothPoseState.pose ?? target

        let originX = width * 0.5 - rig.centerX * fitScale
        let originY = floorCanvasY - rig.groundY * fitScale

        context.drawLayer { layer in
            layer.translateBy(x: originX, y: originY)
            layer.scaleBy(x: fitScale, y: fitScale)

            let cx = rig.centerX + pose.rootX
            let floorY = rig.groundY

            // 1. Desk reflected telemetry glow pool
            let deskGlowAlpha = pose.glowTheme.intensity * 0.46 * pose.glowPulse * pose.shadowScale
            layer.drawLayer { glow in
                glow.blendMode = .plusLighter
                glow.translateBy(x: cx, y: floorY + 2)
                glow.scaleBy(x: 1.85, y: 0.36)
                drawRadialGlow(in: &glow, center: .zero, radius: 72 * pose.shadowScale, rgb: pose.glowTheme.desk, alpha: deskGlowAlpha)
            }

            // 2. Ground contact shadow + per-foot AO ellipses
            layer.drawLayer { sh in
                sh.translateBy(x: cx, y: floorY + 1.5)
                sh.scaleBy(x: 1.58 * pose.shadowScale, y: 0.32 * pose.shadowScale)
                let shGrad = Gradient(stops: [
                    .init(color: Color(red: 1 / 255, green: 4 / 255, blue: 10 / 255).opacity(min(0.92, pose.shadowAlpha * 1.05)), location: 0),
                    .init(color: Color(red: 2 / 255, green: 6 / 255, blue: 12 / 255).opacity(pose.shadowAlpha * 0.48), location: 0.55),
                    .init(color: .clear, location: 1),
                ])
                sh.fill(
                    Path(ellipseIn: CGRect(x: -66, y: -66, width: 132, height: 132)),
                    with: .radialGradient(shGrad, center: .zero, startRadius: 10, endRadius: 66)
                )
            }

            // 3. Layered hierarchical puppet bones
            layer.drawLayer { puppet in
                puppet.translateBy(x: pose.rootX, y: pose.rootY)

                if assets.species == .xunxun, let jTail = rig.joints["tail"], let pTail = rig.parts["tail"], let tailCG = assets.parts["tail"] {
                    drawPart(&puppet, cgImage: tailCG, spec: pTail, x: (jTail.x ?? 0) + pose.torsoX * 0.65, y: (jTail.y ?? 0) + pose.torsoY * 0.65, scale: jTail.scale, rot: (jTail.restRot ?? 0) + pose.tailRot)
                }

                if let jFootR = rig.joints["foot_r"], let pFootR = rig.parts["foot_r"], let footRCG = assets.parts["foot_r"] {
                    drawPart(&puppet, cgImage: footRCG, spec: pFootR, x: (jFootR.x ?? 0) + pose.footRX, y: (jFootR.y ?? 0) + pose.footRY, scale: jFootR.scale, rot: (jFootR.restRot ?? 0) + pose.footRRot)
                }
                if let jFootL = rig.joints["foot_l"], let pFootL = rig.parts["foot_l"], let footLCG = assets.parts["foot_l"] {
                    drawPart(&puppet, cgImage: footLCG, spec: pFootL, x: (jFootL.x ?? 0) + pose.footLX, y: (jFootL.y ?? 0) + pose.footLY, scale: jFootL.scale, rot: (jFootL.restRot ?? 0) + pose.footLRot)
                }

                guard let jTorso = rig.joints["torso"], let pTorso = rig.parts["torso"], let torsoCG = assets.parts["torso"] else {
                    return
                }
                let tx = (jTorso.x ?? 0) + pose.torsoX
                let ty = (jTorso.y ?? 0) + pose.torsoY

                puppet.drawLayer { torsoLayer in
                    torsoLayer.translateBy(x: tx, y: ty)
                    torsoLayer.rotate(by: Angle(radians: pose.torsoRot))
                    torsoLayer.scaleBy(x: pose.torsoScaleX, y: pose.torsoScaleY)
                    torsoLayer.translateBy(x: -(jTorso.x ?? 0), y: -(jTorso.y ?? 0))

                    if assets.species == .xunxun {
                        drawPart(&torsoLayer, cgImage: torsoCG, spec: pTorso, x: jTorso.x ?? 0, y: jTorso.y ?? 0, scale: jTorso.scale, rot: 0)
                        if let collar = rig.glowAnchors?["collar"] {
                            torsoLayer.drawLayer { g in
                                g.blendMode = .plusLighter
                                drawRadialGlow(
                                    in: &g,
                                    center: CGPoint(x: (jTorso.x ?? 0) + collar.dx, y: (jTorso.y ?? 0) + collar.dy),
                                    radius: collar.r * (0.94 + 0.12 * pose.glowPulse),
                                    rgb: pose.glowTheme.core,
                                    alpha: pose.glowTheme.intensity * 0.18 * pose.glowPulse
                                )
                            }
                        }
                        if let jRibbon = rig.joints["ribbon"], let pRibbon = rig.parts["ribbon"], let ribbonCG = assets.parts["ribbon"] {
                            drawPart(&torsoLayer, cgImage: ribbonCG, spec: pRibbon, x: jRibbon.x ?? 0, y: jRibbon.y ?? 0, scale: jRibbon.scale, rot: (jRibbon.restRot ?? 0) + pose.ribbonRot)
                        }
                        if let jArmR = rig.joints["arm_r"], let pArmR = rig.parts["arm_r"], let armRCG = assets.parts["arm_r"] {
                            drawPart(&torsoLayer, cgImage: armRCG, spec: pArmR, x: jArmR.x ?? 0, y: (jArmR.y ?? 0) + pose.armRY, scale: jArmR.scale, rot: (jArmR.restRot ?? 0) + pose.armRRot)
                        }
                        if let jArmL = rig.joints["arm_l"], let pArmL = rig.parts["arm_l"], let armLCG = assets.parts["arm_l"] {
                            drawPart(&torsoLayer, cgImage: armLCG, spec: pArmL, x: jArmL.x ?? 0, y: (jArmL.y ?? 0) + pose.armLY, scale: jArmL.scale, rot: (jArmL.restRot ?? 0) + pose.armLRot)
                        }
                        if let jHead = rig.joints["head"],
                           let headSpec = rig.parts[pose.expression.rawValue] ?? rig.parts["head_neutral"],
                           let headCG = assets.parts[pose.expression.rawValue] ?? assets.parts["head_neutral"] {
                            let hx = (jHead.x ?? 0) + pose.headX
                            let hy = (jHead.y ?? 0) + pose.headY
                            torsoLayer.drawLayer { headLayer in
                                headLayer.translateBy(x: hx, y: hy)
                                headLayer.rotate(by: Angle(radians: pose.headRot))
                                if let jEarR = rig.joints["ear_r"], let pEarR = rig.parts["ear_r"], let earRCG = assets.parts["ear_r"] {
                                    drawPart(&headLayer, cgImage: earRCG, spec: pEarR, x: jEarR.dx ?? 0, y: jEarR.dy ?? 0, scale: jEarR.scale, rot: (jEarR.restRot ?? 0) + pose.earRRot)
                                }
                                if let jEarL = rig.joints["ear_l"], let pEarL = rig.parts["ear_l"], let earLCG = assets.parts["ear_l"] {
                                    drawPart(&headLayer, cgImage: earLCG, spec: pEarL, x: jEarL.dx ?? 0, y: jEarL.dy ?? 0, scale: jEarL.scale, rot: (jEarL.restRot ?? 0) + pose.earLRot)
                                }
                                drawPart(&headLayer, cgImage: headCG, spec: headSpec, x: 0, y: 0, scale: jHead.scale, rot: 0)

                                let blushBoost = pose.expression == .headHappy ? 1.45 : 1.0
                                let blushAlpha = pose.glowTheme.intensity * 0.14 * pose.glowPulse * blushBoost
                                headLayer.drawLayer { blush in
                                    blush.blendMode = .plusLighter
                                    if let cR = rig.glowAnchors?["cheek_r"] {
                                        drawRadialGlow(in: &blush, center: CGPoint(x: cR.dx, y: cR.dy), radius: cR.r, rgb: pose.glowTheme.lens, alpha: blushAlpha)
                                    }
                                    if let cL = rig.glowAnchors?["cheek_l"] {
                                        drawRadialGlow(in: &blush, center: CGPoint(x: cL.dx, y: cL.dy), radius: cL.r, rgb: pose.glowTheme.lens, alpha: blushAlpha)
                                    }
                                }
                            }
                        }
                    } else {
                        // Ledger Owl v2
                        if let jWingR = rig.joints["wing_r"], let pWingR = rig.parts["wing_r"], let wingRCG = assets.parts["wing_r"] {
                            drawPart(&torsoLayer, cgImage: wingRCG, spec: pWingR, x: jWingR.x ?? 0, y: (jWingR.y ?? 0) + pose.wingRY, scale: jWingR.scale, rot: (jWingR.restRot ?? 0) + pose.wingRRot)
                        }
                        drawPart(&torsoLayer, cgImage: torsoCG, spec: pTorso, x: jTorso.x ?? 0, y: jTorso.y ?? 0, scale: jTorso.scale, rot: 0)

                        if let core = rig.glowAnchors?["core"] {
                            torsoLayer.drawLayer { g in
                                g.blendMode = .plusLighter
                                drawRadialGlow(
                                    in: &g,
                                    center: CGPoint(x: (jTorso.x ?? 0) + core.dx, y: (jTorso.y ?? 0) + core.dy),
                                    radius: core.r * (0.95 + 0.14 * pose.glowPulse),
                                    rgb: pose.glowTheme.core,
                                    alpha: pose.glowTheme.intensity * 0.44 * pose.glowPulse
                                )
                            }
                        }

                        if let jLedger = rig.joints["ledger"], let pLedger = rig.parts["ledger"], let ledgerCG = assets.parts["ledger"] {
                            let lx = (jLedger.x ?? 0) + pose.ledgerX
                            let ly = (jLedger.y ?? 0) + pose.ledgerY
                            let lRot = (jLedger.restRot ?? 0) + pose.ledgerRot
                            drawPart(&torsoLayer, cgImage: ledgerCG, spec: pLedger, x: lx, y: ly, scale: jLedger.scale * pose.ledgerScale, rot: lRot)
                            if let ledgerGlow = rig.glowAnchors?["ledger"] {
                                torsoLayer.drawLayer { g in
                                    g.blendMode = .plusLighter
                                    drawRadialGlow(
                                        in: &g,
                                        center: CGPoint(x: lx + ledgerGlow.dx, y: ly + ledgerGlow.dy),
                                        radius: ledgerGlow.r * pose.ledgerScale,
                                        rgb: pose.glowTheme.lens,
                                        alpha: pose.glowTheme.intensity * 0.24 * pose.glowPulse
                                    )
                                }
                            }
                        }

                        if let jWingL = rig.joints["wing_l"], let pWingL = rig.parts["wing_l"], let wingLCG = assets.parts["wing_l"] {
                            drawPart(&torsoLayer, cgImage: wingLCG, spec: pWingL, x: (jWingL.x ?? 0) + pose.wingLX, y: (jWingL.y ?? 0) + pose.wingLY, scale: jWingL.scale, rot: (jWingL.restRot ?? 0) + pose.wingLRot)
                        }

                        if let jHead = rig.joints["head"],
                           let headSpec = rig.parts[pose.expression.rawValue] ?? rig.parts["head_neutral"],
                           let headCG = assets.parts[pose.expression.rawValue] ?? assets.parts["head_neutral"] {
                            let hx = (jHead.x ?? 0) + pose.headX
                            let hy = (jHead.y ?? 0) + pose.headY
                            torsoLayer.drawLayer { headLayer in
                                headLayer.translateBy(x: hx, y: hy)
                                headLayer.rotate(by: Angle(radians: pose.headRot))
                                drawPart(&headLayer, cgImage: headCG, spec: headSpec, x: 0, y: 0, scale: jHead.scale, rot: 0)

                                headLayer.drawLayer { lensLayer in
                                    lensLayer.blendMode = .plusLighter
                                    let lensAlpha = pose.glowTheme.intensity * 0.34 * pose.glowPulse
                                    let glintAlpha = pose.expression == .headBlink ? 0 : pose.glowTheme.intensity * 0.38 * pose.glowPulse
                                    if let gR = rig.glowAnchors?["goggle_r"] {
                                        drawRadialGlow(in: &lensLayer, center: CGPoint(x: gR.dx, y: gR.dy), radius: gR.r, rgb: pose.glowTheme.lens, alpha: lensAlpha)
                                        drawOpticGlint(in: &lensLayer, center: CGPoint(x: gR.dx, y: gR.dy), radius: gR.r, gazeX: pose.gazeX, gazeY: pose.gazeY, alpha: glintAlpha)
                                    }
                                    if let gL = rig.glowAnchors?["goggle_l"] {
                                        drawRadialGlow(in: &lensLayer, center: CGPoint(x: gL.dx, y: gL.dy), radius: gL.r, rgb: pose.glowTheme.lens, alpha: lensAlpha)
                                        drawOpticGlint(in: &lensLayer, center: CGPoint(x: gL.dx, y: gL.dy), radius: gL.r, gazeX: pose.gazeX, gazeY: pose.gazeY, alpha: glintAlpha)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    private func drawPart(
        _ context: inout GraphicsContext,
        cgImage: CGImage,
        spec: PuppetRigPart,
        x: Double,
        y: Double,
        scale: Double,
        rot: Double
    ) {
        context.drawLayer { partLayer in
            partLayer.translateBy(x: x, y: y)
            if rot != 0 {
                partLayer.rotate(by: Angle(radians: rot))
            }
            partLayer.scaleBy(x: scale, y: scale)
            let rect = CGRect(
                x: -spec.w * spec.pivotX,
                y: -spec.h * spec.pivotY,
                width: spec.w,
                height: spec.h
            )
            partLayer.draw(Image(decorative: cgImage, scale: 1.0), in: rect)
        }
    }

    private func drawRadialGlow(
        in context: inout GraphicsContext,
        center: CGPoint,
        radius: Double,
        rgb: PuppetRGB,
        alpha: Double
    ) {
        guard alpha > 0.01, radius > 1 else { return }
        let base = Color(red: rgb.r / 255, green: rgb.g / 255, blue: rgb.b / 255)
        let grad = Gradient(stops: [
            .init(color: base.opacity(alpha), location: 0),
            .init(color: base.opacity(alpha * 0.42), location: 0.45),
            .init(color: base.opacity(0), location: 1),
        ])
        let rect = CGRect(x: center.x - radius, y: center.y - radius, width: radius * 2, height: radius * 2)
        context.fill(
            Path(ellipseIn: rect),
            with: .radialGradient(grad, center: center, startRadius: radius * 0.08, endRadius: radius)
        )
    }

    private func drawOpticGlint(
        in context: inout GraphicsContext,
        center: CGPoint,
        radius: Double,
        gazeX: Double,
        gazeY: Double,
        alpha: Double
    ) {
        guard alpha > 0.02 else { return }
        let gx = center.x + gazeX * radius * 0.24 - radius * 0.22
        let gy = center.y + gazeY * radius * 0.20 - radius * 0.24
        let r = max(1.8, radius * 0.15)
        context.fill(
            Path(ellipseIn: CGRect(x: gx - r, y: gy - r, width: r * 2, height: r * 2)),
            with: .color(Color(red: 232 / 255, green: 252 / 255, blue: 1).opacity(min(0.85, alpha)))
        )
    }
}
