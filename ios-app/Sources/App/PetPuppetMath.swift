import Foundation
import CoreGraphics

enum PuppetSpecies: String, Codable, Sendable {
    case ledgerOwl = "ledger-owl"
    case xunxun = "xunxun"
}

enum PuppetExpression: String, CaseIterable, Sendable {
    case headNeutral = "head_neutral"
    case headBlink = "head_blink"
    case headHappy = "head_happy"
    case headFocus = "head_focus"
}

struct PuppetRigPart: Codable, Hashable, Sendable {
    let x: Double
    let y: Double
    let w: Double
    let h: Double
    let pivotX: Double
    let pivotY: Double
}

struct PuppetRigJoint: Codable, Hashable, Sendable {
    var x: Double? = nil
    var y: Double? = nil
    var dx: Double? = nil
    var dy: Double? = nil
    let scale: Double
    var restRot: Double? = nil
}

struct PuppetGlowAnchor: Codable, Hashable, Sendable {
    let bone: String
    let dx: Double
    let dy: Double
    let r: Double
}

struct PuppetRig: Codable, Hashable, Sendable {
    let version: Int
    let species: String
    let atlasWidth: Double
    let atlasHeight: Double
    let logicalWidth: Double
    let logicalHeight: Double
    let groundY: Double
    let centerX: Double
    let parts: [String: PuppetRigPart]
    let joints: [String: PuppetRigJoint]
    let glowAnchors: [String: PuppetGlowAnchor]?
}

struct PuppetRGB: Equatable, Sendable {
    let r: Double
    let g: Double
    let b: Double
}

struct PuppetTelemetryGlow: Equatable, Sendable {
    let core: PuppetRGB
    let lens: PuppetRGB
    let desk: PuppetRGB
    let intensity: Double
    let pulsePeriodMs: Double
}

struct PuppetPatrolSample: Equatable, Sendable {
    let xNorm: Double
    let velNorm: Double
    let facing: Double
    let moving: Bool
}

struct PuppetPose: Equatable, Sendable {
    var expression: PuppetExpression
    var rootX: Double
    var rootY: Double
    var flipX: Bool
    var torsoX: Double
    var torsoY: Double
    var torsoRot: Double
    var torsoScaleX: Double
    var torsoScaleY: Double
    var headX: Double
    var headY: Double
    var headRot: Double
    var earRRot: Double
    var earLRot: Double
    var armRRot: Double
    var armRY: Double
    var armLRot: Double
    var armLY: Double
    var tailRot: Double
    var ribbonRot: Double
    var wingRRot: Double
    var wingRY: Double
    var wingLX: Double
    var wingLY: Double
    var wingLRot: Double
    var ledgerX: Double
    var ledgerY: Double
    var ledgerRot: Double
    var ledgerScale: Double
    var footRX: Double
    var footRY: Double
    var footRRot: Double
    var footLX: Double
    var footLY: Double
    var footLRot: Double
    var gazeX: Double
    var gazeY: Double
    var shadowScale: Double
    var shadowAlpha: Double
    var glowTheme: PuppetTelemetryGlow
    var glowPulse: Double
    var sleepPhase: Double

    mutating func blend(toward target: PuppetPose, factor k: Double) {
        func lerp(_ a: Double, _ b: Double) -> Double { a + (b - a) * k }
        rootX = lerp(rootX, target.rootX)
        rootY = lerp(rootY, target.rootY)
        torsoX = lerp(torsoX, target.torsoX)
        torsoY = lerp(torsoY, target.torsoY)
        torsoRot = lerp(torsoRot, target.torsoRot)
        torsoScaleX = lerp(torsoScaleX, target.torsoScaleX)
        torsoScaleY = lerp(torsoScaleY, target.torsoScaleY)
        headX = lerp(headX, target.headX)
        headY = lerp(headY, target.headY)
        headRot = lerp(headRot, target.headRot)
        earRRot = lerp(earRRot, target.earRRot)
        earLRot = lerp(earLRot, target.earLRot)
        armRRot = lerp(armRRot, target.armRRot)
        armRY = lerp(armRY, target.armRY)
        armLRot = lerp(armLRot, target.armLRot)
        armLY = lerp(armLY, target.armLY)
        tailRot = lerp(tailRot, target.tailRot)
        ribbonRot = lerp(ribbonRot, target.ribbonRot)
        wingRRot = lerp(wingRRot, target.wingRRot)
        wingRY = lerp(wingRY, target.wingRY)
        wingLX = lerp(wingLX, target.wingLX)
        wingLY = lerp(wingLY, target.wingLY)
        wingLRot = lerp(wingLRot, target.wingLRot)
        ledgerX = lerp(ledgerX, target.ledgerX)
        ledgerY = lerp(ledgerY, target.ledgerY)
        ledgerRot = lerp(ledgerRot, target.ledgerRot)
        ledgerScale = lerp(ledgerScale, target.ledgerScale)
        footRX = lerp(footRX, target.footRX)
        footRY = lerp(footRY, target.footRY)
        footRRot = lerp(footRRot, target.footRRot)
        footLX = lerp(footLX, target.footLX)
        footLY = lerp(footLY, target.footLY)
        footLRot = lerp(footLRot, target.footLRot)
        gazeX = lerp(gazeX, target.gazeX)
        gazeY = lerp(gazeY, target.gazeY)
        shadowScale = lerp(shadowScale, target.shadowScale)
        shadowAlpha = lerp(shadowAlpha, target.shadowAlpha)
        expression = target.expression
        glowTheme = target.glowTheme
        glowPulse = target.glowPulse
        sleepPhase = target.sleepPhase
    }
}

struct PetActTracker: Equatable, Sendable {
    var act: String = "chill"
    var workingPeakTps: Double = 0
    var idleSinceMs: Double? = nil
    var doneUntilMs: Double = 0
}

struct EffectivePetAct: Equatable, Sendable {
    let act: String
    let timelineState: String
    let label: String
    let tps: Double
    let sessions: Double
    let justCompleted: Bool
    let tracker: PetActTracker
}

struct PetStatusBubbleInfo: Equatable, Sendable {
    let symbol: String
    let label: String
    let tone: String
}

enum PetActArbiter {
    static let turboEnterTps: Double = 5_000
    static let turboExitTps: Double = 3_200
    static let workEnterTps: Double = 8
    static let workExitTps: Double = 2
    static let sleepIdleThresholdMs: Double = 180_000
    static let doneCelebrationMs: Double = 2_600

    static func normalizeTimelineState(_ state: String) -> String {
        switch state {
        case "waving": "waiting"
        case "done": "jumping"
        case "work": "running"
        case "chill": "idle"
        case "idle", "standby", "sleep", "running", "turbo", "waiting", "review", "failed", "jumping":
            state
        default:
            "idle"
        }
    }

    static func resolveEffectiveAct(
        machine: MachineStatus,
        previousTracker: PetActTracker? = nil,
        nowMs: Double = Date.now.timeIntervalSince1970 * 1_000,
        localHour: Int? = nil,
        sleepIdleMs: Double = sleepIdleThresholdMs,
        doneDurationMs: Double = doneCelebrationMs
    ) -> EffectivePetAct {
        let rawState = machine.pet?.state ?? "idle"
        let machineStatus = machine.status
        let tps = machine.effectiveTps
        let sessions = machine.effectiveSessions
        let resolvedHour = ((localHour ?? Calendar.current.component(.hour, from: Date(timeIntervalSince1970: nowMs / 1_000))) % 24 + 24) % 24

        let prevAct = previousTracker?.act
        let wasTurbo = prevAct == "turbo"
        let wasWorking = prevAct == "work" || wasTurbo
        let prevPeakTps = max(0, previousTracker?.workingPeakTps ?? 0)
        var idleSinceMs = previousTracker?.idleSinceMs
        var doneUntilMs = previousTracker?.doneUntilMs ?? 0

        if machineStatus == "error" || rawState == "failed" {
            return EffectivePetAct(
                act: "failed",
                timelineState: "failed",
                label: "OFFLINE",
                tps: tps,
                sessions: sessions,
                justCompleted: false,
                tracker: PetActTracker(act: "failed", workingPeakTps: 0, idleSinceMs: nil, doneUntilMs: 0)
            )
        }

        if rawState == "waiting" || machineStatus == "stale" {
            return EffectivePetAct(
                act: "waiting",
                timelineState: "waiting",
                label: "NEEDS INPUT",
                tps: tps,
                sessions: sessions,
                justCompleted: false,
                tracker: PetActTracker(act: "waiting", workingPeakTps: prevPeakTps, idleSinceMs: nil, doneUntilMs: 0)
            )
        }

        if rawState == "review" {
            return EffectivePetAct(
                act: "review",
                timelineState: "review",
                label: "REVIEWING",
                tps: tps,
                sessions: sessions,
                justCompleted: false,
                tracker: PetActTracker(act: "review", workingPeakTps: 0, idleSinceMs: nil, doneUntilMs: 0)
            )
        }

        let isTurbo = tps >= turboEnterTps || (wasTurbo && tps >= turboExitTps)
        if isTurbo {
            return EffectivePetAct(
                act: "turbo",
                timelineState: "turbo",
                label: "TURBO",
                tps: tps,
                sessions: sessions,
                justCompleted: false,
                tracker: PetActTracker(act: "turbo", workingPeakTps: max(prevPeakTps, tps), idleSinceMs: nil, doneUntilMs: 0)
            )
        }

        let isWork = rawState == "running" || tps >= workEnterTps || (wasWorking && tps >= workExitTps)
        if isWork {
            return EffectivePetAct(
                act: "work",
                timelineState: "running",
                label: "WORKING",
                tps: tps,
                sessions: sessions,
                justCompleted: false,
                tracker: PetActTracker(act: "work", workingPeakTps: max(prevPeakTps, tps), idleSinceMs: nil, doneUntilMs: 0)
            )
        }

        var justCompleted = false
        if wasWorking && doneDurationMs > 0 {
            doneUntilMs = nowMs + doneDurationMs
            idleSinceMs = nowMs
            justCompleted = true
        }

        if doneUntilMs > nowMs {
            return EffectivePetAct(
                act: "done",
                timelineState: "jumping",
                label: "DONE",
                tps: tps,
                sessions: sessions,
                justCompleted: justCompleted,
                tracker: PetActTracker(act: "done", workingPeakTps: 0, idleSinceMs: idleSinceMs ?? nowMs, doneUntilMs: doneUntilMs)
            )
        }

        if idleSinceMs == nil {
            if let stateSince = machine.pet?.stateSince,
               let parsed = AmbientISO8601.date(from: stateSince)?.timeIntervalSince1970 {
                let stateSinceMs = parsed * 1_000
                idleSinceMs = stateSinceMs <= nowMs ? stateSinceMs : nowMs
            } else {
                idleSinceMs = nowMs
            }
        }

        let isNight = resolvedHour >= 23 || resolvedHour < 7
        let longIdle = nowMs - (idleSinceMs ?? nowMs) >= sleepIdleMs
        if sessions == 0 && (longIdle || isNight) {
            return EffectivePetAct(
                act: "sleep",
                timelineState: "sleep",
                label: "SLEEPING",
                tps: tps,
                sessions: sessions,
                justCompleted: false,
                tracker: PetActTracker(act: "sleep", workingPeakTps: 0, idleSinceMs: idleSinceMs, doneUntilMs: 0)
            )
        }

        return EffectivePetAct(
            act: "chill",
            timelineState: sessions > 0 ? "standby" : "idle",
            label: sessions > 0 ? "STANDBY" : "CHILL",
            tps: tps,
            sessions: sessions,
            justCompleted: false,
            tracker: PetActTracker(act: "chill", workingPeakTps: 0, idleSinceMs: idleSinceMs, doneUntilMs: 0)
        )
    }

    static func resolveStatusBubble(
        petState: String = "idle",
        effectiveAct: String? = nil,
        tps: Double = 0,
        cpu: Double? = nil,
        cachePercent: Double = 0,
        reasonPercent: Double = 0,
        localHour: Int = 12
    ) -> PetStatusBubbleInfo {
        let safeTps = max(0, tps)
        if petState == "failed" || effectiveAct == "failed" {
            return PetStatusBubbleInfo(symbol: "exclamationmark.triangle.fill", label: "FAULT", tone: "danger")
        }
        if let cpu, cpu >= 88 {
            return PetStatusBubbleInfo(symbol: "flame.fill", label: "HOT \(Int(cpu.rounded()))%", tone: "danger")
        }
        if petState == "waiting" || effectiveAct == "waiting" {
            return PetStatusBubbleInfo(symbol: "clock.badge.exclamationmark", label: "AWAITING INPUT", tone: "warn")
        }
        if petState == "review" || effectiveAct == "review" {
            return PetStatusBubbleInfo(symbol: "eye.fill", label: "REVIEWING", tone: "accent")
        }
        if effectiveAct == "done" {
            return PetStatusBubbleInfo(symbol: "sparkles", label: "TASK CLEAR", tone: "primary")
        }
        if effectiveAct == "turbo" || safeTps >= 2_000 {
            return PetStatusBubbleInfo(symbol: "bolt.fill", label: "OVERDRIVE", tone: "primary")
        }
        if reasonPercent >= 22 && safeTps > 10 {
            return PetStatusBubbleInfo(symbol: "sparkles", label: "THINK \(Int(reasonPercent.rounded()))%", tone: "accent")
        }
        if cachePercent >= 75 && safeTps > 10 {
            return PetStatusBubbleInfo(symbol: "shield.checkered", label: "CACHE \(Int(cachePercent.rounded()))%", tone: "primary")
        }
        if effectiveAct == "work" || safeTps > 1 {
            return PetStatusBubbleInfo(symbol: "waveform.path.ecg", label: "CRUNCHING", tone: "primary")
        }
        if effectiveAct == "sleep" {
            return PetStatusBubbleInfo(
                symbol: "moon.stars.fill",
                label: localHour >= 22 || localHour < 6 ? "NIGHT WATCH" : "DEEP SLEEP",
                tone: "secondary"
            )
        }
        if localHour >= 22 || localHour < 6 {
            return PetStatusBubbleInfo(symbol: "moon.fill", label: "NIGHT WATCH", tone: "secondary")
        }
        return PetStatusBubbleInfo(symbol: "sun.max.fill", label: "ON STANDBY", tone: "secondary")
    }
}

enum PetPuppetMath {
    private static let knownOwlHashes: Set<String> = [
        "783854af87d6ee8639843ca7812917e062345b0095d43f9be5ea2374a41ada6c",
        "e90f5ed1271bc6de6614b2998dea788fb6a0fb3ca9886ae471149c5e56dab95a",
        "d132ae2ddff5cb009247d24b4fdd902d8eac895e97bfcb7ff198595cf5b40675",
        "c61a30ba8a1b2ee04df5fb0238d49e62865bca8e43f4035bf308ef2b62a505c7",
        "f9fb297e6e22c1b655c88e490b8e9bc268730df5e67fd810f6fc53782786ffe6",
        "f3c549985f23b956f7b514f411db6aec9aca8b1b3fa44f863e3a65ec535226e1",
    ]

    private static let knownXunxunHashes: Set<String> = [
        "186ec54a0c48e7c2a3f26e69fee8af09ed3f9dbef662b62f749692ee2768635a",
        "843564f5e85643200da1afe33528c1be110c11bbf70ad2867b3624ebe4cf0a6b",
        "733f28fce94b0389a4ebab332a732251c702e9309dcb1a60d186f274077fad6a",
        "b3616ca0e3af1f991e3d0b98a0c9ec4feea71547ab4c40f0474094de3be0680c",
        "a2c967006517a7d786ebf52f8f21e76492e07e7e78b5fc236a94b6c2e5ac7d0f",
    ]

    static func resolveBundledPuppetSpecies(for pet: PetStatus?) -> PuppetSpecies? {
        guard let pet else { return nil }
        let id = pet.id.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let name = pet.displayName.trimmingCharacters(in: .whitespacesAndNewlines)
        let hash = (pet.assetHash ?? "").trimmingCharacters(in: .whitespacesAndNewlines).lowercased()

        if knownXunxunHashes.contains(hash) {
            return .xunxun
        }
        if id == "xunxun" || id == "pet_6abd1099b800819187988a1952bc96b7" || name == "循循" {
            return hash.isEmpty || knownXunxunHashes.contains(hash) ? .xunxun : nil
        }

        if knownOwlHashes.contains(hash) {
            return .ledgerOwl
        }
        if id == "ledger-owl" || id == "pet_6b120c797ae88191bc3ab4286d8ef719" {
            let url = pet.assetUrl ?? ""
            if hash.isEmpty || knownOwlHashes.contains(hash) || url.contains("ledger-owl") {
                return .ledgerOwl
            }
        }
        return nil
    }

    static func samplePuppetPatrol(
        elapsedMs: Double,
        state: String = "idle",
        tps: Double = 0,
        allowPatrol: Bool = true
    ) -> PuppetPatrolSample {
        let isTurbo = state == "turbo" || tps >= 5_000
        let isPatrolling = allowPatrol && (state == "running" || state == "work" || isTurbo)
        guard isPatrolling else {
            return PuppetPatrolSample(xNorm: 0, velNorm: 0, facing: 1, moving: false)
        }
        let cycleMs = isTurbo ? 7_600.0 : 10_800.0
        let p = max(0, elapsedMs).truncatingRemainder(dividingBy: cycleMs) / cycleMs
        if p < 0.18 { return PuppetPatrolSample(xNorm: 0, velNorm: 0, facing: 1, moving: false) }
        if p < 0.34 {
            let u = (p - 0.18) / 0.16
            return PuppetPatrolSample(xNorm: cosineEase(u), velNorm: sin(u * .pi), facing: 1, moving: true)
        }
        if p < 0.54 { return PuppetPatrolSample(xNorm: 1, velNorm: 0, facing: 1, moving: false) }
        if p < 0.76 {
            let u = (p - 0.54) / 0.22
            return PuppetPatrolSample(xNorm: 1 - 2 * cosineEase(u), velNorm: -sin(u * .pi), facing: -1, moving: true)
        }
        if p < 0.90 { return PuppetPatrolSample(xNorm: -1, velNorm: 0, facing: -1, moving: false) }
        let u = (p - 0.90) / 0.10
        return PuppetPatrolSample(xNorm: -1 + cosineEase(u), velNorm: sin(u * .pi), facing: 1, moving: true)
    }

    static func resolvePuppetExpression(
        elapsedMs: Double,
        state: String = "idle",
        seedOffsetMs: Double = 0,
        pokedAgoMs: Double = .infinity
    ) -> PuppetExpression {
        let poked = pokedAgoMs.isFinite && pokedAgoMs >= 0 && pokedAgoMs < 1_350
        if poked || state == "jumping" || state == "done" {
            return .headHappy
        }
        if state == "sleep" {
            return .headBlink
        }
        let t = max(0, elapsedMs + seedOffsetMs)
        if state == "failed" {
            let weary = t.truncatingRemainder(dividingBy: 3_200) / 3_200
            return weary < 0.62 ? .headBlink : .headNeutral
        }
        let blinkCycle = 4_100.0
        let blinkIdx = Int(floor(t / blinkCycle))
        let inBlink = t.truncatingRemainder(dividingBy: blinkCycle)
        if inBlink < 125 { return .headBlink }
        if blinkIdx % 3 == 2 && inBlink >= 250 && inBlink < 365 { return .headBlink }

        if state == "waiting" {
            let waitPhase = t.truncatingRemainder(dividingBy: 2_500) / 2_500
            return (waitPhase >= 0.16 && waitPhase <= 0.56) ? .headHappy : .headNeutral
        }
        if state == "standby" {
            let standbyPhase = t.truncatingRemainder(dividingBy: 5_200) / 5_200
            return (standbyPhase >= 0.24 && standbyPhase <= 0.46) ? .headFocus : .headNeutral
        }
        if state == "running" || state == "work" || state == "turbo" || state == "review" {
            return .headFocus
        }
        return .headNeutral
    }

    static func resolveTelemetryGlow(effectiveAct: String = "chill", tps: Double = 0) -> PuppetTelemetryGlow {
        let loadBoost = clamp01(tps / 10_000)
        switch effectiveAct {
        case "turbo":
            return PuppetTelemetryGlow(
                core: PuppetRGB(r: 255, g: 196, b: 66),
                lens: PuppetRGB(r: 90, g: 232, b: 255),
                desk: PuppetRGB(r: 255, g: 184, b: 56),
                intensity: 0.78 + loadBoost * 0.16,
                pulsePeriodMs: 780
            )
        case "waiting":
            return PuppetTelemetryGlow(
                core: PuppetRGB(r: 255, g: 182, b: 46),
                lens: PuppetRGB(r: 255, g: 196, b: 72),
                desk: PuppetRGB(r: 255, g: 176, b: 42),
                intensity: 0.74,
                pulsePeriodMs: 1_050
            )
        case "work", "running", "done", "jumping":
            return PuppetTelemetryGlow(
                core: PuppetRGB(r: 56, g: 236, b: 200),
                lens: PuppetRGB(r: 64, g: 224, b: 255),
                desk: PuppetRGB(r: 48, g: 224, b: 182),
                intensity: 0.62 + loadBoost * 0.22,
                pulsePeriodMs: 1_350
            )
        case "review":
            return PuppetTelemetryGlow(
                core: PuppetRGB(r: 120, g: 214, b: 255),
                lens: PuppetRGB(r: 168, g: 176, b: 255),
                desk: PuppetRGB(r: 110, g: 196, b: 255),
                intensity: 0.62,
                pulsePeriodMs: 1_800
            )
        case "failed":
            return PuppetTelemetryGlow(
                core: PuppetRGB(r: 255, g: 92, b: 108),
                lens: PuppetRGB(r: 255, g: 110, b: 122),
                desk: PuppetRGB(r: 235, g: 76, b: 96),
                intensity: 0.36,
                pulsePeriodMs: 2_600
            )
        case "sleep":
            return PuppetTelemetryGlow(
                core: PuppetRGB(r: 72, g: 168, b: 236),
                lens: PuppetRGB(r: 64, g: 148, b: 220),
                desk: PuppetRGB(r: 58, g: 140, b: 212),
                intensity: 0.22,
                pulsePeriodMs: 4_200
            )
        default:
            return PuppetTelemetryGlow(
                core: PuppetRGB(r: 64, g: 218, b: 255),
                lens: PuppetRGB(r: 82, g: 224, b: 255),
                desk: PuppetRGB(r: 54, g: 196, b: 240),
                intensity: 0.48,
                pulsePeriodMs: 2_600
            )
        }
    }

    static func samplePose(
        species: PuppetSpecies,
        elapsedMs: Double,
        state: String = "idle",
        effectiveAct: String = "chill",
        tps: Double = 0,
        allowPatrol: Bool = false,
        maxPatrolPx: Double = 36,
        reduceMotion: Bool = false,
        seedKey: String? = nil,
        pointerX: Double = 0,
        pointerY: Double = 0,
        pointerActive: Bool = false,
        pokedAgoMs: Double = .infinity
    ) -> PuppetPose {
        switch species {
        case .xunxun:
            return sampleXunxunPose(
                elapsedMs: elapsedMs,
                state: state,
                effectiveAct: effectiveAct,
                tps: tps,
                allowPatrol: allowPatrol,
                maxPatrolPx: maxPatrolPx,
                reduceMotion: reduceMotion,
                seedKey: seedKey ?? "xunxun",
                pointerX: pointerX,
                pointerY: pointerY,
                pointerActive: pointerActive,
                pokedAgoMs: pokedAgoMs
            )
        case .ledgerOwl:
            return sampleOwlPose(
                elapsedMs: elapsedMs,
                state: state,
                effectiveAct: effectiveAct,
                tps: tps,
                allowPatrol: allowPatrol,
                maxPatrolPx: maxPatrolPx,
                reduceMotion: reduceMotion,
                seedKey: seedKey ?? "ledger-owl",
                pointerX: pointerX,
                pointerY: pointerY,
                pointerActive: pointerActive,
                pokedAgoMs: pokedAgoMs
            )
        }
    }

    static func sampleOwlPose(
        elapsedMs: Double,
        state: String = "idle",
        effectiveAct: String = "chill",
        tps: Double = 0,
        allowPatrol: Bool = false,
        maxPatrolPx: Double = 36,
        reduceMotion: Bool = false,
        seedKey: String = "ledger-owl",
        pointerX: Double = 0,
        pointerY: Double = 0,
        pointerActive: Bool = false,
        pokedAgoMs: Double = .infinity
    ) -> PuppetPose {
        let seedOffsetMs = hashSeed(seedKey)
        let t = max(0, elapsedMs)
        let expression = resolvePuppetExpression(elapsedMs: t, state: state, seedOffsetMs: seedOffsetMs, pokedAgoMs: pokedAgoMs)
        let glowTheme = resolveTelemetryGlow(effectiveAct: effectiveAct, tps: tps)

        if reduceMotion {
            let pulse = 0.88 + 0.12 * sin((t.truncatingRemainder(dividingBy: glowTheme.pulsePeriodMs) / glowTheme.pulsePeriodMs) * .pi * 2)
            let isWorkState = state == "running" || state == "work" || state == "turbo"
            let isRev = state == "review"
            let isWait = state == "waiting"
            let isJump = state == "jumping" || state == "done"
            let isSlp = state == "sleep"
            let isFail = state == "failed"
            let staticExpr: PuppetExpression = (isSlp || isFail) ? .headBlink : (isWait || isJump) ? .headHappy : (isWorkState || isRev) ? .headFocus : .headNeutral
            let ldx = isRev ? -11.0 : isWorkState ? -4.0 : 0.0
            let ldy = isRev ? -15.0 : isWorkState ? -6.0 : isSlp ? 5.0 : isFail ? 8.0 : 0.0
            return PuppetPose(
                expression: staticExpr,
                rootX: 0, rootY: 0, flipX: false,
                torsoX: 0, torsoY: isSlp ? 8 : isFail ? 6 : 0,
                torsoRot: isFail ? -0.04 : isRev ? 0.025 : 0,
                torsoScaleX: isSlp ? 1.03 : 1, torsoScaleY: isSlp ? 0.96 : 1,
                headX: isRev ? 3 : 0, headY: isSlp ? 6 : isFail ? 5 : 0,
                headRot: isWait ? -0.11 : isRev ? 0.09 : isSlp ? 0.07 : isFail ? -0.07 : 0,
                earRRot: 0, earLRot: 0, armRRot: 0, armRY: 0, armLRot: 0, armLY: 0, tailRot: 0, ribbonRot: 0,
                wingRRot: (isWait || isJump) ? 0.96 : isWorkState ? 0.18 : isSlp ? -0.06 : isFail ? -0.10 : 0,
                wingRY: (isWait || isJump) ? -3 : 0,
                wingLX: ldx * 0.68, wingLY: ldy * 0.72,
                wingLRot: isRev ? -0.10 : isFail ? 0.12 : 0,
                ledgerX: ldx, ledgerY: ldy,
                ledgerRot: isRev ? -0.18 : isWorkState ? -0.07 : isFail ? 0.16 : 0,
                ledgerScale: isRev ? 1.07 : 1,
                footRX: 0, footRY: 0, footRRot: 0, footLX: 0, footLY: 0, footLRot: 0,
                gazeX: isRev ? 0.45 : 0, gazeY: isRev ? 0.25 : 0,
                shadowScale: 1, shadowAlpha: 0.72,
                glowTheme: glowTheme, glowPulse: pulse,
                sleepPhase: isSlp ? t.truncatingRemainder(dividingBy: 3_600) / 3_600 : -1
            )
        }

        let tau = Double.pi * 2
        let ts = t + seedOffsetMs
        let isTurbo = state == "turbo" || tps >= 5_000
        let isWorking = state == "running" || state == "work" || isTurbo
        let isWaiting = state == "waiting"
        let isReview = state == "review"
        let isStandby = state == "standby"
        let isFailed = state == "failed"
        let isSleep = state == "sleep"
        let isJumping = state == "jumping" || state == "done"

        let poked = pokedAgoMs.isFinite && pokedAgoMs >= 0 && pokedAgoMs < 1_350
        let pokeU = poked ? clamp01(pokedAgoMs / 1_350) : 1

        let patrol = samplePuppetPatrol(elapsedMs: ts * 0.85, state: state, tps: tps, allowPatrol: allowPatrol)
        let safePatrolPx = max(0, min(72, maxPatrolPx))
        let rootX = allowPatrol ? patrol.xNorm * safePatrolPx : 0
        let moveStrength = abs(patrol.velNorm)

        let breathPeriod: Double = isSleep ? 4_400 : isFailed ? 3_800 : isWorking ? (isTurbo ? 1_420 : 1_880) : isWaiting ? 1_620 : 3_200
        let breath = sin((ts / breathPeriod) * tau)
        let breathLag = sin(((ts - 120) / breathPeriod) * tau)
        let wingLag = sin(((ts - 180) / breathPeriod) * tau)
        let breathAmp = isSleep ? 0.022 : isWorking ? 0.018 : 0.013

        var rootY = 0.0
        var torsoX = 0.0
        var torsoY = -breath * (isSleep ? 2.4 : 1.8)
        var torsoRot = sin((ts / (breathPeriod * 1.6)) * tau) * 0.015
        var torsoScaleX = 1 - breath * breathAmp * 0.65
        var torsoScaleY = 1 + breath * breathAmp

        var headX = 0.0
        var headY = -breathLag * 1.3
        var headRot = sin((ts / 6_200) * tau) * 0.042
        var wingRRot = wingLag * 0.03
        var wingRY = -wingLag * 1.1
        var ledgerX = 0.0
        var ledgerY = -breathLag * 1.4
        var ledgerRot = breathLag * 0.018
        var ledgerScale = 1.0
        var wingLRot = -wingLag * 0.022
        var gazeX = 0.0
        var gazeY = 0.0
        var footRX = 0.0
        var footRY = 0.0
        var footRRot = 0.0
        var footLX = 0.0
        var footLY = 0.0
        var footLRot = 0.0

        if isSleep {
            torsoY = 9.2 + (1 - breath) * 1.7
            torsoRot = 0.025 + breath * 0.008
            torsoScaleX = 1.038 + breath * 0.015
            torsoScaleY = 0.944 - breath * 0.014
            headX = 2.0
            headY = 6.8 + (1 - breathLag) * 1.4
            headRot = 0.082 + sin((ts / 5_600) * tau) * 0.02
            wingRRot = -0.06 + wingLag * 0.014
            wingLRot = 0.07 - wingLag * 0.012
            ledgerX = -2
            ledgerY = 5.5
            ledgerRot = 0.08
        } else if isFailed {
            let shakeWindow = ts.truncatingRemainder(dividingBy: 4_200) / 4_200
            let shake = shakeWindow < 0.34 ? sin((shakeWindow / 0.34) * tau) * sin((shakeWindow / 0.34) * .pi) : 0
            torsoX = -2.5
            torsoY = 6.5 + (1 - breath) * 1.4
            torsoRot = -0.048
            torsoScaleX = 1.022
            torsoScaleY = 0.962
            headX = -3.5 + shake * 2.2
            headY = 5.8
            headRot = -0.095 + shake * 0.09
            wingRRot = -0.11
            wingRY = 3
            wingLRot = 0.14
            ledgerX = 4
            ledgerY = 9.5
            ledgerRot = 0.20
            gazeY = 0.4
        } else if isWaiting {
            let waitCycle = ts.truncatingRemainder(dividingBy: 2_500) / 2_500
            let crouchEnv = bellWindow(waitCycle, 0.02, 0.11)
            let hopEnv = bellWindow(waitCycle, 0.10, 0.34)
            let waveEnv = bellWindow(waitCycle, 0.09, 0.73)
            let waveOsc = sin(((waitCycle - 0.09) / 0.64) * tau * 2.5)

            wingRRot = 1.06 * waveEnv + 0.19 * waveEnv * waveOsc - 0.05 * crouchEnv
            wingRY = -3.5 * waveEnv + 2 * crouchEnv

            rootY = 3.2 * crouchEnv - 15.5 * hopEnv
            torsoX = -2.0 * waveEnv
            torsoRot = 0.032 * waveEnv
            torsoScaleX = 1 + 0.036 * crouchEnv - 0.034 * hopEnv
            torsoScaleY = 1 - 0.038 * crouchEnv + 0.040 * hopEnv

            headRot = -0.145 * (0.35 + 0.65 * waveEnv)
            headX = -2.5 * waveEnv
            headY = -2.2 * waveEnv + 1.5 * crouchEnv
            ledgerX = -3 * waveEnv
            ledgerY = -4 * waveEnv
            ledgerRot = -0.05 * waveEnv
            wingLRot = -0.04 * waveEnv
            gazeX = -0.25 * waveEnv
            gazeY = -0.15 * waveEnv
            if hopEnv > 0.2 {
                footRY = 4.5 * hopEnv
                footLY = 4.5 * hopEnv
                footRRot = 0.09 * hopEnv
                footLRot = -0.09 * hopEnv
            }
        } else if isReview {
            let reviewCycle = ts.truncatingRemainder(dividingBy: 3_800) / 3_800
            let nod = sin(reviewCycle * tau * 2.0) * sin(reviewCycle * .pi)
            let lineScan = sin(reviewCycle * tau)
            torsoX = 2.0
            torsoRot = 0.038
            headRot = 0.115 + 0.045 * nod
            headX = 4.5 + 2.2 * lineScan
            headY = 2.2 + 3.2 * nod
            ledgerX = -13
            ledgerY = -18 + 2.4 * lineScan
            ledgerRot = -0.22 + 0.025 * nod
            ledgerScale = 1.08
            wingLRot = -0.16 + 0.03 * lineScan
            wingRRot = 0.28 + 0.07 * nod
            wingRY = -2.5
            gazeX = 0.55 + 0.25 * lineScan
            gazeY = 0.30
        } else if isStandby {
            let glanceCycle = ts.truncatingRemainder(dividingBy: 5_200) / 5_200
            let glance = bellWindow(glanceCycle, 0.20, 0.52)
            torsoY -= 1.0
            torsoRot = 0.022 * glance
            headRot = 0.115 * glance + sin((ts / 6_200) * tau) * 0.024
            headX = 4.2 * glance
            headY = 1.4 * glance - breathLag * 1.2
            ledgerX = -6.5 * glance
            ledgerY = -7.5 * glance - 2.0 - breathLag * 1.2
            ledgerRot = -0.11 * glance
            ledgerScale = 1 + 0.03 * glance
            wingRRot = 0.14 * glance + wingLag * 0.028
            wingLRot = -0.07 * glance
            gazeX = 0.48 * glance
            gazeY = 0.18 * glance
        } else if isWorking {
            let stridePeriod = isTurbo ? 440.0 : 600.0
            let stridePhase = (ts / stridePeriod) * tau
            let s = sin(stridePhase)
            let c = cos(stridePhase)
            let stepBounce = 0.5 - 0.5 * cos(stridePhase * 2)

            let stepAmt = allowPatrol ? moveStrength : (isTurbo ? 0.58 : 0.34)
            let dir = allowPatrol ? patrol.facing : 1
            let strideSpanX = isTurbo ? 7.0 : 5.2
            let strideLiftY = isTurbo ? 13.5 : 10.5

            footRX = c * strideSpanX * dir * stepAmt
            footRY = -max(0, s) * strideLiftY * stepAmt
            footRRot = (max(0, s) * 0.18 - c * 0.06 * dir) * stepAmt

            footLX = -c * strideSpanX * dir * stepAmt
            footLY = -max(0, -s) * strideLiftY * stepAmt
            footLRot = (-max(0, -s) * 0.18 + c * 0.06 * dir) * stepAmt

            let forwardLean = isTurbo ? 0.078 * patrol.velNorm : 0.048 * patrol.velNorm
            rootY = -stepBounce * (isTurbo ? 9.5 : 6.2) * stepAmt
            torsoX = patrol.velNorm * (isTurbo ? 4.5 : 2.5)
            torsoRot = forwardLean + s * 0.038 * stepAmt + (1 - stepAmt) * (isTurbo ? 0.035 : 0.018)
            torsoScaleX = 1 + (0.5 - stepBounce) * 0.028 * stepAmt
            torsoScaleY = 1 - (0.5 - stepBounce) * 0.030 * stepAmt

            let stationPulse = sin((ts / (isTurbo ? 320 : 520)) * tau)
            headRot = -torsoRot * 0.42 + (isTurbo ? 0.05 * dir * stepAmt : 0) + (1 - stepAmt) * (0.075 + 0.022 * stationPulse)
            headX = patrol.velNorm * (isTurbo ? 4.2 : 2.2) + (1 - stepAmt) * 2.5
            headY = (isTurbo ? -2.2 : -0.5) + (0.5 - stepBounce) * 1.8 * stepAmt

            wingRRot = (0.34 + 0.28 * s) * stepAmt + (1 - stepAmt) * (0.22 + 0.08 * stationPulse)
            wingRY = -2.0 * stepAmt
            ledgerX = -6 * (1 - stepAmt)
            ledgerY = -10 * (1 - stepAmt) - stepBounce * 3.2 * stepAmt
            ledgerRot = -0.12 * (1 - stepAmt) + s * 0.045 * stepAmt
            ledgerScale = isTurbo ? 1.06 : 1.03
            wingLRot = (-0.10 - 0.08 * s) * stepAmt + (1 - stepAmt) * -0.09
            gazeX = allowPatrol && stepAmt > 0.25 ? 0.45 * dir : 0.38
            gazeY = 0.18
        } else {
            let tiltCycle = ts.truncatingRemainder(dividingBy: 7_200) / 7_200
            let curious = bellWindow(tiltCycle, 0.32, 0.68)
            let curiousLag = bellWindow((tiltCycle - 0.025 + 1).truncatingRemainder(dividingBy: 1), 0.32, 0.68)
            torsoX = -2.2 * curious
            torsoRot = -0.022 * curious + sin((ts / 5_200) * tau) * 0.012
            headRot = -0.135 * curious + sin((ts / 5_800) * tau) * 0.022
            headX = -3.0 * curious
            headY += 1.2 * curious
            wingRRot = 0.09 * curiousLag + wingLag * 0.026
            ledgerY -= 2.0 * curiousLag
            gazeX = -0.28 * curious
        }

        if isJumping || poked {
            let u = poked ? pokeU : (t.truncatingRemainder(dividingBy: 1_450) / 1_450)
            let jumpY: Double
            let sx: Double
            let sy: Double
            let spread: Double
            let headTuckY: Double
            if u < 0.16 {
                let c = sin((u / 0.16) * .pi)
                jumpY = 4.2 * c
                sx = 1 + 0.06 * c
                sy = 1 - 0.064 * c
                spread = 0.12 * c
                headTuckY = 1.5 * c
            } else if u < 0.72 {
                let lu = (u - 0.16) / 0.56
                let arc = sin(lu * .pi)
                jumpY = -34 * arc
                sx = 1 - 0.032 * arc
                sy = 1 + 0.040 * arc
                spread = arc * (1.04 + 0.14 * sin(lu * tau * 2.0))
                headTuckY = 2.4 * arc
            } else {
                let su = (u - 0.72) / 0.28
                let settle = sin(su * .pi) * exp(-su * 2.0)
                jumpY = 3.8 * settle
                sx = 1 + 0.048 * settle
                sy = 1 - 0.052 * settle
                spread = 0.36 * (1 - cosineEase(su))
                headTuckY = 1.2 * settle
            }
            rootY += jumpY
            torsoScaleX *= sx
            torsoScaleY *= sy
            headY += headTuckY
            wingRRot = max(wingRRot, spread)
            wingLRot = min(wingLRot, -spread * 0.36)
            ledgerY -= max(0, -jumpY * 0.18)
            ledgerRot -= spread * 0.15
            if jumpY < -5 {
                footRY = 6
                footLY = 6
                footRRot = 0.14
                footLRot = -0.14
            }
            headRot = sin(u * tau) * 0.065
        }

        if pointerActive && !isSleep && !isFailed {
            let px = clamp(pointerX, -1, 1)
            let py = clamp(pointerY, -1, 1)
            torsoRot += px * 0.018
            headRot += px * 0.082
            headX += px * 5.2
            headY += py * 2.8
            gazeX = clamp(gazeX + px * 0.75, -1, 1)
            gazeY = clamp(gazeY + py * 0.75, -1, 1)
        }

        let wingLX = ledgerX * 0.68
        let wingLY = -wingLag * 0.9 + ledgerY * 0.72
        let airHeight = max(0, -rootY)
        let shadowScale = clamp(1 - airHeight * 0.0085, 0.62, 1.05)
        let shadowAlpha = clamp(0.74 - airHeight * 0.011, 0.34, 0.78)
        let glowPulse = 0.86 + 0.14 * sin((t.truncatingRemainder(dividingBy: glowTheme.pulsePeriodMs) / glowTheme.pulsePeriodMs) * tau)

        return PuppetPose(
            expression: expression,
            rootX: rootX, rootY: rootY, flipX: false,
            torsoX: torsoX, torsoY: torsoY, torsoRot: torsoRot, torsoScaleX: torsoScaleX, torsoScaleY: torsoScaleY,
            headX: headX, headY: headY, headRot: headRot,
            earRRot: 0, earLRot: 0, armRRot: 0, armRY: 0, armLRot: 0, armLY: 0, tailRot: 0, ribbonRot: 0,
            wingRRot: wingRRot, wingRY: wingRY, wingLX: wingLX, wingLY: wingLY, wingLRot: wingLRot,
            ledgerX: ledgerX, ledgerY: ledgerY, ledgerRot: ledgerRot, ledgerScale: ledgerScale,
            footRX: footRX, footRY: footRY, footRRot: footRRot,
            footLX: footLX, footLY: footLY, footLRot: footLRot,
            gazeX: gazeX, gazeY: gazeY,
            shadowScale: shadowScale, shadowAlpha: shadowAlpha,
            glowTheme: glowTheme, glowPulse: glowPulse,
            sleepPhase: isSleep ? t.truncatingRemainder(dividingBy: 3_600) / 3_600 : -1
        )
    }

    static func sampleXunxunPose(
        elapsedMs: Double,
        state: String = "idle",
        effectiveAct: String = "chill",
        tps: Double = 0,
        allowPatrol: Bool = false,
        maxPatrolPx: Double = 36,
        reduceMotion: Bool = false,
        seedKey: String = "xunxun",
        pointerX: Double = 0,
        pointerY: Double = 0,
        pointerActive: Bool = false,
        pokedAgoMs: Double = .infinity
    ) -> PuppetPose {
        let seedOffsetMs = hashSeed(seedKey)
        let t = max(0, elapsedMs)
        let expression = resolvePuppetExpression(elapsedMs: t, state: state, seedOffsetMs: seedOffsetMs, pokedAgoMs: pokedAgoMs)
        let rawGlow = resolveTelemetryGlow(effectiveAct: effectiveAct, tps: tps)
        let glowTheme: PuppetTelemetryGlow = switch effectiveAct {
        case "chill", "idle", "standby":
            PuppetTelemetryGlow(
                core: PuppetRGB(r: 162, g: 214, b: 192),
                lens: PuppetRGB(r: 246, g: 166, b: 146),
                desk: PuppetRGB(r: 144, g: 186, b: 168),
                intensity: 0.36,
                pulsePeriodMs: rawGlow.pulsePeriodMs
            )
        case "waiting", "turbo":
            PuppetTelemetryGlow(
                core: PuppetRGB(r: 252, g: 164, b: 118),
                lens: PuppetRGB(r: 255, g: 186, b: 148),
                desk: PuppetRGB(r: 238, g: 128, b: 96),
                intensity: 0.58,
                pulsePeriodMs: rawGlow.pulsePeriodMs
            )
        default:
            PuppetTelemetryGlow(
                core: PuppetRGB(r: 148, g: 224, b: 198),
                lens: PuppetRGB(r: 244, g: 168, b: 152),
                desk: rawGlow.desk,
                intensity: rawGlow.intensity * 0.78,
                pulsePeriodMs: rawGlow.pulsePeriodMs
            )
        }

        if reduceMotion {
            let pulse = 0.88 + 0.12 * sin((t.truncatingRemainder(dividingBy: glowTheme.pulsePeriodMs) / glowTheme.pulsePeriodMs) * .pi * 2)
            let isWorkState = state == "running" || state == "work" || state == "turbo"
            let isRev = state == "review"
            let isWait = state == "waiting"
            let isJump = state == "jumping" || state == "done"
            let isSlp = state == "sleep"
            let isFail = state == "failed"
            let staticExpr: PuppetExpression = (isSlp || isFail) ? .headBlink : (isWait || isJump) ? .headHappy : (isWorkState || isRev) ? .headFocus : .headNeutral
            return PuppetPose(
                expression: staticExpr,
                rootX: 0, rootY: 0, flipX: false,
                torsoX: 0, torsoY: isSlp ? 8 : isFail ? 6 : 0,
                torsoRot: isFail ? -0.035 : isRev ? 0.03 : 0,
                torsoScaleX: isSlp ? 1.03 : 1, torsoScaleY: isSlp ? 0.96 : 1,
                headX: 0, headY: isSlp ? 5 : isFail ? 4 : 0,
                headRot: isWait ? -0.09 : isRev ? 0.095 : isSlp ? 0.06 : isFail ? -0.07 : 0,
                earRRot: isSlp ? -0.20 : isFail ? -0.24 : isWait ? 0.06 : 0,
                earLRot: isSlp ? 0.20 : isFail ? 0.24 : isWorkState ? -0.08 : 0,
                armRRot: (isWait || isJump) ? 1.62 : (isWorkState || isRev) ? 0.20 : 0, armRY: 0,
                armLRot: isJump ? -1.62 : (isWorkState || isRev) ? -0.20 : 0, armLY: 0,
                tailRot: 0, ribbonRot: isFail ? 0.10 : 0,
                wingRRot: 0, wingRY: 0, wingLX: 0, wingLY: 0, wingLRot: 0,
                ledgerX: 0, ledgerY: 0, ledgerRot: 0, ledgerScale: 1,
                footRX: 0, footRY: 0, footRRot: 0, footLX: 0, footLY: 0, footLRot: 0,
                gazeX: 0, gazeY: 0,
                shadowScale: 1, shadowAlpha: 0.72,
                glowTheme: glowTheme, glowPulse: pulse,
                sleepPhase: isSlp ? t.truncatingRemainder(dividingBy: 3_600) / 3_600 : -1
            )
        }

        let tau = Double.pi * 2
        let ts = t + seedOffsetMs
        let isTurbo = state == "turbo" || tps >= 5_000
        let isWorking = state == "running" || state == "work" || isTurbo
        let isWaiting = state == "waiting"
        let isReview = state == "review"
        let isStandby = state == "standby"
        let isFailed = state == "failed"
        let isSleep = state == "sleep"
        let isJumping = state == "jumping" || state == "done"

        let poked = pokedAgoMs.isFinite && pokedAgoMs >= 0 && pokedAgoMs < 1_350
        let pokeU = poked ? clamp01(pokedAgoMs / 1_350) : 1

        let patrol = samplePuppetPatrol(elapsedMs: ts * 0.9, state: state, tps: tps, allowPatrol: allowPatrol)
        let safePatrolPx = max(0, min(72, maxPatrolPx))
        let rootX = allowPatrol ? patrol.xNorm * safePatrolPx : 0
        let moveStrength = abs(patrol.velNorm)

        let breathPeriod: Double = isSleep ? 4_200 : isFailed ? 3_600 : isWorking ? (isTurbo ? 1_380 : 1_800) : isWaiting ? 1_550 : 3_000
        let breath = sin((ts / breathPeriod) * tau)
        let breathLag = sin(((ts - 125) / breathPeriod) * tau)
        let earLag = sin(((ts - 195) / breathPeriod) * tau)
        let breathAmp = isSleep ? 0.022 : isWorking ? 0.018 : 0.014

        var rootY = 0.0
        var torsoX = 0.0
        var torsoY = -breath * (isSleep ? 2.2 : 1.7)
        var torsoRot = sin((ts / (breathPeriod * 1.7)) * tau) * 0.016
        var torsoScaleX = 1 - breath * breathAmp * 0.68
        var torsoScaleY = 1 + breath * breathAmp

        var headX = 0.0
        var headY = -breathLag * 1.3
        var headRot = sin((ts / 5_800) * tau) * 0.036
        var earRRot = -0.028 * earLag
        var earLRot = 0.032 * earLag
        var armRRot = breathLag * 0.038
        var armRY = -breathLag * 0.7
        var armLRot = -breathLag * 0.038
        let armLY = -breathLag * 0.7
        var tailRot = sin((ts / 2_300) * tau) * 0.10
        var ribbonRot = sin(((ts - 170) / 2_100) * tau) * 0.11 + sin((ts / 1_180) * tau) * 0.035
        var gazeX = 0.0
        var gazeY = 0.0
        var footRX = 0.0
        var footRY = 0.0
        var footRRot = 0.0
        var footLX = 0.0
        var footLY = 0.0
        var footLRot = 0.0

        if isSleep {
            torsoY = 8.5 + (1 - breath) * 1.5
            torsoRot = 0.022 + breath * 0.008
            torsoScaleX = 1.038 + breath * 0.015
            torsoScaleY = 0.945 - breath * 0.014
            headX = 1.8
            headY = 5.5 + (1 - breathLag) * 1.3
            headRot = 0.068 + sin((ts / 5_400) * tau) * 0.018
            earRRot = -0.22 - earLag * 0.028
            earLRot = 0.20 + earLag * 0.028
            armRRot = -0.06
            armLRot = 0.06
            tailRot = sin((ts / 4_400) * tau) * 0.03
            ribbonRot = 0.09 + breathLag * 0.03
        } else if isFailed {
            let shakeWindow = ts.truncatingRemainder(dividingBy: 4_200) / 4_200
            let shake = shakeWindow < 0.34 ? sin((shakeWindow / 0.34) * tau) * sin((shakeWindow / 0.34) * .pi) : 0
            torsoX = -2.2
            torsoY = 6.2 + (1 - breath) * 1.2
            torsoRot = -0.042
            torsoScaleX = 1.022
            torsoScaleY = 0.964
            headX = -2.5 + shake * 2.0
            headY = 4.6
            headRot = -0.08 + shake * 0.085
            earRRot = -0.28 - shake * 0.06
            earLRot = 0.25 - shake * 0.06
            armRRot = -0.08
            armLRot = 0.08
            tailRot = -0.08
            ribbonRot = 0.14 - shake * 0.06
            gazeY = 0.35
        } else if isWaiting {
            let waitCycle = ts.truncatingRemainder(dividingBy: 2_500) / 2_500
            let crouchEnv = bellWindow(waitCycle, 0.02, 0.11)
            let hopEnv = bellWindow(waitCycle, 0.10, 0.35)
            let waveEnv = bellWindow(waitCycle, 0.09, 0.73)
            let waveOsc = sin(((waitCycle - 0.09) / 0.64) * tau * 2.5)

            armRRot = 1.66 * waveEnv + 0.18 * waveEnv * waveOsc - 0.06 * crouchEnv
            armLRot = -0.28 * waveEnv - 0.09 * waveEnv * waveOsc + 0.06 * crouchEnv
            armRY = -1.5 * waveEnv + 1.5 * crouchEnv

            rootY = 3.5 * crouchEnv - 17.5 * hopEnv
            torsoX = -1.8 * waveEnv
            torsoRot = 0.032 * waveEnv - 0.015 * crouchEnv
            torsoScaleX = 1 + 0.042 * crouchEnv - 0.038 * hopEnv
            torsoScaleY = 1 - 0.045 * crouchEnv + 0.044 * hopEnv

            headRot = -0.105 * (0.35 + 0.65 * waveEnv)
            headX = -2.2 * waveEnv
            headY = -1.8 * waveEnv + 1.5 * crouchEnv
            earRRot = 0.08 * crouchEnv - 0.16 * hopEnv + 0.07 * waveEnv * waveOsc
            earLRot = -0.10 * crouchEnv + 0.14 * hopEnv - 0.08 * waveEnv
            tailRot = 0.26 * waveEnv * sin((ts / 230) * tau) + 0.14 * hopEnv
            ribbonRot = -0.24 * hopEnv - 0.12 * waveEnv + 0.07 * waveOsc
            if hopEnv > 0.2 {
                footRY = 5.0 * hopEnv
                footLY = 5.0 * hopEnv
                footRRot = 0.12 * hopEnv
                footLRot = -0.12 * hopEnv
            }
        } else if isReview {
            let reviewCycle = ts.truncatingRemainder(dividingBy: 3_600) / 3_600
            let nod = sin(reviewCycle * tau * 2.0) * sin(reviewCycle * .pi)
            let scan = sin(reviewCycle * tau)
            torsoX = 2.0
            torsoRot = 0.036 + 0.012 * nod
            headRot = 0.115 + 0.058 * nod
            headX = 3.2 + 1.8 * scan
            headY = 2.0 + 3.4 * nod
            earRRot = -0.08 - 0.07 * nod
            earLRot = -0.12 + 0.06 * nod
            armRRot = 0.28 + 0.09 * nod
            armLRot = -0.24 - 0.07 * nod
            tailRot = 0.12 + 0.06 * scan
            ribbonRot = -0.08 + 0.06 * nod
            gazeX = 0.42
            gazeY = 0.25
        } else if isStandby {
            let perkCycle = ts.truncatingRemainder(dividingBy: 5_200) / 5_200
            let earLead = bellWindow((perkCycle + 0.022).truncatingRemainder(dividingBy: 1), 0.18, 0.50)
            let headFollow = bellWindow(perkCycle, 0.20, 0.52)
            let ribbonFollow = bellWindow((perkCycle - 0.025 + 1).truncatingRemainder(dividingBy: 1), 0.20, 0.54)
            torsoY -= 1.0
            torsoRot = -0.02 * headFollow
            headRot = -0.095 * headFollow + sin((ts / 6_000) * tau) * 0.022
            headX = -2.4 * headFollow
            earRRot = 0.08 * earLead - 0.025 * earLag
            earLRot = -0.16 * earLead + 0.025 * earLag
            armRRot = 0.14 + 0.08 * headFollow + breathLag * 0.03
            armLRot = -0.14 - 0.06 * headFollow - breathLag * 0.03
            tailRot += 0.15 * ribbonFollow * sin((ts / 260) * tau)
            ribbonRot -= 0.10 * ribbonFollow
            gazeX = -0.3 * headFollow
        } else if isWorking {
            let hopPeriod = isTurbo ? 420.0 : 560.0
            let hopPhase = (ts / hopPeriod) * tau
            let hopArc = 0.5 - 0.5 * cos(hopPhase)
            let hopVel = sin(hopPhase)
            let hopAmt = allowPatrol ? moveStrength : (isTurbo ? 0.52 : 0.28)
            let dir = allowPatrol ? patrol.facing : 1

            rootY = -hopArc * (isTurbo ? 18.5 : 13.0) * hopAmt
            footRX = hopVel * (isTurbo ? 5.5 : 4.0) * dir * hopAmt
            footLX = hopVel * (isTurbo ? 4.5 : 3.2) * dir * hopAmt
            footRY = hopArc * 5.8 * hopAmt
            footLY = hopArc * 5.8 * hopAmt
            footRRot = (hopArc * 0.15 - hopVel * 0.05 * dir) * hopAmt
            footLRot = (-hopArc * 0.15 - hopVel * 0.05 * dir) * hopAmt

            torsoX = patrol.velNorm * (isTurbo ? 4.2 : 2.4)
            torsoRot = (patrol.velNorm * (isTurbo ? 0.082 : 0.062)) + hopVel * 0.028 * hopAmt + (1 - hopAmt) * 0.022
            torsoScaleX = 1 + (0.45 - hopArc) * 0.05 * hopAmt
            torsoScaleY = 1 - (0.45 - hopArc) * 0.054 * hopAmt

            headRot = -torsoRot * 0.4 + (1 - hopAmt) * 0.055
            headX = patrol.velNorm * 2.8 + (1 - hopAmt) * 1.8
            headY = (0.45 - hopArc) * 2.4 * hopAmt

            let earLagHop = 0.5 - 0.5 * cos(hopPhase - 0.45)
            earRRot = (-0.19 * earLagHop - 0.08 * patrol.velNorm) * hopAmt + (1 - hopAmt) * (0.045 * sin((ts / 1_250) * tau))
            earLRot = (0.17 * earLagHop - 0.08 * patrol.velNorm) * hopAmt + (1 - hopAmt) * (-0.08 + 0.045 * sin((ts / 1_250) * tau))

            let typePhase = (ts / (isTurbo ? 250 : 370)) * tau
            armRRot = (0.38 * hopArc) * hopAmt + (1 - hopAmt) * (0.22 + 0.11 * sin(typePhase))
            armLRot = (-0.38 * hopArc) * hopAmt + (1 - hopAmt) * (-0.22 + 0.11 * cos(typePhase))
            tailRot = (0.26 * hopArc + 0.12 * hopVel) * hopAmt + (1 - hopAmt) * (0.10 * sin((ts / 880) * tau))
            ribbonRot = (-0.28 * earLagHop - 0.22 * patrol.velNorm) * hopAmt + (1 - hopAmt) * (-0.06 + 0.09 * sin((ts / 1_400) * tau))
            gazeX = allowPatrol && hopAmt > 0.25 ? 0.42 * dir : 0.32
        } else {
            let earCycle = ts.truncatingRemainder(dividingBy: 6_800) / 6_800
            let earLead = bellWindow((earCycle + 0.024).truncatingRemainder(dividingBy: 1), 0.28, 0.58)
            let headFollow = bellWindow(earCycle, 0.30, 0.60)
            let tailFollow = bellWindow((earCycle - 0.025 + 1).truncatingRemainder(dividingBy: 1), 0.30, 0.62)

            torsoX = -1.8 * headFollow
            torsoRot = -0.02 * headFollow + sin((ts / 5_100) * tau) * 0.012
            headRot = -0.105 * headFollow + sin((ts / 5_600) * tau) * 0.022
            headX = -2.5 * headFollow
            earRRot = -0.025 * earLag - 0.16 * earLead
            earLRot = 0.028 * earLag - 0.09 * earLead
            armRRot = 0.07 * headFollow + breathLag * 0.028
            armLRot = -0.05 * headFollow - breathLag * 0.028
            tailRot += 0.22 * tailFollow * sin((ts / 260) * tau)
            ribbonRot -= 0.11 * tailFollow
        }

        if isJumping || poked {
            let u = poked ? pokeU : (t.truncatingRemainder(dividingBy: 1_400) / 1_400)
            let jumpY: Double
            let sx: Double
            let sy: Double
            let cheer: Double
            let earFlop: Double
            if u < 0.16 {
                let c = sin((u / 0.16) * .pi)
                jumpY = 4.6 * c
                sx = 1 + 0.065 * c
                sy = 1 - 0.068 * c
                cheer = 0.14 * c
                earFlop = 0.10 * c
            } else if u < 0.72 {
                let lu = (u - 0.16) / 0.56
                let arc = sin(lu * .pi)
                jumpY = -38 * arc
                sx = 1 - 0.038 * arc
                sy = 1 + 0.048 * arc
                cheer = arc * (1.72 + 0.14 * sin(lu * tau * 2.0))
                earFlop = -0.18 * arc
            } else {
                let su = (u - 0.72) / 0.28
                let settle = sin(su * .pi * 1.5) * exp(-su * 2.2)
                jumpY = 4.8 * settle
                sx = 1 + 0.056 * settle
                sy = 1 - 0.058 * settle
                cheer = 0.32 * (1 - cosineEase(su))
                earFlop = 0.16 * sin(su * .pi) * exp(-su * 1.6)
            }
            rootY += jumpY
            torsoScaleX *= sx
            torsoScaleY *= sy
            armRRot = max(armRRot, cheer)
            armLRot = min(armLRot, -cheer)
            earRRot += earFlop
            earLRot -= earFlop
            tailRot = 0.28 * sin(u * tau * 3.0)
            ribbonRot = -0.22 * max(0, -jumpY / 38) + 0.14 * earFlop
            if jumpY < -5 {
                footRY = 6.5
                footLY = 6.5
                footRRot = 0.16
                footLRot = -0.16
            }
            headRot = sin(u * tau) * 0.07
        }

        if pointerActive && !isSleep && !isFailed {
            let px = clamp(pointerX, -1, 1)
            let py = clamp(pointerY, -1, 1)
            torsoRot += px * 0.016
            headRot += px * 0.075
            headX += px * 4.4
            headY += py * 2.4
            earRRot -= px * 0.045
            earLRot -= px * 0.045
            gazeX = clamp(gazeX + px * 0.7, -1, 1)
            gazeY = clamp(gazeY + py * 0.7, -1, 1)
        }

        let airHeight = max(0, -rootY)
        let shadowScale = clamp(1 - airHeight * 0.0085, 0.58, 1.05)
        let shadowAlpha = clamp(0.74 - airHeight * 0.011, 0.32, 0.78)
        let glowPulse = 0.86 + 0.14 * sin((t.truncatingRemainder(dividingBy: glowTheme.pulsePeriodMs) / glowTheme.pulsePeriodMs) * tau)

        return PuppetPose(
            expression: expression,
            rootX: rootX, rootY: rootY, flipX: false,
            torsoX: torsoX, torsoY: torsoY, torsoRot: torsoRot, torsoScaleX: torsoScaleX, torsoScaleY: torsoScaleY,
            headX: headX, headY: headY, headRot: headRot,
            earRRot: earRRot, earLRot: earLRot,
            armRRot: armRRot, armRY: armRY, armLRot: armLRot, armLY: armLY,
            tailRot: tailRot, ribbonRot: ribbonRot,
            wingRRot: 0, wingRY: 0, wingLX: 0, wingLY: 0, wingLRot: 0,
            ledgerX: 0, ledgerY: 0, ledgerRot: 0, ledgerScale: 1,
            footRX: footRX, footRY: footRY, footRRot: footRRot,
            footLX: footLX, footLY: footLY, footLRot: footLRot,
            gazeX: gazeX, gazeY: gazeY,
            shadowScale: shadowScale, shadowAlpha: shadowAlpha,
            glowTheme: glowTheme, glowPulse: glowPulse,
            sleepPhase: isSleep ? t.truncatingRemainder(dividingBy: 3_600) / 3_600 : -1
        )
    }

    private static func clamp(_ v: Double, _ lo: Double, _ hi: Double) -> Double {
        v < lo ? lo : (v > hi ? hi : v)
    }

    private static func clamp01(_ v: Double) -> Double {
        clamp(v, 0, 1)
    }

    private static func cosineEase(_ u: Double) -> Double {
        0.5 - 0.5 * cos(clamp01(u) * .pi)
    }

    private static func bellWindow(_ p: Double, _ start: Double, _ end: Double) -> Double {
        guard p > start, p < end, end > start else { return 0 }
        return sin(((p - start) / (end - start)) * .pi)
    }

    private static func hashSeed(_ text: String) -> Double {
        var h: UInt32 = 2_166_136_261
        for byte in (text.isEmpty ? "owl" : text).utf8 {
            h ^= UInt32(byte)
            h = h &* 16_777_619
        }
        return Double(h % 10_000)
    }
}
