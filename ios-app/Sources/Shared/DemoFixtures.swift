import Foundation

enum DemoFixtures {
    static let ledgerOwlV2Hash = "f9fb297e6e22c1b655c88e490b8e9bc268730df5e67fd810f6fc53782786ffe6"
    static let xunxunV3Hash = "b3616ca0e3af1f991e3d0b98a0c9ec4feea71547ab4c40f0474094de3be0680c"

    static func status(now: Date = .now) -> AmbientStatus {
        let machines = [
            machine(
                id: "studio",
                name: "Studio",
                platform: "macOS",
                tps: 56_840,
                fiveMinuteTps: 48_120,
                sessions: 11,
                cpu: 94,
                memory: 68,
                cache: 87,
                downloadMbps: 420.5,
                uploadMbps: 62.4,
                state: .constrained,
                now: now,
                pet: PetStatus(
                    id: "ledger-owl",
                    displayName: "Ledger Owl",
                    spriteVersionNumber: 2,
                    assetHash: ledgerOwlV2Hash,
                    state: "running",
                    stateSince: timestamp(now.addingTimeInterval(-76)),
                    assetUrl: "/pets/ledger-owl/spritesheet-v2.webp"
                ),
                harnesses: [
                    "antigravity": HarnessMetrics(tps: 32_100, requests: 10, activeSessions: 5),
                    "codex": HarnessMetrics(tps: 24_740, requests: 8, activeSessions: 4),
                    "cromma_bees": HarnessMetrics(tps: 0, requests: 0, activeSessions: 2),
                ]
            ),
            machine(
                id: "workstation",
                name: "Workstation",
                platform: "Windows",
                tps: 34_760,
                fiveMinuteTps: 29_400,
                sessions: 7,
                cpu: 71,
                memory: 54,
                cache: 81,
                downloadMbps: 298.2,
                uploadMbps: 41.8,
                state: .heavy,
                now: now,
                pet: PetStatus(
                    id: "xunxun",
                    displayName: "循循",
                    spriteVersionNumber: 2,
                    assetHash: xunxunV3Hash,
                    state: "review",
                    stateSince: timestamp(now.addingTimeInterval(-32)),
                    assetUrl: "/pets/xunxun/puppet-atlas.webp"
                ),
                harnesses: [
                    "codex": HarnessMetrics(tps: 22_400, requests: 9, activeSessions: 4),
                    "claude": HarnessMetrics(tps: 12_360, requests: 5, activeSessions: 3),
                ]
            ),
            machine(
                id: "notebook",
                name: "Notebook",
                platform: "macOS",
                tps: 9_240,
                fiveMinuteTps: 7_980,
                sessions: 3,
                cpu: nil,
                memory: nil,
                cache: 74,
                downloadMbps: 123.9,
                uploadMbps: 22.2,
                state: .active,
                now: now.addingTimeInterval(-18),
                harnesses: [
                    "gemini": HarnessMetrics(tps: 9_240, requests: 6, activeSessions: 3),
                ]
            ),
            machine(
                id: "lab-mini",
                name: "Lab Mini",
                platform: "Linux",
                tps: 0,
                fiveMinuteTps: 820,
                sessions: 0,
                cpu: 19,
                memory: 31,
                cache: 68,
                downloadMbps: 14.0,
                uploadMbps: 3.1,
                state: .quiet,
                status: "stale",
                now: now.addingTimeInterval(-124)
            ),
        ]

        let aggregateHarnesses: [String: HarnessMetrics] = [
            "codex": HarnessMetrics(tps: 47_140, requests: 17, activeSessions: 8),
            "antigravity": HarnessMetrics(tps: 32_100, requests: 10, activeSessions: 5),
            "claude": HarnessMetrics(tps: 12_360, requests: 5, activeSessions: 3),
            "gemini": HarnessMetrics(tps: 9_240, requests: 6, activeSessions: 3),
            "cromma_bees": HarnessMetrics(tps: 0, requests: 0, activeSessions: 2),
        ]

        let fleetHistory = (0..<60).map { index in
            let elapsed = Double(59 - index)
            let phase = Double(index) / 5.4
            let value = max(8_000, 86_320 + sin(phase) * 14_200 + cos(phase * 1.9) * 6_400)
            return MachineTPSHistoryPoint(
                at: timestamp(now.addingTimeInterval(-elapsed * 30)),
                tps: value
            )
        }

        let fleetVisual = LoadVisualState(
            state: "heavy",
            label: "HEAVY",
            score: 0.72,
            constrained: false,
            activity: 0.78,
            parallel: 0.64,
            tempo: 1.82,
            travelMs: 1_280,
            clusterCount: 3,
            taskDensity: 0.82,
            pressure: 0.14,
            queueDepth: 0.08,
            heat: 0.22
        )

        let hourlyTokens = demoHourlyTokens(now: now, timeZoneIdentifier: "Asia/Shanghai")

        return AmbientStatus(
            schemaVersion: 1,
            productName: "OPL Fleet Cockpit · Ambient Ops",
            serverVersion: "demo",
            instanceId: "opl-fleet-cockpit-demo",
            generatedAt: timestamp(now),
            demo: true,
            site: SiteStatus(name: "OPL Fleet Cockpit Demo", timeZone: "Asia/Shanghai"),
            overallStatus: "live",
            provider: StatusProvider(
                kind: "gateway",
                scope: "fleet",
                id: "opl-fleet-cockpit-demo",
                name: "OPL Fleet Cockpit Demo",
                productName: "OPL Fleet Telemetry Gateway"
            ),
            capabilities: ServerCapabilities(
                loadVisualState: true,
                networkHistory: true,
                machineHistory: true,
                pets: true,
                liveActivityPush: false,
                network: true,
                persistentHistory: true,
                webDisplay: true,
                fleetHistory: true,
                hostNetwork: true,
                eventsStream: true,
                matrixLiveStream: true,
                dailyTelemetry: true,
                harnesses: true
            ),
            network: NetworkStatus(
                status: "live",
                source: "demo",
                downloadMbps: 842.6,
                uploadMbps: 126.4,
                clients: 63,
                latencyMs: 8,
                updatedAt: timestamp(now),
                error: nil,
                ageSeconds: 0,
                history: networkHistory(now: now)
            ),
            codex: CodexStatus(
                status: "live",
                oneMinuteTps: 100_840,
                fiveMinuteTps: 86_320,
                cachePercent: 83,
                activeSessions: 21,
                cpuPercent: 83,
                cpuReportedMachineCount: 3,
                memoryPercent: 51,
                memoryReportedMachineCount: 3,
                machineCount: 4,
                liveMachineCount: 3,
                staleMachineCount: 1,
                oneMinuteRequests: 38,
                oneMinuteInputTokens: 968_000,
                oneMinuteOutputTokens: 181_500,
                oneMinuteCachedInputTokens: 726_000,
                oneMinuteReasoningOutputTokens: 42_350,
                harnesses: aggregateHarnesses
            ),
            fleet: FleetStatus(
                status: "live",
                oneMinuteTps: 100_840,
                fiveMinuteTps: 86_320,
                cachePercent: 83,
                activeSessions: 21,
                cpuPercent: 83,
                cpuReportedMachineCount: 3,
                memoryPercent: 51,
                memoryReportedMachineCount: 3,
                machineCount: 4,
                liveMachineCount: 3,
                staleMachineCount: 1,
                workingMachineCount: 3,
                tpsHistory: fleetHistory,
                loadVisualState: fleetVisual,
                oneMinuteRequests: 38,
                oneMinuteInputTokens: 968_000,
                oneMinuteOutputTokens: 181_500,
                oneMinuteCachedInputTokens: 726_000,
                oneMinuteReasoningOutputTokens: 42_350,
                harnesses: aggregateHarnesses
            ),
            daily: DailyTelemetry(
                date: dayString(now: now, timeZoneIdentifier: "Asia/Shanghai"),
                totalTokens: 18_420_000,
                cachedTokens: 13_980_000,
                reasoningTokens: 1_140_000,
                totalRequests: 486,
                peakOneMinuteTps: 112_400,
                peakAt: timestamp(now.addingTimeInterval(-1_800)),
                cacheSavingsPercent: 83,
                currentStreakSeconds: 5_400,
                longestStreakSeconds: 9_600,
                activeSeconds: 14_400,
                lastActiveAt: timestamp(now),
                hourlyTokens: hourlyTokens
            ),
            machines: machines
        )
    }

    static func matrixLiveSnapshot(now: Date = .now) -> MatrixLiveSnapshot {
        MatrixLiveSnapshot(
            enabled: true,
            updatedAt: timestamp(now),
            panes: [
                MatrixLivePane(
                    key: "studio::cli-01",
                    machineId: "studio",
                    machineName: "Studio",
                    paneId: "cli-01",
                    executedOn: "Studio",
                    routeChannel: "local",
                    originCarrier: "antigravity",
                    taskCategory: "build",
                    commandSummary: "xcodebuild test -scheme OPLFleetCockpit",
                    lifecycle: "running",
                    status: "running",
                    startedAt: timestamp(now.addingTimeInterval(-42)),
                    durationMs: 42_000,
                    peakRssMb: 412,
                    lineCount: 4,
                    lines: [
                        MatrixLogLine(text: "$ xcodebuild -scheme OPLFleetCockpit -destination 'iOS 27.2' test", tone: "dim"),
                        MatrixLogLine(text: "Compiling PetPuppetMath.swift + MatrixCockpitView.swift...", tone: "secondary"),
                        MatrixLogLine(text: "Test Suite 'OPLFleetCockpitTests' passed 28 tests in 1.42s.", tone: "primary"),
                        MatrixLogLine(text: "Streaming telemetry frames via /api/v1/events (SSE)", tone: "normal"),
                    ]
                ),
                MatrixLivePane(
                    key: "workstation::cli-02",
                    machineId: "workstation",
                    machineName: "Workstation",
                    paneId: "cli-02",
                    executedOn: "Workstation",
                    routeChannel: "fleet",
                    originCarrier: "codex",
                    taskCategory: "review",
                    commandSummary: "codex review --uncommitted server/public-status.mjs",
                    lifecycle: "running",
                    status: "running",
                    startedAt: timestamp(now.addingTimeInterval(-19)),
                    durationMs: 19_000,
                    peakRssMb: 286,
                    lineCount: 4,
                    lines: [
                        MatrixLogLine(text: "$ codex review --uncommitted server/public-status.mjs", tone: "dim"),
                        MatrixLogLine(text: "Checking SSE heartbeat & matrixLiveStore redaction rules...", tone: "secondary"),
                        MatrixLogLine(text: "Verified allowlisted aggregate fields only · zero prompt leakage", tone: "primary"),
                        MatrixLogLine(text: "Awaiting final operator diff sign-off", tone: "warn"),
                    ]
                ),
            ]
        )
    }

    private enum DemoLoadState {
        case quiet
        case active
        case heavy
        case constrained

        var visual: LoadVisualState {
            switch self {
            case .quiet:
                LoadVisualState(
                    state: "quiet", label: "QUIET", score: 0.04, constrained: false,
                    activity: 0, parallel: 0, tempo: 0.2, travelMs: 4_800,
                    clusterCount: 0, taskDensity: 0, pressure: 0, queueDepth: 0, heat: 0
                )
            case .active:
                LoadVisualState(
                    state: "active", label: "ACTIVE", score: 0.34, constrained: false,
                    activity: 0.42, parallel: 0.38, tempo: 1.02, travelMs: 2_120,
                    clusterCount: 2, taskDensity: 0.51, pressure: 0, queueDepth: 0, heat: 0.05
                )
            case .heavy:
                LoadVisualState(
                    state: "heavy", label: "HEAVY", score: 0.72, constrained: false,
                    activity: 0.78, parallel: 0.64, tempo: 1.82, travelMs: 1_280,
                    clusterCount: 3, taskDensity: 0.82, pressure: 0.09, queueDepth: 0.08, heat: 0.18
                )
            case .constrained:
                LoadVisualState(
                    state: "constrained", label: "CONSTRAINED", score: 0.91, constrained: true,
                    activity: 0.93, parallel: 0.82, tempo: 2.32, travelMs: 860,
                    clusterCount: 4, taskDensity: 0.97, pressure: 0.81, queueDepth: 0.86, heat: 0.91
                )
            }
        }
    }

    private static func machine(
        id: String,
        name: String,
        platform: String,
        tps: Double,
        fiveMinuteTps: Double,
        sessions: Double,
        cpu: Double?,
        memory: Double?,
        cache: Double,
        downloadMbps: Double,
        uploadMbps: Double,
        state: DemoLoadState,
        status: String = "live",
        now: Date,
        pet: PetStatus? = nil,
        harnesses: [String: HarnessMetrics]? = nil
    ) -> MachineStatus {
        let history = (0..<48).map { index in
            let elapsed = Double(47 - index)
            let phase = Double(index) / 5.5 + Double(abs(id.hashValue) % 11)
            return MachineTPSHistoryPoint(
                at: timestamp(now.addingTimeInterval(-elapsed * 30)),
                tps: max(0, fiveMinuteTps + sin(phase) * max(400, tps * 0.14))
            )
        }
        return MachineStatus(
            machineId: id,
            machineName: name,
            platform: platform,
            generatedAt: timestamp(now),
            receivedAt: timestamp(now),
            reportedStatus: "live",
            error: nil,
            oneMinute: TokenWindow(
                tps: tps,
                inputTokens: tps * 9.6,
                outputTokens: tps * 1.8,
                cachedInputTokens: tps * 7.2,
                reasoningOutputTokens: tps * 0.42,
                requests: max(0, sessions * 2),
                cachePercent: cache
            ),
            fiveMinutes: TokenWindow(
                tps: fiveMinuteTps,
                inputTokens: nil,
                outputTokens: nil,
                cachedInputTokens: nil,
                reasoningOutputTokens: nil,
                requests: nil,
                cachePercent: cache
            ),
            tpsHistory: history,
            activeSessions: sessions,
            cpuPercent: cpu,
            memoryPercent: memory,
            pet: pet,
            status: status,
            ageSeconds: status == "stale" ? 124 : 0,
            cachePercent: cache,
            loadVisualState: state.visual,
            harnesses: harnesses,
            network: MachineNetworkSample(
                downloadMbps: downloadMbps,
                uploadMbps: uploadMbps,
                sampledAt: timestamp(now)
            )
        )
    }

    private static func networkHistory(now: Date) -> [NetworkHistoryPoint] {
        (0..<60).map { index in
            let elapsed = Double(59 - index)
            let phase = Double(index) / 5.8
            return NetworkHistoryPoint(
                at: timestamp(now.addingTimeInterval(-elapsed * 30)),
                downloadMbps: 690 + sin(phase) * 145 + sin(phase * 2.31) * 52,
                uploadMbps: 108 + cos(phase * 0.82) * 22 + sin(phase * 1.77) * 9
            )
        }
    }

    private static func demoHourlyTokens(now: Date, timeZoneIdentifier: String) -> [Double] {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: timeZoneIdentifier) ?? .current
        let currentHour = calendar.component(.hour, from: now)
        return (0..<24).map { hour in
            if hour > currentHour { return 0 }
            let workdayBoost = (9...22).contains(hour) ? 1.0 : 0.28
            let wave = 0.45 + 0.55 * abs(sin(Double(hour + 1) * 0.72))
            return Double(Int((1_250_000.0 * workdayBoost * wave).rounded()))
        }
    }

    private static func dayString(now: Date, timeZoneIdentifier: String) -> String {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.timeZone = TimeZone(identifier: timeZoneIdentifier) ?? .current
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: now)
    }

    private static func timestamp(_ date: Date) -> String {
        AmbientISO8601.string(from: date)
    }
}
