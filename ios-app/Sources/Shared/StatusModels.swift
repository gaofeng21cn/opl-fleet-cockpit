import Foundation

struct AmbientStatus: Codable, Hashable, Sendable {
    let schemaVersion: Int
    var productName: String? = nil
    let serverVersion: String
    let instanceId: String
    let generatedAt: String
    let demo: Bool
    let site: SiteStatus
    let overallStatus: String
    let provider: StatusProvider?
    let capabilities: ServerCapabilities
    let network: NetworkStatus
    let codex: CodexStatus
    var fleet: FleetStatus? = nil
    var daily: DailyTelemetry? = nil
    let machines: [MachineStatus]

    var generatedDate: Date? {
        AmbientISO8601.date(from: generatedAt)
    }

    var effectiveProvider: StatusProvider {
        if let provider { return provider }
        return StatusProvider(
            kind: "gateway",
            scope: "fleet",
            id: instanceId,
            name: site.name
        )
    }

    var waitingMachine: MachineStatus? {
        machines.first { $0.isAwaitingInput }
    }

    var harnessSummary: String? {
        HarnessShortCode.summary(from: fleet?.harnesses ?? codex.harnesses)
    }

    func focusedMachine(preferredID: String?) -> MachineStatus? {
        if let preferredID,
           let preferred = machines.first(where: { $0.machineId == preferredID }) {
            return preferred
        }
        if let waiting = waitingMachine {
            return waiting
        }
        return machines.sorted {
            if $0.status == "live", $1.status != "live" { return true }
            if $0.status != "live", $1.status == "live" { return false }
            return $0.effectiveTps > $1.effectiveTps
        }.first
    }

    static func unavailable(now: Date = .now) -> AmbientStatus {
        AmbientStatus(
            schemaVersion: 1,
            serverVersion: "—",
            instanceId: "",
            generatedAt: AmbientISO8601.string(from: now),
            demo: false,
            site: SiteStatus(name: "OPL Fleet Cockpit", timeZone: TimeZone.current.identifier),
            overallStatus: "error",
            provider: nil,
            capabilities: ServerCapabilities(
                loadVisualState: false,
                networkHistory: false,
                machineHistory: false,
                pets: false,
                liveActivityPush: false,
                network: false,
                persistentHistory: false,
                webDisplay: false
            ),
            network: NetworkStatus(
                status: "error",
                source: nil,
                downloadMbps: nil,
                uploadMbps: nil,
                clients: nil,
                latencyMs: nil,
                updatedAt: nil,
                error: nil,
                ageSeconds: nil,
                history: []
            ),
            codex: CodexStatus(
                status: "error",
                oneMinuteTps: 0,
                fiveMinuteTps: 0,
                cachePercent: 0,
                activeSessions: 0,
                cpuPercent: nil,
                cpuReportedMachineCount: 0,
                memoryPercent: nil,
                memoryReportedMachineCount: 0,
                machineCount: 0,
                liveMachineCount: 0,
                staleMachineCount: 0
            ),
            machines: []
        )
    }
}

struct DailyTelemetry: Codable, Hashable, Sendable {
    var date: String? = nil
    var totalTokens: Double? = nil
    var cachedTokens: Double? = nil
    var reasoningTokens: Double? = nil
    var totalRequests: Double? = nil
    var peakOneMinuteTps: Double? = nil
    var peakAt: String? = nil
    var cacheSavingsPercent: Double? = nil
    var currentStreakSeconds: Double? = nil
    var longestStreakSeconds: Double? = nil
    var activeSeconds: Double? = nil
    var lastActiveAt: String? = nil
    var hourlyTokens: [Double]? = nil
}

struct HarnessMetrics: Codable, Hashable, Sendable {
    var tps: Double? = nil
    var requests: Double? = nil
    var activeSessions: Double? = nil
    var oneMinute: TokenWindow? = nil

    var effectiveTps: Double {
        max(0, oneMinute?.tps ?? tps ?? 0)
    }
}

enum HarnessShortCode {
    static func short(for key: String) -> String {
        switch key.lowercased() {
        case "codex": "CDX"
        case "antigravity": "AGY"
        case "claude": "CLD"
        case "gemini": "GEM"
        case "cromma_bees": "BEE"
        case "opencode": "OPC"
        case "cursor": "CSR"
        case "other": "OTH"
        default: String(key.prefix(3)).uppercased()
        }
    }

    static func displayLabel(for key: String) -> String {
        switch key.lowercased() {
        case "codex": "CODEX"
        case "antigravity": "AGY"
        case "claude": "CLAUDE"
        case "gemini": "GEMINI"
        case "cromma_bees": "BEES"
        case "opencode": "OPENCODE"
        case "cursor": "CURSOR"
        case "other": "OTHER"
        default: key.uppercased()
        }
    }

    static func summary(from harnesses: [String: HarnessMetrics]?, limit: Int = 3) -> String? {
        guard let harnesses, !harnesses.isEmpty else { return nil }
        let active = harnesses
            .filter { (_, metrics) in
                metrics.effectiveTps > 0 || (metrics.activeSessions ?? 0) > 0
            }
            .sorted { lhs, rhs in
                let lt = lhs.value.effectiveTps
                let rt = rhs.value.effectiveTps
                if lt != rt { return lt > rt }
                let ls = lhs.value.activeSessions ?? 0
                let rs = rhs.value.activeSessions ?? 0
                if ls != rs { return ls > rs }
                return lhs.key < rhs.key
            }
            .prefix(max(1, limit))
            .map { key, metrics in
                let code = short(for: key)
                let tps = metrics.effectiveTps
                let sessions = Int((metrics.activeSessions ?? 0).rounded())
                if tps <= 0, sessions > 0 {
                    return "\(code) ×\(sessions)"
                }
                return code
            }
        return active.isEmpty ? nil : active.joined(separator: " · ")
    }
}

struct StatusProvider: Codable, Hashable, Sendable {
    let kind: String
    let scope: String
    let id: String
    let name: String
    var productName: String? = nil

    var isFleet: Bool { scope == "fleet" }
}

struct SiteStatus: Codable, Hashable, Sendable {
    let name: String
    let timeZone: String
}

struct ServerCapabilities: Codable, Hashable, Sendable {
    let loadVisualState: Bool
    let networkHistory: Bool
    let machineHistory: Bool?
    let pets: Bool
    let liveActivityPush: Bool
    let network: Bool?
    let persistentHistory: Bool?
    let webDisplay: Bool?
    var fleetHistory: Bool? = nil
    var hostNetwork: Bool? = nil
    var eventsStream: Bool? = nil
    var matrixLiveStream: Bool? = nil
    var dailyTelemetry: Bool? = nil
    var harnesses: Bool? = nil

    var supportsNetwork: Bool {
        network ?? networkHistory
    }

    var supportsPersistentHistory: Bool {
        persistentHistory ?? networkHistory
    }
}

struct NetworkStatus: Codable, Hashable, Sendable {
    let status: String
    let source: String?
    let downloadMbps: Double?
    let uploadMbps: Double?
    let clients: Double?
    let latencyMs: Double?
    let updatedAt: String?
    let error: String?
    let ageSeconds: Double?
    let history: [NetworkHistoryPoint]
}

struct NetworkHistoryPoint: Codable, Hashable, Sendable, Identifiable {
    let at: String
    let downloadMbps: Double
    let uploadMbps: Double

    var id: String { at }
    var atDate: Date? { AmbientISO8601.date(from: at) }
}

struct MachineNetworkSample: Codable, Hashable, Sendable {
    var downloadMbps: Double? = nil
    var uploadMbps: Double? = nil
    var sampledAt: String? = nil
}

struct CodexStatus: Codable, Hashable, Sendable {
    let status: String
    let oneMinuteTps: Double
    let fiveMinuteTps: Double
    let cachePercent: Double
    let activeSessions: Double
    let cpuPercent: Double?
    let cpuReportedMachineCount: Double?
    let memoryPercent: Double?
    let memoryReportedMachineCount: Double?
    let machineCount: Double
    let liveMachineCount: Double
    let staleMachineCount: Double
    var oneMinuteRequests: Double? = nil
    var oneMinuteInputTokens: Double? = nil
    var oneMinuteOutputTokens: Double? = nil
    var oneMinuteCachedInputTokens: Double? = nil
    var oneMinuteReasoningOutputTokens: Double? = nil
    var harnesses: [String: HarnessMetrics]? = nil
}

struct FleetStatus: Codable, Hashable, Sendable {
    let status: String
    let oneMinuteTps: Double
    let fiveMinuteTps: Double
    let cachePercent: Double
    let activeSessions: Double
    let cpuPercent: Double?
    let cpuReportedMachineCount: Double?
    let memoryPercent: Double?
    let memoryReportedMachineCount: Double?
    let machineCount: Double
    let liveMachineCount: Double
    let staleMachineCount: Double
    let workingMachineCount: Double?
    let tpsHistory: [MachineTPSHistoryPoint]?
    let loadVisualState: LoadVisualState?
    var oneMinuteRequests: Double? = nil
    var oneMinuteInputTokens: Double? = nil
    var oneMinuteOutputTokens: Double? = nil
    var oneMinuteCachedInputTokens: Double? = nil
    var oneMinuteReasoningOutputTokens: Double? = nil
    var harnesses: [String: HarnessMetrics]? = nil
}

struct MachineStatus: Codable, Hashable, Sendable, Identifiable {
    let machineId: String
    let machineName: String
    let platform: String
    let generatedAt: String
    let receivedAt: String?
    let reportedStatus: String?
    let error: String?
    let oneMinute: TokenWindow
    let fiveMinutes: TokenWindow
    let tpsHistory: [MachineTPSHistoryPoint]?
    let activeSessions: Double
    let cpuPercent: Double?
    let memoryPercent: Double?
    let pet: PetStatus?
    let status: String
    let ageSeconds: Double?
    let cachePercent: Double
    let loadVisualState: LoadVisualState
    var oplFleet: OPLFleetAgentStatus? = nil
    var harnesses: [String: HarnessMetrics]? = nil
    var network: MachineNetworkSample? = nil

    var id: String { machineId }
    var generatedDate: Date? { AmbientISO8601.date(from: generatedAt) }
    var isAwaitingInput: Bool { status == "live" && pet?.state == "waiting" }
    var harnessSummary: String? { HarnessShortCode.summary(from: harnesses) }

    var effectiveTps: Double {
        let direct = max(0, oneMinute.tps)
        guard let harnesses, !harnesses.isEmpty else { return direct }
        let harnessSum = harnesses.values.reduce(0.0) { $0 + $1.effectiveTps }
        return max(direct, harnessSum)
    }

    var effectiveSessions: Double {
        let direct = max(0, activeSessions)
        guard let harnesses, !harnesses.isEmpty else { return direct }
        let harnessSum = harnesses.values.reduce(0.0) { $0 + max(0, ($1.activeSessions ?? 0).rounded()) }
        return max(direct, harnessSum)
    }
}

struct OPLFleetAgentStatus: Codable, Hashable, Sendable {
    let schema: String
    let product: String
    let stableNodeID: String
    let agentVersion: String
    let modes: [String]
    let capabilities: [String]
    let authority: String
}

struct MachineTPSHistoryPoint: Codable, Hashable, Sendable, Identifiable {
    let at: String
    let tps: Double

    var id: String { at }
    var atDate: Date? { AmbientISO8601.date(from: at) }
}

struct TokenWindow: Codable, Hashable, Sendable {
    let tps: Double
    let inputTokens: Double?
    let outputTokens: Double?
    let cachedInputTokens: Double?
    let reasoningOutputTokens: Double?
    let requests: Double?
    var cachePercent: Double? = nil

    init(
        tps: Double,
        inputTokens: Double? = nil,
        outputTokens: Double? = nil,
        cachedInputTokens: Double? = nil,
        reasoningOutputTokens: Double? = nil,
        requests: Double? = nil,
        cachePercent: Double? = nil
    ) {
        self.tps = tps
        self.inputTokens = inputTokens
        self.outputTokens = outputTokens
        self.cachedInputTokens = cachedInputTokens
        self.reasoningOutputTokens = reasoningOutputTokens
        self.requests = requests
        self.cachePercent = cachePercent
    }
}

struct PetStatus: Codable, Hashable, Sendable {
    let id: String
    let displayName: String
    let spriteVersionNumber: Int
    let assetHash: String?
    let state: String
    let stateSince: String?
    let assetUrl: String?
}

struct LoadVisualState: Codable, Hashable, Sendable {
    let modelVersion: Int?
    let state: String
    let label: String
    let score: Double
    let constrained: Bool
    let activity: Double
    let parallel: Double
    let tempo: Double
    let travelMs: Double
    let clusterCount: Int
    let taskDensity: Double
    let pressure: Double
    let queueDepth: Double
    let heat: Double

    var normalizedScore: Double { score.clamped(to: 0...1) }

    init(
        modelVersion: Int? = 1,
        state: String,
        label: String,
        score: Double,
        constrained: Bool,
        activity: Double,
        parallel: Double,
        tempo: Double,
        travelMs: Double,
        clusterCount: Int,
        taskDensity: Double,
        pressure: Double,
        queueDepth: Double,
        heat: Double
    ) {
        self.modelVersion = modelVersion
        self.state = state
        self.label = label
        self.score = score
        self.constrained = constrained
        self.activity = activity
        self.parallel = parallel
        self.tempo = tempo
        self.travelMs = travelMs
        self.clusterCount = clusterCount
        self.taskDensity = taskDensity
        self.pressure = pressure
        self.queueDepth = queueDepth
        self.heat = heat
    }
}

struct MatrixLogLine: Codable, Hashable, Sendable {
    let text: String
    let tone: String

    init(text: String, tone: String = "normal") {
        self.text = text
        self.tone = tone
    }

    init(from decoder: Decoder) throws {
        if let single = try? decoder.singleValueContainer(),
           let plain = try? single.decode(String.self) {
            self.text = plain
            self.tone = "normal"
            return
        }
        let container = try decoder.container(keyedBy: CodingKeys.self)
        self.text = try container.decodeIfPresent(String.self, forKey: .text) ?? ""
        self.tone = try container.decodeIfPresent(String.self, forKey: .tone) ?? "normal"
    }

    private enum CodingKeys: String, CodingKey {
        case text
        case tone
    }
}

struct MatrixLivePane: Codable, Hashable, Sendable, Identifiable {
    var key: String? = nil
    var machineId: String? = nil
    var machineName: String? = nil
    var paneId: String? = nil
    var executedOn: String? = nil
    var routeChannel: String? = nil
    var originCarrier: String? = nil
    var originContext: String? = nil
    var taskCategory: String? = nil
    var commandSummary: String? = nil
    var lifecycle: String? = nil
    var status: String? = nil
    var startedAt: String? = nil
    var finishedAt: String? = nil
    var exitCode: Int? = nil
    var durationMs: Double? = nil
    var peakRssMb: Double? = nil
    var woken: Bool? = nil
    var lingerRemainingMs: Double? = nil
    var lineCount: Int? = nil
    var lines: [MatrixLogLine]? = nil

    var id: String {
        key ?? "\(machineId ?? "node")::\(paneId ?? UUID().uuidString)"
    }
}

struct MatrixLiveSnapshot: Codable, Hashable, Sendable {
    var enabled: Bool = true
    var updatedAt: String? = nil
    var panes: [MatrixLivePane] = []

    static let empty = MatrixLiveSnapshot(enabled: true, updatedAt: nil, panes: [])
}

enum TransportKind: String, Codable, Sendable, Equatable {
    case demo
    case sse
    case poll
    case disconnected

    var badgeLabel: String {
        switch self {
        case .demo: "DEMO"
        case .sse: "SSE"
        case .poll: "POLL"
        case .disconnected: "OFF"
        }
    }
}

struct TickerEntry: Identifiable, Hashable, Sendable {
    let id: String
    let text: String
    let tone: String
    let timestamp: Date
}

enum LoadStatePalette {
    static func label(for state: String) -> String {
        switch state {
        case "quiet": "QUIET"
        case "active": "ACTIVE"
        case "heavy": "HEAVY"
        case "constrained": "CONSTRAINED"
        default: state.uppercased()
        }
    }

    static func compactLabel(for state: String) -> String {
        switch state {
        case "constrained": "LIMITED"
        default: label(for: state)
        }
    }
}

extension Double {
    func clamped(to range: ClosedRange<Double>) -> Double {
        min(range.upperBound, max(range.lowerBound, self))
    }
}

enum AmbientISO8601 {
    static func date(from value: String) -> Date? {
        if let withFractional = fractionalFormatter().date(from: value) {
            return withFractional
        }
        return basicFormatter().date(from: value)
    }

    static func string(from date: Date) -> String {
        fractionalFormatter().string(from: date)
    }

    private static func fractionalFormatter() -> ISO8601DateFormatter {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }

    private static func basicFormatter() -> ISO8601DateFormatter {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime]
        return formatter
    }
}
