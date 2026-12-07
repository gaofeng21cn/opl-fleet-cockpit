import Foundation
import Observation

enum AppConnectionState: Equatable {
    case demo
    case disconnected
    case loading
    case live
    case stale
    case error(String)
}

enum AppTabSection: String, CaseIterable, Identifiable, Hashable, Sendable {
    case home
    case machines
    case display
    case settings

    var id: String { rawValue }
}

enum DisplayMode: String, CaseIterable, Identifiable, Codable, Sendable {
    case vibe
    case pet
    case matrix
    case pulse
    case chrono

    static let load: DisplayMode = .vibe

    var id: String { rawValue }

    var label: String {
        switch self {
        case .vibe: "Vibe"
        case .pet: "Pet"
        case .matrix: "Matrix"
        case .pulse: "Pulse"
        case .chrono: "Chrono"
        }
    }

    var systemImage: String {
        switch self {
        case .vibe: "waveform.path.ecg.rectangle"
        case .pet: "bird"
        case .matrix: "terminal"
        case .pulse: "waveform"
        case .chrono: "clock"
        }
    }

    static func fromStored(_ raw: String?) -> DisplayMode? {
        guard let raw else { return nil }
        switch raw.lowercased() {
        case "vibe", "load": return .vibe
        case "pet": return .pet
        case "matrix": return .matrix
        case "pulse", "network", "overview": return .pulse
        case "chrono": return .chrono
        default: return DisplayMode(rawValue: raw)
        }
    }
}

enum DisplayScope: String, CaseIterable, Identifiable, Codable, Sendable {
    case fleet
    case host

    var id: String { rawValue }

    var label: String {
        switch self {
        case .fleet: "Fleet"
        case .host: "Host"
        }
    }

    var systemImage: String {
        switch self {
        case .fleet: "network"
        case .host: "desktopcomputer"
        }
    }
}

enum MatrixViewMode: String, CaseIterable, Identifiable, Codable, Sendable {
    case auto
    case wall
    case radar

    var id: String { rawValue }

    var label: String {
        switch self {
        case .auto: "AUTO"
        case .wall: "WALL"
        case .radar: "RADAR"
        }
    }
}

struct LoadHistoryPoint: Identifiable, Hashable {
    let at: Date
    let tps: Double

    var id: Date { at }
}

enum LoadHistorySeries {
    static let window: TimeInterval = 30 * 60
    static let sampleInterval: TimeInterval = 4
    static let maximumPointCount = 360

    static func merged(
        existing: [LoadHistoryPoint],
        server: [MachineTPSHistoryPoint]?,
        sampleAt: Date,
        tps: Double
    ) -> [LoadHistoryPoint] {
        let serverPoints = (server ?? []).compactMap { point -> LoadHistoryPoint? in
            guard let at = point.atDate else { return nil }
            return LoadHistoryPoint(at: at, tps: max(0, point.tps))
        }
        var pointsByDate: [Date: LoadHistoryPoint] = [:]
        for point in existing {
            pointsByDate[point.at] = LoadHistoryPoint(at: point.at, tps: max(0, point.tps))
        }
        for point in serverPoints {
            pointsByDate[point.at] = point
        }
        var points = pointsByDate.values.sorted { $0.at < $1.at }

        if let last = points.last {
            let elapsed = sampleAt.timeIntervalSince(last.at)
            if elapsed == 0 {
                points[points.count - 1] = LoadHistoryPoint(at: sampleAt, tps: max(0, tps))
            } else if elapsed >= sampleInterval {
                points.append(LoadHistoryPoint(at: sampleAt, tps: max(0, tps)))
            }
        } else {
            points.append(LoadHistoryPoint(at: sampleAt, tps: max(0, tps)))
        }

        let cutoff = sampleAt.addingTimeInterval(-window)
        return Array(
            points
                .filter { $0.at >= cutoff && $0.at <= sampleAt }
                .suffix(maximumPointCount)
        )
    }

    static func coveredMinutes(_ points: [LoadHistoryPoint]) -> Int {
        guard let first = points.first?.at, let last = points.last?.at, last > first else { return 0 }
        return min(30, max(1, Int(ceil(last.timeIntervalSince(first) / 60))))
    }

    static func fleetHistory(_ histories: [String: [LoadHistoryPoint]]) -> [LoadHistoryPoint] {
        var totalsByBucket: [Date: Double] = [:]
        for point in histories.values.flatMap({ $0 }) {
            let bucket = Date(
                timeIntervalSince1970: floor(point.at.timeIntervalSince1970 / sampleInterval) * sampleInterval
            )
            totalsByBucket[bucket, default: 0] += max(0, point.tps)
        }
        return Array(
            totalsByBucket
                .map { LoadHistoryPoint(at: $0.key, tps: $0.value) }
                .sorted { $0.at < $1.at }
                .suffix(maximumPointCount)
        )
    }
}

struct FleetLoadNode: Identifiable, Hashable {
    let id: String
    let name: String
    let platform: String
    let status: String
    let tps: Double
    let sessions: Double
    let cpuPercent: Double?
    let intensity: Double
    let travelMs: Double
    var petState: String? = nil
    var harnesses: [String: HarnessMetrics]? = nil

    var isWorking: Bool { status == "live" && (tps > 0 || sessions > 0) }
    var isPressured: Bool { status == "live" && (cpuPercent ?? 0) >= 82 }
}

struct FleetLoadPresentation: Hashable {
    let visual: LoadVisualState
    let oneMinuteTps: Double
    let fiveMinuteTps: Double
    let activeSessions: Double
    let cpuPercent: Double?
    let cpuReportedNodeCount: Int
    let totalNodeCount: Int
    let liveNodeCount: Int
    let workingNodeCount: Int
    let nodes: [FleetLoadNode]

    init(status: AmbientStatus) {
        let fleet = status.fleet
        let liveMachines = status.machines.filter { $0.status == "live" }
        let liveCount = liveMachines.count
        let reportedLiveCount = max(
            liveCount,
            Int(fleet?.liveMachineCount ?? status.codex.liveMachineCount)
        )
        let liveDivisor = Double(max(1, reportedLiveCount))
        let derivedWorkingCount = liveMachines.filter {
            $0.oneMinute.tps > 0 || $0.activeSessions > 0
        }.count
        let workingCount = min(
            reportedLiveCount,
            max(0, Int(fleet?.workingMachineCount ?? Double(derivedWorkingCount)))
        )
        let aggregateOneMinuteTps = max(0, fleet?.oneMinuteTps ?? status.codex.oneMinuteTps)
        let aggregateFiveMinuteTps = max(0, fleet?.fiveMinuteTps ?? status.codex.fiveMinuteTps)
        let aggregateSessions = max(0, fleet?.activeSessions ?? status.codex.activeSessions)
        let averageTPS = aggregateOneMinuteTps / liveDivisor
        let averageSessions = aggregateSessions / liveDivisor
        let cpu = fleet?.cpuPercent ?? status.codex.cpuPercent
        let tpsIntensity = sqrt(averageTPS / 60_000).clamped(to: 0...1)
        let sessionIntensity = (averageSessions / 12).clamped(to: 0...1)
        let cpuIntensity = cpu.map { ($0 / 100).clamped(to: 0...1) }
        let baseScore = cpuIntensity.map {
            tpsIntensity * 0.56 + sessionIntensity * 0.22 + $0 * 0.22
        } ?? (tpsIntensity * 0.72 + sessionIntensity * 0.28)
        let engagement = (Double(workingCount) / liveDivisor).clamped(to: 0...1)
        let score = (baseScore * 0.78 + engagement * 0.22).clamped(to: 0...1)
        let hasWork = aggregateOneMinuteTps > 0 || aggregateSessions > 0
        let constrained = hasWork && (cpu ?? 0) >= 88 && baseScore >= 0.35
        let pressure = cpu.map { (($0 - 68) / 32).clamped(to: 0...1) } ?? 0
        let parallel = hasWork ? sqrt(aggregateSessions / 18).clamped(to: 0...1) : 0
        let tempo = hasWork
            ? (0.45 + score * 1.35 + sqrt(aggregateOneMinuteTps / 90_000) * 0.7)
                .clamped(to: 0.45...2.5)
            : 0.2
        let travelMs = hasWork
            ? ((3.1 - tpsIntensity * 1.8 - sessionIntensity * 0.35) * 1_000)
                .clamped(to: 800...3_100)
            : 4_800
        let activity = hasWork ? (score * 0.72 + parallel * 0.28).clamped(to: 0...1) : 0
        let queueDepth = constrained
            ? (0.24 + pressure * 0.76).clamped(to: 0.24...1)
            : (max(0, score - 0.68) * 0.7).clamped(to: 0...0.25)
        let state = constrained ? "constrained" : score >= 0.45 ? "heavy" : score >= 0.18 ? "active" : "quiet"

        let fallbackVisual = LoadVisualState(
            state: state,
            label: LoadStatePalette.label(for: state),
            score: score,
            constrained: constrained,
            activity: activity,
            parallel: parallel,
            tempo: tempo,
            travelMs: travelMs,
            clusterCount: hasWork ? max(1, min(4, Int((1 + parallel * 3).rounded()))) : 0,
            taskDensity: hasWork
                ? (0.16 + activity * 0.68 + parallel * 0.16).clamped(to: 0.16...1)
                : 0,
            pressure: pressure,
            queueDepth: queueDepth,
            heat: (pressure * 0.9 + activity * 0.12).clamped(to: 0...1)
        )
        visual = fleet?.loadVisualState ?? fallbackVisual
        oneMinuteTps = aggregateOneMinuteTps
        fiveMinuteTps = aggregateFiveMinuteTps
        activeSessions = aggregateSessions
        cpuPercent = cpu
        cpuReportedNodeCount = Int(
            fleet?.cpuReportedMachineCount ?? status.codex.cpuReportedMachineCount ?? 0
        )
        totalNodeCount = max(
            status.machines.count,
            Int(fleet?.machineCount ?? status.codex.machineCount)
        )
        liveNodeCount = reportedLiveCount
        workingNodeCount = workingCount
        nodes = Self.visualNodes(status.machines)
    }

    private static func visualNodes(_ machines: [MachineStatus]) -> [FleetLoadNode] {
        machines
            .sorted {
                let leftRank = statusRank($0.status)
                let rightRank = statusRank($1.status)
                if leftRank != rightRank { return leftRank < rightRank }
                let nameOrder = $0.machineName.localizedCaseInsensitiveCompare($1.machineName)
                if nameOrder != .orderedSame { return nameOrder == .orderedAscending }
                return $0.machineId < $1.machineId
            }
            .prefix(6)
            .map { machine in
                let tps = max(0, machine.oneMinute.tps)
                let sessions = max(0, machine.activeSessions)
                let tpsIntensity = sqrt(tps / 60_000).clamped(to: 0...1)
                let sessionIntensity = (sessions / 8).clamped(to: 0...1)
                let hasWork = machine.status == "live" && (tps > 0 || sessions > 0)
                return FleetLoadNode(
                    id: machine.machineId,
                    name: machine.machineName,
                    platform: machine.platform,
                    status: machine.status,
                    tps: tps,
                    sessions: sessions,
                    cpuPercent: machine.cpuPercent,
                    intensity: hasWork
                        ? (tpsIntensity * 0.75 + sessionIntensity * 0.25).clamped(to: 0...1)
                        : 0,
                    travelMs: hasWork
                        ? (3_200 - tpsIntensity * 2_400).clamped(to: 800...3_200)
                        : 4_800,
                    petState: machine.pet?.state,
                    harnesses: machine.harnesses
                )
            }
    }

    private static func statusRank(_ status: String) -> Int {
        switch status {
        case "live": 0
        case "stale": 1
        case "error": 2
        default: 3
        }
    }
}

struct LaunchOverrides: Equatable, Sendable {
    var forceDemoMode: Bool? = nil
    var theme: CockpitThemeID? = nil
    var vibeSkin: VibeSkin? = nil
    var initialTab: AppTabSection? = nil
    var displayMode: DisplayMode? = nil
    var displayScope: DisplayScope? = nil
    var matrixMode: MatrixViewMode? = nil
    var machineID: String? = nil
    var disableAnimations: Bool = false

    static func from(arguments: [String] = ProcessInfo.processInfo.arguments) -> LaunchOverrides {
        var result = LaunchOverrides()
        func value(after flag: String) -> String? {
            guard let index = arguments.firstIndex(of: flag),
                  arguments.index(after: index) < arguments.endIndex else {
                return nil
            }
            return arguments[arguments.index(after: index)]
        }
        if let rawDemo = value(after: "-OPLDemoMode") {
            result.forceDemoMode = rawDemo == "1" || rawDemo.lowercased() == "true"
        }
        if let rawTheme = value(after: "-OPLTheme") {
            result.theme = CockpitThemeID(rawValue: rawTheme.lowercased())
        }
        if let rawSkin = value(after: "-OPLVibeSkin") {
            result.vibeSkin = VibeSkin(rawValue: rawSkin.lowercased())
        }
        if let rawTab = value(after: "-OPLTab") {
            result.initialTab = AppTabSection(rawValue: rawTab.lowercased())
        }
        if let rawDisplay = value(after: "-OPLDisplayMode") {
            result.displayMode = DisplayMode.fromStored(rawDisplay)
        }
        if let rawScope = value(after: "-OPLDisplayScope") {
            result.displayScope = DisplayScope(rawValue: rawScope.lowercased())
        }
        if let rawMatrix = value(after: "-OPLMatrixMode") {
            result.matrixMode = MatrixViewMode(rawValue: rawMatrix.lowercased())
        }
        if let rawMachine = value(after: "-OPLMachine") {
            result.machineID = rawMachine
        }
        if let rawAnim = value(after: "-OPLDisableAnimations") {
            result.disableAnimations = rawAnim == "1" || rawAnim.lowercased() == "true"
        }
        return result
    }
}

@MainActor
@Observable
final class OPLFleetCockpitStore {
    private enum Keys {
        static let demoMode = "opl-fleet-cockpit.demo-mode"
        static let serverURL = "opl-fleet-cockpit.server-url"
        static let selectedMachineID = "opl-fleet-cockpit.selected-machine"
        static let selectedSourceID = "opl-fleet-cockpit.selected-source"
        static let displayScope = "opl-fleet-cockpit.display-scope"
        static let themeID = "opl-fleet-cockpit.theme"
        static let vibeSkin = "opl-fleet-cockpit.vibe-skin"
        static let displayMode = "opl-fleet-cockpit.display-mode"
    }

    var status: AmbientStatus
    var connectionState: AppConnectionState = .demo
    var transport: TransportKind = .disconnected
    var lastArrivalAt: Date? = nil
    var serverAddress: String
    var selectedMachineID: String?
    private var preferredDisplayScope: DisplayScope
    var displayMode: DisplayMode = .vibe {
        didSet {
            defaults.set(displayMode.rawValue, forKey: Keys.displayMode)
        }
    }
    var theme: CockpitThemeID {
        didSet {
            defaults.set(theme.rawValue, forKey: Keys.themeID)
        }
    }
    var vibeSkin: VibeSkin {
        didSet {
            defaults.set(vibeSkin.rawValue, forKey: Keys.vibeSkin)
        }
    }
    var matrixViewMode: MatrixViewMode = .auto
    var liveMatrix: MatrixLiveSnapshot = .empty
    var tickerEntries: [TickerEntry] = []
    var discoveredServers: [DiscoveredServer] = []
    var isDiscovering = false
    var loadHistory: [String: [LoadHistoryPoint]] = [:]
    var networkHistory: [NetworkHistoryPoint] = []
    var pendingNavigationTab: AppTabSection? = nil
    let launchOverrides: LaunchOverrides

    private let client = OPLFleetCockpitClient()
    private let defaults: UserDefaults
    private let discovery: DiscoveryService
    private var refreshTask: Task<Void, Never>?
    private var sseTask: Task<Void, Never>?
    private var sseWatchdogTask: Task<Void, Never>?
    private var sseReconnectTask: Task<Void, Never>?
    private var automaticSelectionTask: Task<Void, Never>?
    private var startupReconnectTask: Task<Void, Never>?
    private var activeSceneIDs: Set<UUID> = []
    private var sseSupported = true
    private var sseRetryCount = 0
    private var lastTickerSignature: String = ""
    let liveActivity = LiveActivityController()

    init(
        defaults: UserDefaults = .standard,
        discovery: DiscoveryService? = nil,
        automaticallyConnect: Bool = true,
        launchOverrides: LaunchOverrides = .from()
    ) {
        self.defaults = defaults
        self.discovery = discovery ?? DiscoveryService()
        self.launchOverrides = launchOverrides

        let initialTheme = launchOverrides.theme
            ?? defaults.string(forKey: Keys.themeID).flatMap(CockpitThemeID.init(rawValue:))
            ?? .obsidian
        self.theme = initialTheme
        self.vibeSkin = launchOverrides.vibeSkin
            ?? defaults.string(forKey: Keys.vibeSkin).flatMap(VibeSkin.init(rawValue:))
            ?? initialTheme.defaultVibeSkin
        self.displayMode = launchOverrides.displayMode
            ?? DisplayMode.fromStored(defaults.string(forKey: Keys.displayMode))
            ?? .vibe
        self.matrixViewMode = launchOverrides.matrixMode ?? .auto
        self.pendingNavigationTab = launchOverrides.initialTab

        let persistedDemo = defaults.object(forKey: Keys.demoMode) as? Bool ?? false
        let initialDemo = launchOverrides.forceDemoMode ?? persistedDemo
        serverAddress = defaults.string(forKey: Keys.serverURL) ?? ""
        selectedMachineID = launchOverrides.machineID ?? defaults.string(forKey: Keys.selectedMachineID)
        preferredDisplayScope = launchOverrides.displayScope
            ?? defaults.string(forKey: Keys.displayScope).flatMap(DisplayScope.init(rawValue:))
            ?? .fleet
        status = initialDemo ? DemoFixtures.status() : .unavailable()

        self.discovery.onChange = { [weak self] servers in
            self?.handleDiscoveredServers(servers)
        }
        self.discovery.onError = { [weak self] message in
            guard let self else { return }
            self.isDiscovering = false
            if self.connectionState != .live && self.connectionState != .stale {
                self.connectionState = .error(message)
            }
        }

        if initialDemo {
            useDemoMode()
            if let forcedMachine = launchOverrides.machineID {
                selectedMachineID = forcedMachine
            }
            if let forcedScope = launchOverrides.displayScope {
                preferredDisplayScope = forcedScope
            }
        } else if automaticallyConnect {
            useAutomaticSourceMode()
        } else {
            useLiveMode()
        }
    }

    var selectedMachine: MachineStatus? {
        status.focusedMachine(preferredID: selectedMachineID)
    }

    var isDemoMode: Bool {
        connectionState == .demo
    }

    var isFleet: Bool {
        status.effectiveProvider.isFleet
    }

    var displayScope: DisplayScope {
        get { isFleet ? preferredDisplayScope : .host }
        set {
            preferredDisplayScope = isFleet ? newValue : .host
            defaults.set(preferredDisplayScope.rawValue, forKey: Keys.displayScope)
        }
    }

    var fleetLoadPresentation: FleetLoadPresentation {
        FleetLoadPresentation(status: status)
    }

    var fleetLoadHistory: [LoadHistoryPoint] {
        if let history = status.fleet?.tpsHistory, !history.isEmpty {
            return Array(
                history
                    .compactMap { point in
                        point.atDate.map { LoadHistoryPoint(at: $0, tps: max(0, point.tps)) }
                    }
                    .sorted { $0.at < $1.at }
                    .suffix(LoadHistorySeries.maximumPointCount)
            )
        }
        return LoadHistorySeries.fleetHistory(loadHistory)
    }

    var providerLabel: String {
        isDemoMode ? "DEMO · FLEET COCKPIT" : "\(isFleet ? "GATEWAY" : "AGENT") · \(status.effectiveProvider.name)"
    }

    var availableDisplayModes: [DisplayMode] {
        DisplayMode.allCases
    }

    var displayNetwork: NetworkStatus {
        guard !status.capabilities.networkHistory else { return status.network }
        return NetworkStatus(
            status: status.network.status,
            source: status.network.source,
            downloadMbps: status.network.downloadMbps,
            uploadMbps: status.network.uploadMbps,
            clients: status.network.clients,
            latencyMs: status.network.latencyMs,
            updatedAt: status.network.updatedAt,
            error: status.network.error,
            ageSeconds: status.network.ageSeconds,
            history: networkHistory
        )
    }

    func setTheme(_ nextTheme: CockpitThemeID, syncSkin: Bool = true) {
        theme = nextTheme
        if syncSkin {
            vibeSkin = nextTheme.defaultVibeSkin
        }
    }

    func cycleTheme() {
        setTheme(theme.next(), syncSkin: true)
    }

    func cycleVibeSkin(step: Int = 1) {
        vibeSkin = vibeSkin.next(step: step)
    }

    func useDemoMode() {
        stopLiveStreams()
        discovery.stop()
        isDiscovering = false
        status = DemoFixtures.status()
        liveMatrix = DemoFixtures.matrixLiveSnapshot()
        networkHistory = []
        loadHistory = Dictionary(uniqueKeysWithValues: status.machines.map { machine in
            let points = (0..<60).map { index in
                let elapsed = Double(59 - index)
                let phase = Double(index) / 6 + Double(machine.machineId.hashValue % 11)
                return LoadHistoryPoint(
                    at: .now.addingTimeInterval(-elapsed * 30),
                    tps: max(0, machine.fiveMinutes.tps + sin(phase) * max(400, machine.oneMinute.tps * 0.14))
                )
            }
            return (machine.machineId, points)
        })
        connectionState = .demo
        transport = .demo
        lastArrivalAt = .now
        appendDemoTicker()
        persistSelection()
        defaults.set(true, forKey: Keys.demoMode)
        SharedSnapshotStore.saveSourceURL(nil)
        SharedSnapshotStore.save(status, focusedMachineID: selectedMachine?.machineId)
    }

    func useLiveMode() {
        stopLiveStreams()
        discovery.stop()
        isDiscovering = false
        if status.demo {
            status = .unavailable()
            liveMatrix = .empty
            loadHistory = [:]
            networkHistory = []
            tickerEntries = []
        }
        connectionState = .disconnected
        transport = .disconnected
        sseSupported = true
        sseRetryCount = 0
        defaults.set(false, forKey: Keys.demoMode)
    }

    func useAutomaticSourceMode() {
        useLiveMode()
        beginDiscovery()

        guard OPLFleetCockpitClient.normalizedServerURL(serverAddress) != nil else { return }
        startupReconnectTask = Task { [weak self] in
            await self?.reconnectSavedSourceWhileDiscovering()
        }
    }

    func connect() async {
        useLiveMode()
        guard let serverURL = OPLFleetCockpitClient.normalizedServerURL(serverAddress) else {
            connectionState = .error(OPLFleetCockpitClientError.invalidServerURL.localizedDescription)
            return
        }
        connectionState = .loading
        defaults.set(serverAddress, forKey: Keys.serverURL)
        do {
            try await fetch(serverURL)
            startLiveStream(serverURL)
        } catch {
            connectionState = .error(error.localizedDescription)
        }
    }

    func refresh() async {
        guard !isDemoMode,
              let serverURL = OPLFleetCockpitClient.normalizedServerURL(serverAddress) else {
            return
        }
        do {
            try await fetch(serverURL)
            if sseSupported, sseTask == nil {
                startSSE(serverURL)
            }
        } catch {
            connectionState = .stale
        }
    }

    func startDiscovery() {
        useLiveMode()
        beginDiscovery()
    }

    private func beginDiscovery() {
        isDiscovering = true
        discoveredServers = []
        connectionState = .loading
        discovery.start()
    }

    func choose(_ server: DiscoveredServer) {
        startupReconnectTask?.cancel()
        automaticSelectionTask?.cancel()
        discovery.stop()
        isDiscovering = false
        defaults.set(server.id, forKey: Keys.selectedSourceID)
        serverAddress = server.url.absoluteString
        Task { await connect() }
    }

    func selectMachine(_ id: String?) {
        selectedMachineID = id
        if id != nil, isFleet {
            displayScope = .host
        }
        persistSelection()
        SharedSnapshotStore.save(status, focusedMachineID: selectedMachine?.machineId)
    }

    func sceneActivated(id: UUID) {
        let wasInactive = activeSceneIDs.isEmpty
        activeSceneIDs.insert(id)
        if wasInactive {
            scenePhaseChanged(isActive: true)
        }
    }

    func sceneDeactivated(id: UUID) {
        activeSceneIDs.remove(id)
        if activeSceneIDs.isEmpty {
            scenePhaseChanged(isActive: false)
        }
    }

    func scenePhaseChanged(isActive: Bool) {
        if !isActive {
            stopLiveStreams()
        } else if !isDemoMode,
                  let serverURL = OPLFleetCockpitClient.normalizedServerURL(serverAddress) {
            startLiveStream(serverURL)
        } else if !isDemoMode, !isDiscovering {
            startDiscovery()
        }
        if isActive {
            consumePendingRoute()
            liveActivity.refreshState()
        }
    }

    private func stopLiveStreams() {
        refreshTask?.cancel()
        refreshTask = nil
        sseTask?.cancel()
        sseTask = nil
        sseWatchdogTask?.cancel()
        sseWatchdogTask = nil
        sseReconnectTask?.cancel()
        sseReconnectTask = nil
        automaticSelectionTask?.cancel()
        startupReconnectTask?.cancel()
    }

    private func startLiveStream(_ serverURL: URL) {
        sseSupported = status.capabilities.eventsStream ?? true
        if sseSupported {
            startSSE(serverURL)
            scheduleRefresh(serverURL, initialDelaySeconds: 0.45)
        } else {
            scheduleRefresh(serverURL, initialDelaySeconds: 0.1)
        }
    }

    private func startSSE(_ serverURL: URL) {
        sseTask?.cancel()
        sseReconnectTask?.cancel()
        armWatchdog(serverURL: serverURL)

        sseTask = Task { [weak self] in
            guard let self else { return }
            do {
                for try await event in self.client.streamEvents(from: serverURL) {
                    guard !Task.isCancelled else { return }
                    self.armWatchdog(serverURL: serverURL)
                    switch event {
                    case .connected:
                        self.sseRetryCount = 0
                        self.transport = .sse
                        self.refreshTask?.cancel()
                        self.refreshTask = nil
                    case .status(let snapshot):
                        self.applyStatusSnapshot(snapshot, sourceURL: serverURL, transport: .sse)
                    case .matrix(let matrix):
                        self.liveMatrix = matrix
                        self.lastArrivalAt = .now
                    case .ping:
                        self.transport = .sse
                    }
                }
                if !Task.isCancelled {
                    self.handleSSEDisconnect(serverURL: serverURL, error: nil)
                }
            } catch is CancellationError {
                return
            } catch let error as OPLFleetCockpitClientError {
                if case .sseUnsupported = error {
                    self.sseSupported = false
                    self.sseWatchdogTask?.cancel()
                    self.sseTask = nil
                    self.transport = .poll
                    self.scheduleRefresh(serverURL, initialDelaySeconds: 0.1)
                    return
                }
                self.handleSSEDisconnect(serverURL: serverURL, error: error)
            } catch {
                self.handleSSEDisconnect(serverURL: serverURL, error: error)
            }
        }
    }

    private func armWatchdog(serverURL: URL) {
        sseWatchdogTask?.cancel()
        sseWatchdogTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(40))
            guard !Task.isCancelled, let self else { return }
            self.handleSSEDisconnect(serverURL: serverURL, error: OPLFleetCockpitClientError.sseWatchdogTimeout)
        }
    }

    private func handleSSEDisconnect(serverURL: URL, error: Error?) {
        sseWatchdogTask?.cancel()
        sseWatchdogTask = nil
        sseTask?.cancel()
        sseTask = nil
        guard !isDemoMode else { return }

        transport = .poll
        if let lastArrivalAt, Date.now.timeIntervalSince(lastArrivalAt) <= 5 {
            connectionState = .live
        } else if !status.machines.isEmpty {
            connectionState = .stale
        } else if let error {
            connectionState = .error(error.localizedDescription)
        }

        scheduleRefresh(serverURL, initialDelaySeconds: 0.25)

        guard sseSupported, sseReconnectTask == nil else { return }
        let delaySeconds = sseRetryCount == 0 ? 5 : 12
        sseRetryCount += 1
        sseReconnectTask = Task { [weak self] in
            try? await Task.sleep(for: .seconds(delaySeconds))
            guard !Task.isCancelled, let self, !self.isDemoMode, self.sseSupported else { return }
            self.sseReconnectTask = nil
            self.startSSE(serverURL)
        }
    }

    private func fetch(_ serverURL: URL) async throws {
        let fetched = try await client.fetchStatus(from: serverURL)
        applyStatusSnapshot(fetched, sourceURL: serverURL, transport: sseTask != nil ? .sse : .poll)
        if fetched.capabilities.matrixLiveStream ?? true {
            if let matrix = await client.fetchMatrixLive(from: serverURL) {
                liveMatrix = matrix
            }
        }
    }

    private func applyStatusSnapshot(_ fetched: AmbientStatus, sourceURL: URL, transport nextTransport: TransportKind) {
        let previous = status
        status = fetched
        recordHistory(fetched)
        recordTickerDiff(previous: previous, current: fetched)
        if let selectedMachineID,
           !fetched.machines.contains(where: { $0.machineId == selectedMachineID }) {
            self.selectedMachineID = nil
        }
        connectionState = fetched.overallStatus == "live" ? .live : .stale
        transport = nextTransport
        lastArrivalAt = .now
        persistSelection()
        SharedSnapshotStore.save(fetched, focusedMachineID: selectedMachine?.machineId)
        SharedSnapshotStore.saveSourceURL(sourceURL)
        if let selectedMachine {
            Task { await liveActivity.update(status: fetched, machine: selectedMachine) }
        }
    }

    private func scheduleRefresh(_ serverURL: URL, initialDelaySeconds: Double = 3) {
        refreshTask?.cancel()
        refreshTask = Task { [weak self] in
            if initialDelaySeconds > 0 {
                try? await Task.sleep(for: .seconds(initialDelaySeconds))
            }
            while !Task.isCancelled {
                guard let self else { return }
                if self.sseTask != nil && self.transport == .sse {
                    return
                }
                do {
                    try await self.fetch(serverURL)
                } catch {
                    self.connectionState = .stale
                }
                let active = (self.status.fleet?.oneMinuteTps ?? self.status.codex.oneMinuteTps) > 0
                try? await Task.sleep(for: .seconds(active ? 2.5 : 4.0))
            }
        }
    }

    private func handleDiscoveredServers(_ servers: [DiscoveredServer]) {
        discoveredServers = servers
        guard isDiscovering, !servers.isEmpty else { return }

        let preferredID = defaults.string(forKey: Keys.selectedSourceID)
        if let preferredID,
           let preferred = servers.first(where: { $0.id == preferredID }) {
            choose(preferred)
            return
        }

        automaticSelectionTask?.cancel()
        automaticSelectionTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(800))
            guard !Task.isCancelled, let self, self.isDiscovering else { return }
            if let source = SourceSelectionPolicy.automaticSource(
                from: self.discoveredServers,
                preferredID: preferredID
            ) {
                self.choose(source)
            }
        }
    }

    private func persistSelection() {
        defaults.set(selectedMachineID, forKey: Keys.selectedMachineID)
    }

    private func reconnectSavedSourceWhileDiscovering() async {
        guard let serverURL = OPLFleetCockpitClient.normalizedServerURL(serverAddress) else { return }
        do {
            try Task.checkCancellation()
            try await fetch(serverURL)
            try Task.checkCancellation()
            startLiveStream(serverURL)
        } catch is CancellationError {
            return
        } catch {
            guard !Task.isCancelled, discoveredServers.isEmpty else { return }
            connectionState = .error(error.localizedDescription)
        }
    }

    private func recordHistory(_ snapshot: AmbientStatus) {
        let now = snapshot.generatedDate ?? .now
        let cutoff = now.addingTimeInterval(-LoadHistorySeries.window)
        for machine in snapshot.machines {
            loadHistory[machine.machineId] = LoadHistorySeries.merged(
                existing: loadHistory[machine.machineId, default: []],
                server: machine.tpsHistory,
                sampleAt: machine.generatedDate ?? now,
                tps: machine.oneMinute.tps
            )
        }
        guard
            !snapshot.capabilities.networkHistory,
            let download = snapshot.network.downloadMbps,
            let upload = snapshot.network.uploadMbps
        else { return }
        let sampledAt = snapshot.network.updatedAt
            .flatMap(AmbientISO8601.date(from:)) ?? now
        if networkHistory.last?.atDate.map({ sampledAt.timeIntervalSince($0) >= 1 }) ?? true {
            networkHistory.append(
                NetworkHistoryPoint(
                    at: AmbientISO8601.string(from: sampledAt),
                    downloadMbps: download,
                    uploadMbps: upload
                )
            )
        }
        networkHistory = Array(
            networkHistory
                .filter { ($0.atDate ?? .distantPast) >= cutoff }
                .suffix(360)
        )
    }

    private func recordTickerDiff(previous: AmbientStatus, current: AmbientStatus) {
        if let waiting = current.waitingMachine {
            let sig = "wait:\(waiting.machineId)"
            if sig != lastTickerSignature {
                lastTickerSignature = sig
                appendTicker(id: sig, text: "\(waiting.machineName.uppercased()) NEEDS INPUT", tone: "warn")
                return
            }
        }
        if let constrained = current.machines.first(where: { $0.status == "live" && $0.loadVisualState.state == "constrained" }) {
            let sig = "cpu:\(constrained.machineId):\(Int((constrained.cpuPercent ?? 0).rounded()))"
            if sig != lastTickerSignature {
                lastTickerSignature = sig
                appendTicker(
                    id: sig,
                    text: "\(constrained.machineName.uppercased()) CPU \(MetricFormat.percent(constrained.cpuPercent)) · \(MetricFormat.tps(constrained.oneMinute.tps)) TPS",
                    tone: "danger"
                )
                return
            }
        }
        let delta = current.codex.oneMinuteTps - previous.codex.oneMinuteTps
        if abs(delta) >= 500 || tickerEntries.isEmpty {
            let tpsText = MetricFormat.tps(current.codex.oneMinuteTps)
            let text = "\(Int(current.codex.liveMachineCount))/\(Int(current.codex.machineCount)) NODES · \(tpsText) TOK/S · \(Int(current.codex.cachePercent.rounded()))% CACHE"
            let sig = "tps:\(tpsText)"
            if sig != lastTickerSignature {
                lastTickerSignature = sig
                appendTicker(id: sig, text: text, tone: "primary")
            }
        }
    }

    private func appendDemoTicker() {
        tickerEntries = [
            TickerEntry(
                id: "demo-1",
                text: "3/4 NODES ONLINE · 100,840 TOK/S · 83% CACHE",
                tone: "primary",
                timestamp: .now
            ),
            TickerEntry(
                id: "demo-2",
                text: "STUDIO CONSTRAINED 94% CPU · AGY + CDX + BEE",
                tone: "warn",
                timestamp: .now.addingTimeInterval(-6)
            ),
        ]
    }

    private func appendTicker(id: String, text: String, tone: String) {
        let entry = TickerEntry(id: id, text: text, tone: tone, timestamp: .now)
        tickerEntries = ([entry] + tickerEntries).prefix(8).map { $0 }
    }

    private func consumePendingRoute() {
        guard let defaults = UserDefaults(suiteName: SharedSnapshotStore.appGroup),
              defaults.string(forKey: "pending-route") == "load" else {
            return
        }
        defaults.removeObject(forKey: "pending-route")
        displayMode = .vibe
    }
}
