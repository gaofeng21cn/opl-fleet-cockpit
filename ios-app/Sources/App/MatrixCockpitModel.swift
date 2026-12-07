import Foundation

struct MatrixBSPRect: Equatable, Hashable, Sendable {
    let id: String
    let x: Double // 0...100 (%)
    let y: Double // 0...100 (%)
    let w: Double // 0...100 (%)
    let h: Double // 0...100 (%)
}

enum MatrixStreamKind: String, Codable, Hashable, Sendable {
    case cli
    case harness
    case host
    case sys
    case bus
    case standby
}

struct MatrixStream: Equatable, Hashable, Sendable, Identifiable {
    let id: String
    let kind: MatrixStreamKind
    let machineId: String
    let machineName: String
    let platform: String
    let status: String
    let harnessKey: String
    let tps: Double
    let activeSessions: Double
    let requests: Double
    let waiting: Bool
    let cpuPercent: Double?
    let memoryPercent: Double?
    let cachePercent: Double
    var oneMinute: TokenWindow? = nil
    var fiveMinuteTps: Double = 0
    var hostNetwork: MachineNetworkSample? = nil
    var fleetNetwork: NetworkStatus? = nil
    var daily: DailyTelemetry? = nil
    var tpsHistory: [MachineTPSHistoryPoint] = []
    var liveCount: Int = 0
    var totalCount: Int = 0
    // CLI fields
    var routeChannel: String = "local"
    var originCarrier: String = "cli"
    var taskCategory: String = "general"
    var commandSummary: String = "task"
    var cliLifecycle: String = "running"
    var startedAt: String = ""
    var durationMs: Double? = nil
    var exitCode: Int? = nil
    var peakRssMb: Double? = nil
    var woken: Bool = false
    var lingerRemainingMs: Double? = nil
    var lineCount: Int = 0
    var cliLines: [MatrixLogLine] = []
}

enum MatrixPaneLifecycle: String, Equatable, Hashable, Sendable {
    case spawning
    case running
    case lingering
    case collapsing
}

struct MatrixPaneSlot: Identifiable, Equatable, Sendable {
    let id: String
    var stream: MatrixStream
    var prevStream: MatrixStream? = nil
    var lifecycle: MatrixPaneLifecycle
    var spawnedAtMs: Double
    var lingerUntilMs: Double = 0
    var lingerRemainingMs: Double = 0
    var collapseUntilMs: Double = 0
    var pinned: Bool = false
    var lastTickAtMs: Double
}

struct MatrixBufferLine: Identifiable, Equatable, Hashable, Sendable {
    let id: String
    let tone: String
    let text: String
}

enum MatrixCockpitModel {
    static let defaultLingerMs: Double = 7_000
    static let defaultCollapseMs: Double = 280
    private static let sparkChars = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"]

    static func normalizeAngle(_ angle: Double) -> Double {
        guard angle.isFinite else { return 0 }
        let tau = Double.pi * 2
        let mod = angle.truncatingRemainder(dividingBy: tau)
        return mod < 0 ? mod + tau : mod
    }

    static func advanceRadarSweep(prevAngle: Double, dtSec: Double, periodSec: Double = 5.0) -> Double {
        let safeDt = dtSec.isFinite ? max(0, min(0.05, dtSec)) : 0
        let safePeriod = periodSec.isFinite && periodSec > 0.2 ? periodSec : 5.0
        let prev = normalizeAngle(prevAngle)
        guard safeDt > 0 else { return prev }
        return normalizeAngle(prev + (safeDt / safePeriod) * (.pi * 2))
    }

    static func didSweepCrossAngle(prevAngle: Double, nextAngle: Double, targetAngle: Double) -> Bool {
        let tau = Double.pi * 2
        let a0 = normalizeAngle(prevAngle)
        let a1 = normalizeAngle(nextAngle)
        let target = normalizeAngle(targetAngle)
        let step = (a1 - a0 + tau).truncatingRemainder(dividingBy: tau)
        if step <= 1e-7 || step >= tau - 1e-7 { return false }
        let rel = (target - a0 + tau).truncatingRemainder(dividingBy: tau)
        return rel > 0 && rel <= step + 1e-7
    }

    static func computeCockpitBspRects(ids: [String], aspect: Double = 16.0 / 9.0) -> [MatrixBSPRect] {
        guard !ids.isEmpty else { return [] }
        let safeAspect = aspect.isFinite && aspect > 0.1 ? aspect : 16.0 / 9.0
        var result: [MatrixBSPRect] = []

        func partition(_ slice: ArraySlice<String>, x: Double, y: Double, w: Double, h: Double) {
            guard !slice.isEmpty else { return }
            if slice.count == 1, let first = slice.first {
                result.append(MatrixBSPRect(id: first, x: x, y: y, w: w, h: h))
                return
            }
            let firstCount = (slice.count + 1) / 2
            let ratio = slice.count == 3 ? 0.52 : Double(firstCount) / Double(slice.count)
            let splitIndex = slice.index(slice.startIndex, offsetBy: firstCount)
            if w * safeAspect >= h * 1.05 {
                let w1 = w * ratio
                partition(slice[..<splitIndex], x: x, y: y, w: w1, h: h)
                partition(slice[splitIndex...], x: x + w1, y: y, w: w - w1, h: h)
            } else {
                let h1 = h * ratio
                partition(slice[..<splitIndex], x: x, y: y, w: w, h: h1)
                partition(slice[splitIndex...], x: x, y: y + h1, w: w, h: h - h1)
            }
        }

        partition(ids[...], x: 0, y: 0, w: 100, h: 100)
        return result
    }

    static func renderAsciiBar(ratio: Double, width: Int = 8) -> String {
        let w = max(2, min(20, width))
        let clamped = max(0, min(1, ratio.isFinite ? ratio : 0))
        let filled = Int((clamped * Double(w)).rounded())
        return String(repeating: "█", count: filled) + String(repeating: "░", count: w - filled)
    }

    static func renderSparkline(_ history: [MachineTPSHistoryPoint], maxPoints: Int = 8) -> String {
        let slice = history.suffix(maxPoints)
        guard !slice.isEmpty else { return "▁▁▁▁▁▁" }
        return slice.map { pt in
            let v = pt.tps
            if v <= 0.1 { return sparkChars[0] }
            if v < 20 { return sparkChars[1] }
            if v < 60 { return sparkChars[2] }
            if v < 150 { return sparkChars[3] }
            if v < 350 { return sparkChars[4] }
            if v < 700 { return sparkChars[5] }
            if v < 1200 { return sparkChars[6] }
            return sparkChars[7]
        }.joined()
    }

    static func deriveLiveCliStreams(
        livePanes: [MatrixLivePane],
        displayScope: DisplayScope,
        selected: MachineStatus?
    ) -> [MatrixStream] {
        let filtered = (displayScope == .host && selected != nil)
            ? livePanes.filter { matchesHostScope(pane: $0, selected: selected!) }
            : livePanes

        let mapped: [MatrixStream] = filtered.compactMap { pane in
            guard pane.paneId != nil || pane.key != nil else { return nil }
            let status = (pane.status ?? "running").lowercased()
            let lifecycle = (pane.lifecycle ?? (status == "running" ? "running" : "lingering")).lowercased()
            let key = pane.key ?? "\(pane.machineId ?? "node")::\(pane.paneId ?? "pane")"
            let lines = pane.lines ?? []
            return MatrixStream(
                id: "cli::\(key)",
                kind: .cli,
                machineId: pane.machineId ?? pane.executedOn ?? "node",
                machineName: pane.executedOn ?? pane.machineName ?? pane.machineId ?? "NODE",
                platform: pane.routeChannel ?? "cli",
                status: status,
                harnessKey: "cli",
                tps: 0,
                activeSessions: status == "running" ? 1 : 0,
                requests: 0,
                waiting: false,
                cpuPercent: nil,
                memoryPercent: nil,
                cachePercent: 0,
                routeChannel: pane.routeChannel ?? "local",
                originCarrier: pane.originCarrier ?? "cli",
                taskCategory: pane.taskCategory ?? "general",
                commandSummary: pane.commandSummary ?? "task",
                cliLifecycle: lifecycle,
                startedAt: pane.startedAt ?? "",
                durationMs: pane.durationMs,
                exitCode: pane.exitCode,
                peakRssMb: pane.peakRssMb,
                woken: pane.woken ?? false,
                lingerRemainingMs: pane.lingerRemainingMs,
                lineCount: max(lines.count, pane.lineCount ?? 0),
                cliLines: lines
            )
        }

        return mapped.sorted { a, b in
            let aRun = a.status == "running" ? 0 : 1
            let bRun = b.status == "running" ? 0 : 1
            if aRun != bRun { return aRun < bRun }
            if a.startedAt != b.startedAt { return a.startedAt < b.startedAt }
            return a.id < b.id
        }
    }

    static func deriveMatrixStreams(
        status: AmbientStatus,
        liveMatrix: MatrixLiveSnapshot,
        displayScope: DisplayScope,
        selected: MachineStatus?,
        forceWall: Bool = false
    ) -> [MatrixStream] {
        if liveMatrix.enabled, !liveMatrix.panes.isEmpty {
            let cliStreams = deriveLiveCliStreams(livePanes: liveMatrix.panes, displayScope: displayScope, selected: selected)
            if !cliStreams.isEmpty {
                return cliStreams
            }
        }

        let scopedMachines: [MachineStatus] = if displayScope == .host, let selected {
            [selected]
        } else {
            status.machines.filter { $0.status == "live" || $0.pet?.state == "waiting" }
        }

        let workingMachines = scopedMachines.filter { m in
            m.status == "live" && (m.effectiveTps > 0.05 || m.effectiveSessions > 0 || m.pet?.state == "waiting")
        }

        var primary: [MatrixStream] = []
        for m in workingMachines {
            let waiting = m.pet?.state == "waiting"
            let cachePct = m.oneMinute.cachePercent ?? m.cachePercent
            let activeHarnesses = (m.harnesses ?? [:]).filter { _, entry in
                entry.effectiveTps > 0.05 || (entry.activeSessions ?? 0) > 0 || (entry.requests ?? 0) > 0
            }

            if !activeHarnesses.isEmpty {
                for (hKey, entry) in activeHarnesses {
                    primary.append(
                        MatrixStream(
                            id: "\(m.machineId)::\(hKey)",
                            kind: .harness,
                            machineId: m.machineId,
                            machineName: m.machineName,
                            platform: m.platform,
                            status: m.status,
                            harnessKey: hKey,
                            tps: entry.effectiveTps,
                            activeSessions: entry.activeSessions ?? 0,
                            requests: entry.requests ?? 0,
                            waiting: waiting,
                            cpuPercent: m.cpuPercent,
                            memoryPercent: m.memoryPercent,
                            cachePercent: cachePct,
                            oneMinute: m.oneMinute,
                            fiveMinuteTps: m.fiveMinutes.tps,
                            hostNetwork: m.network,
                            tpsHistory: m.tpsHistory ?? []
                        )
                    )
                }
            } else {
                primary.append(
                    MatrixStream(
                        id: "\(m.machineId)::agent",
                        kind: .host,
                        machineId: m.machineId,
                        machineName: m.machineName,
                        platform: m.platform,
                        status: m.status,
                        harnessKey: "codex",
                        tps: m.effectiveTps,
                        activeSessions: m.effectiveSessions,
                        requests: m.oneMinute.requests ?? 0,
                        waiting: waiting,
                        cpuPercent: m.cpuPercent,
                        memoryPercent: m.memoryPercent,
                        cachePercent: cachePct,
                        oneMinute: m.oneMinute,
                        fiveMinuteTps: m.fiveMinutes.tps,
                        hostNetwork: m.network,
                        tpsHistory: m.tpsHistory ?? []
                    )
                )
            }
        }

        primary.sort { a, b in
            if a.waiting != b.waiting { return a.waiting }
            if abs(b.tps - a.tps) > 0.05 { return b.tps < a.tps }
            return a.id < b.id
        }

        if !primary.isEmpty {
            var out = primary
            if out.count < 3, let hot = workingMachines.sorted(by: { $0.effectiveTps > $1.effectiveTps }).first {
                out.append(
                    MatrixStream(
                        id: "\(hot.machineId)::sys",
                        kind: .sys,
                        machineId: hot.machineId,
                        machineName: hot.machineName,
                        platform: hot.platform,
                        status: hot.status,
                        harnessKey: "sys",
                        tps: hot.effectiveTps,
                        activeSessions: hot.effectiveSessions,
                        requests: hot.oneMinute.requests ?? 0,
                        waiting: hot.pet?.state == "waiting",
                        cpuPercent: hot.cpuPercent,
                        memoryPercent: hot.memoryPercent,
                        cachePercent: hot.oneMinute.cachePercent ?? hot.cachePercent,
                        oneMinute: hot.oneMinute,
                        fiveMinuteTps: hot.fiveMinutes.tps,
                        hostNetwork: hot.network,
                        tpsHistory: hot.tpsHistory ?? []
                    )
                )
            }
            out.append(buildBusStream(status: status, scopedMachines: scopedMachines))
            return out
        }

        guard forceWall else { return [] }

        let standbySources = scopedMachines.isEmpty ? status.machines : scopedMachines
        var standbyStreams: [MatrixStream] = standbySources.map { m in
            MatrixStream(
                id: "\(m.machineId)::standby",
                kind: .standby,
                machineId: m.machineId,
                machineName: m.machineName,
                platform: m.platform,
                status: m.status,
                harnessKey: "other",
                tps: m.effectiveTps,
                activeSessions: m.effectiveSessions,
                requests: m.oneMinute.requests ?? 0,
                waiting: m.isAwaitingInput,
                cpuPercent: m.cpuPercent,
                memoryPercent: m.memoryPercent,
                cachePercent: m.oneMinute.cachePercent ?? m.cachePercent,
                oneMinute: m.oneMinute,
                fiveMinuteTps: m.fiveMinutes.tps,
                hostNetwork: m.network,
                tpsHistory: m.tpsHistory ?? []
            )
        }
        standbyStreams.append(buildBusStream(status: status, scopedMachines: scopedMachines))
        return standbyStreams
    }

    static func reconcilePaneSlots(
        prevSlots: [MatrixPaneSlot],
        nextStreams: [MatrixStream],
        nowMs: Double = Date.now.timeIntervalSince1970 * 1_000,
        lingerMs: Double = defaultLingerMs,
        collapseMs: Double = defaultCollapseMs
    ) -> [MatrixPaneSlot] {
        var incomingById: [String: MatrixStream] = [:]
        var incomingOrder: [MatrixStream] = []
        for s in nextStreams where incomingById[s.id] == nil {
            incomingById[s.id] = s
            incomingOrder.append(s)
        }

        var slots: [MatrixPaneSlot] = []
        var keptIds: Set<String> = []

        for slot in prevSlots {
            if let matched = incomingById[slot.id] {
                keptIds.insert(slot.id)
                if matched.kind == .cli {
                    let nextLifecycle: MatrixPaneLifecycle = if matched.cliLifecycle == "collapsing" {
                        .collapsing
                    } else if matched.status != "running" || matched.cliLifecycle == "lingering" {
                        .lingering
                    } else if slot.lifecycle == .spawning && nowMs - slot.spawnedAtMs < 320 {
                        .spawning
                    } else {
                        .running
                    }
                    let remain = nextLifecycle == .lingering ? max(0, matched.lingerRemainingMs ?? lingerMs) : 0
                    var next = slot
                    next.prevStream = slot.stream
                    next.stream = matched
                    next.lifecycle = nextLifecycle
                    next.lingerUntilMs = nextLifecycle == .lingering ? nowMs + remain : 0
                    next.lingerRemainingMs = remain
                    next.collapseUntilMs = nextLifecycle == .collapsing ? (slot.collapseUntilMs > 0 ? slot.collapseUntilMs : nowMs + collapseMs) : 0
                    next.lastTickAtMs = nowMs
                    slots.append(next)
                    continue
                }

                let wasWaking = slot.lifecycle == .lingering || slot.lifecycle == .collapsing
                let nextLifecycle: MatrixPaneLifecycle = wasWaking
                    ? .running
                    : (slot.lifecycle == .spawning && nowMs - slot.spawnedAtMs < 320 ? .spawning : .running)
                var next = slot
                next.prevStream = slot.stream
                next.stream = matched
                next.lifecycle = nextLifecycle
                next.lingerUntilMs = 0
                next.lingerRemainingMs = 0
                next.collapseUntilMs = 0
                next.lastTickAtMs = nowMs
                slots.append(next)
                continue
            }

            if slot.pinned {
                keptIds.insert(slot.id)
                var next = slot
                next.prevStream = slot.stream
                next.lifecycle = .running
                next.lingerUntilMs = 0
                next.lingerRemainingMs = 0
                next.collapseUntilMs = 0
                slots.append(next)
                continue
            }

            if slot.stream.kind == .cli {
                if slot.lifecycle == .collapsing {
                    if nowMs < slot.collapseUntilMs {
                        keptIds.insert(slot.id)
                        var next = slot
                        next.lastTickAtMs = nowMs
                        slots.append(next)
                    }
                } else {
                    keptIds.insert(slot.id)
                    var next = slot
                    next.lifecycle = .collapsing
                    next.lingerRemainingMs = 0
                    next.collapseUntilMs = nowMs + collapseMs
                    next.lastTickAtMs = nowMs
                    slots.append(next)
                }
                continue
            }

            if slot.lifecycle == .spawning || slot.lifecycle == .running {
                keptIds.insert(slot.id)
                var next = slot
                next.prevStream = slot.stream
                next.lifecycle = .lingering
                next.lingerUntilMs = nowMs + lingerMs
                next.lingerRemainingMs = lingerMs
                next.collapseUntilMs = 0
                next.lastTickAtMs = nowMs
                slots.append(next)
                continue
            }

            if slot.lifecycle == .lingering {
                let dt = max(0, nowMs - slot.lastTickAtMs)
                let remaining = max(0, slot.lingerRemainingMs - dt)
                if remaining > 0 && nowMs < slot.lingerUntilMs {
                    keptIds.insert(slot.id)
                    var next = slot
                    next.lingerUntilMs = nowMs + remaining
                    next.lingerRemainingMs = remaining
                    next.lastTickAtMs = nowMs
                    slots.append(next)
                } else {
                    keptIds.insert(slot.id)
                    var next = slot
                    next.lifecycle = .collapsing
                    next.lingerRemainingMs = 0
                    next.collapseUntilMs = nowMs + collapseMs
                    next.lastTickAtMs = nowMs
                    slots.append(next)
                }
                continue
            }

            if slot.lifecycle == .collapsing && nowMs < slot.collapseUntilMs {
                keptIds.insert(slot.id)
                var next = slot
                next.lastTickAtMs = nowMs
                slots.append(next)
            }
        }

        for stream in incomingOrder where !keptIds.contains(stream.id) {
            keptIds.insert(stream.id)
            let isCliLingering = stream.kind == .cli && (stream.status != "running" || stream.cliLifecycle == "lingering")
            let remain = isCliLingering ? max(0, stream.lingerRemainingMs ?? lingerMs) : 0
            slots.append(
                MatrixPaneSlot(
                    id: stream.id,
                    stream: stream,
                    prevStream: nil,
                    lifecycle: isCliLingering ? .lingering : .spawning,
                    spawnedAtMs: nowMs,
                    lingerUntilMs: isCliLingering ? nowMs + remain : 0,
                    lingerRemainingMs: remain,
                    collapseUntilMs: 0,
                    pinned: false,
                    lastTickAtMs: nowMs
                )
            )
        }

        return slots
    }

    static func formatStreamInitLines(_ stream: MatrixStream, stamp: String) -> [(tone: String, text: String)] {
        let hostTag = stream.machineName.uppercased()
        let platTag = stream.platform.uppercased()
        let cpuText = stream.cpuPercent.map { "\(Int($0.rounded()))%" } ?? "--"
        let memText = stream.memoryPercent.map { "\(Int($0.rounded()))%" } ?? "--"

        if stream.kind == .bus {
            let dl = stream.fleetNetwork?.downloadMbps.map { String(Int($0.rounded())) } ?? "--"
            let ul = stream.fleetNetwork?.uploadMbps.map { String(Int($0.rounded())) } ?? "--"
            let rtt = stream.fleetNetwork?.latencyMs.map { " · RTT=\(Int($0.rounded()))ms" } ?? ""
            return [
                ("dim", "[\(stamp)] [BUS   ] SSE TELEMETRY GATEWAY · \(stream.liveCount)/\(stream.totalCount) NODES LIVE"),
                ("primary", "[\(stamp)] [FLEET ] AGG=\(MetricFormat.tpsShort(stream.tps)) t/s · SESS=×\(Int(stream.activeSessions.rounded())) · RPM=\(Int(stream.requests.rounded())) · CCH=\(Int(stream.cachePercent.rounded()))%"),
                ("secondary", "[\(stamp)] [WAN   ] DL=\(dl)Mb · UL=\(ul)Mb\(rtt)"),
                ("dim", "[\(stamp)] [POLICY] ALLOWLISTED AGGREGATES ONLY · ZERO RAW PAYLOADS"),
            ]
        }

        if stream.kind == .sys {
            let inTok = MetricFormat.compactInt(stream.oneMinute?.inputTokens)
            let outTok = MetricFormat.compactInt(stream.oneMinute?.outputTokens)
            let rsnTok = MetricFormat.compactInt(stream.oneMinute?.reasoningOutputTokens)
            return [
                ("dim", "[\(stamp)] [PROBE ] \(hostTag) (\(platTag)) · HOST KERNEL TELEMETRY"),
                ("secondary", "[\(stamp)] [CPU   ] \(cpuText) [\(renderAsciiBar(ratio: (stream.cpuPercent ?? 0) / 100))] · MEM \(memText) [\(renderAsciiBar(ratio: (stream.memoryPercent ?? 0) / 100))]"),
                ("normal", "[\(stamp)] [TOKENS] IN=\(inTok) · OUT=\(outTok) · RSN=\(rsnTok) · CCH=\(Int(stream.cachePercent.rounded()))%"),
                ("primary", "[\(stamp)] [WAVE  ] \(renderSparkline(stream.tpsHistory)) · 1M=\(MetricFormat.tpsShort(stream.tps)) t/s"),
            ]
        }

        let chanLabel = stream.harnessKey.uppercased()
        let inTok = MetricFormat.compactInt(stream.oneMinute?.inputTokens)
        let outTok = MetricFormat.compactInt(stream.oneMinute?.outputTokens)
        let cchTok = MetricFormat.compactInt(stream.oneMinute?.cachedInputTokens)
        let dl = stream.hostNetwork?.downloadMbps.map { "\(Int($0.rounded()))" }
        let ul = stream.hostNetwork?.uploadMbps.map { "\(Int($0.rounded()))" } ?? "0"
        let netStr = dl.map { "\($0)/\(ul)Mb" } ?? "LINK=OK"

        var lines: [(tone: String, text: String)] = [
            ("dim", "[\(stamp)] [ATTACH] \(hostTag) :: \(chanLabel) (\(platTag)) · STATUS=\(stream.status.uppercased())"),
            (stream.tps > 0 ? "primary" : "normal", "[\(stamp)] [FLOW  ] 1M=\(MetricFormat.tpsShort(stream.tps)) t/s · SESS=×\(Int(stream.activeSessions.rounded())) · RPM=\(Int(stream.requests.rounded())) · CCH=\(Int(stream.cachePercent.rounded()))%"),
            ("secondary", "[\(stamp)] [TOKENS] IN=\(inTok) · OUT=\(outTok) · CACHE=\(cchTok)"),
            ("normal", "[\(stamp)] [HOST  ] CPU=\(cpuText) [\(renderAsciiBar(ratio: (stream.cpuPercent ?? 0) / 100, width: 6))] · MEM=\(memText) · NET=\(netStr)"),
        ]
        if stream.waiting {
            lines.append(("warn", "[\(stamp)] [ATTN  ] OPERATOR INPUT REQUIRED ON \(hostTag)"))
        }
        return lines
    }

    static func formatStreamTickLines(
        _ stream: MatrixStream,
        prevStream: MatrixStream?,
        stamp: String,
        seq: Int
    ) -> [(tone: String, text: String)] {
        let facet = abs(seq) % 4
        let deltaStr = formatDeltaTps(curr: stream.tps, prev: prevStream?.tps)
        let cpuText = stream.cpuPercent.map { "\(Int($0.rounded()))%" } ?? "--"
        let memText = stream.memoryPercent.map { "\(Int($0.rounded()))%" } ?? "--"

        if stream.kind == .bus {
            switch facet {
            case 0:
                return [("primary", "[\(stamp)] [FLEET ] 1M=\(MetricFormat.tpsShort(stream.tps)) t/s (\(deltaStr)) · 5M=\(MetricFormat.tpsShort(stream.fiveMinuteTps)) · SESS=×\(Int(stream.activeSessions.rounded()))")]
            case 1:
                let dl = stream.fleetNetwork?.downloadMbps.map { String(format: "%.1f", $0) } ?? "--"
                let ul = stream.fleetNetwork?.uploadMbps.map { String(format: "%.1f", $0) } ?? "--"
                let clients = stream.fleetNetwork?.clients.map { String(Int($0.rounded())) } ?? "--"
                return [("secondary", "[\(stamp)] [WAN   ] DL=\(dl)Mb · UL=\(ul)Mb · CLIENTS=\(clients)")]
            case 2:
                return [("normal", "[\(stamp)] [DAILY ] TOTAL=\(MetricFormat.compactInt(stream.daily?.totalTokens)) tok · PEAK=\(MetricFormat.tpsShort(stream.daily?.peakOneMinuteTps ?? 0)) t/s · CCH=\(Int(stream.cachePercent.rounded()))%")]
            default:
                return [("dim", "[\(stamp)] [PULSE ] \(renderSparkline(stream.tpsHistory, maxPoints: 10)) · NODES=\(stream.liveCount)/\(stream.totalCount) ONLINE")]
            }
        }

        if stream.kind == .sys {
            switch facet {
            case 0:
                return [("secondary", "[\(stamp)] [CPU   ] LOAD=\(cpuText) [\(renderAsciiBar(ratio: (stream.cpuPercent ?? 0) / 100))] · 1M=\(MetricFormat.tpsShort(stream.tps)) t/s")]
            case 1:
                return [("normal", "[\(stamp)] [MEM   ] USED=\(memText) [\(renderAsciiBar(ratio: (stream.memoryPercent ?? 0) / 100))] · CCH=\(Int(stream.cachePercent.rounded()))%")]
            case 2:
                let dl = stream.hostNetwork?.downloadMbps.map { String(format: "%.1f", $0) } ?? "--"
                let ul = stream.hostNetwork?.uploadMbps.map { String(format: "%.1f", $0) } ?? "--"
                return [("primary", "[\(stamp)] [IO    ] RX=\(dl)Mb · TX=\(ul)Mb · RPM=\(Int(stream.requests.rounded()))")]
            default:
                return [("normal", "[\(stamp)] [TOKS  ] IN=\(MetricFormat.compactInt(stream.oneMinute?.inputTokens)) · OUT=\(MetricFormat.compactInt(stream.oneMinute?.outputTokens)) · RSN=\(MetricFormat.compactInt(stream.oneMinute?.reasoningOutputTokens))")]
            }
        }

        var lines: [(tone: String, text: String)] = []
        if stream.waiting {
            lines.append(("warn", "[\(stamp)] [ATTN  ] AWAITING HUMAN APPROVAL · SESS=×\(Int(stream.activeSessions.rounded())) · HELD"))
        }
        let ratio = min(1, stream.tps / 1_200)
        switch facet {
        case 0:
            lines.append((stream.tps > 0 ? "primary" : "dim", "[\(stamp)] [FLOW  ] \(MetricFormat.tpsShort(stream.tps)) t/s (\(deltaStr)) [\(renderAsciiBar(ratio: ratio))] · ×\(Int(stream.activeSessions.rounded())) · \(Int(stream.requests.rounded())) rpm"))
        case 1:
            lines.append(("secondary", "[\(stamp)] [SYS   ] CPU=\(cpuText) · MEM=\(memText) · CCH=\(Int(stream.cachePercent.rounded()))%"))
        case 2:
            lines.append(("normal", "[\(stamp)] [PIPE  ] IN=\(MetricFormat.compactInt(stream.oneMinute?.inputTokens)) · OUT=\(MetricFormat.compactInt(stream.oneMinute?.outputTokens)) · CACHE=\(MetricFormat.compactInt(stream.oneMinute?.cachedInputTokens))"))
        default:
            lines.append(("dim", "[\(stamp)] [WAVE  ] \(renderSparkline(stream.tpsHistory, maxPoints: 10)) · 5M=\(MetricFormat.tpsShort(stream.fiveMinuteTps)) t/s"))
        }
        return lines
    }

    private static func formatDeltaTps(curr: Double, prev: Double?) -> String {
        guard let prev else { return "+0.0" }
        let d = curr - prev
        if abs(d) < 0.05 { return "±0.0" }
        let sign = d > 0 ? "+" : ""
        return abs(d) >= 100 ? "\(sign)\(Int(d.rounded()))" : String(format: "%@%.1f", sign, d)
    }

    private static func matchesHostScope(pane: MatrixLivePane, selected: MachineStatus) -> Bool {
        let targetId = selected.machineId.lowercased()
        let targetName = selected.machineName.lowercased()
        let paneMachine = (pane.machineId ?? "").lowercased()
        let paneExec = (pane.executedOn ?? "").lowercased()
        let paneSourceName = (pane.machineName ?? "").lowercased()
        return paneMachine == targetId || paneExec == targetId || paneSourceName == targetName || paneExec == targetName
    }

    private static func buildBusStream(status: AmbientStatus, scopedMachines: [MachineStatus]) -> MatrixStream {
        let fleet = status.fleet
        let liveCount = Int(fleet?.liveMachineCount ?? status.codex.liveMachineCount)
        let totalCount = max(status.machines.count, Int(fleet?.machineCount ?? status.codex.machineCount))
        return MatrixStream(
            id: "fleet::bus",
            kind: .bus,
            machineId: "fleet",
            machineName: "FLEET GATEWAY",
            platform: "SSE",
            status: fleet?.status ?? status.overallStatus,
            harnessKey: "bus",
            tps: fleet?.oneMinuteTps ?? status.codex.oneMinuteTps,
            activeSessions: fleet?.activeSessions ?? status.codex.activeSessions,
            requests: fleet?.oneMinuteRequests ?? status.codex.oneMinuteRequests ?? 0,
            waiting: scopedMachines.contains(where: { $0.isAwaitingInput }),
            cpuPercent: fleet?.cpuPercent ?? status.codex.cpuPercent,
            memoryPercent: fleet?.memoryPercent ?? status.codex.memoryPercent,
            cachePercent: fleet?.cachePercent ?? status.codex.cachePercent,
            fiveMinuteTps: fleet?.fiveMinuteTps ?? status.codex.fiveMinuteTps,
            fleetNetwork: status.network,
            daily: status.daily,
            tpsHistory: fleet?.tpsHistory ?? [],
            liveCount: liveCount,
            totalCount: totalCount
        )
    }
}
