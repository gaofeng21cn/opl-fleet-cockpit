import SwiftUI

struct ChronoHourlyBucket: Identifiable, Equatable, Sendable {
    let hour: Int
    let tokens: Double
    let level: Double
    let isPeak: Bool
    let isCurrent: Bool

    var id: Int { hour }
}

enum ChronoHelper {
    static func buildHourlyStripBuckets(hourlyTokens: [Double]?, currentHour: Int) -> [ChronoHourlyBucket] {
        let counts = (0..<24).map { hour -> Double in
            guard let hourlyTokens, hour < hourlyTokens.count else { return 0 }
            return max(0, hourlyTokens[hour])
        }
        let peakTokens = counts.max() ?? 0
        let safeCurrent = (0..<24).contains(currentHour) ? currentHour : -1
        return counts.enumerated().map { hour, tokens in
            let level = (peakTokens > 0 && tokens > 0) ? max(0.14, tokens / peakTokens) : 0
            return ChronoHourlyBucket(
                hour: hour,
                tokens: tokens,
                level: level,
                isPeak: peakTokens > 0 && tokens == peakTokens,
                isCurrent: hour == safeCurrent
            )
        }
    }

    static func formatPeakClock(iso: String?, timeZoneIdentifier: String) -> String? {
        guard let iso, let date = AmbientISO8601.date(from: iso) else { return nil }
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_GB")
        formatter.dateFormat = "HH:mm"
        formatter.timeZone = TimeZone(identifier: timeZoneIdentifier) ?? TimeZone(identifier: "Asia/Shanghai")
        return formatter.string(from: date)
    }

    static func components(at date: Date, timeZoneIdentifier: String) -> (hm: String, sec: String, hour: Int, dateLabel: String) {
        let tz = TimeZone(identifier: timeZoneIdentifier) ?? TimeZone(identifier: "Asia/Shanghai") ?? .current
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = tz
        let hour = calendar.component(.hour, from: date)
        let minute = calendar.component(.minute, from: date)
        let second = calendar.component(.second, from: date)

        let dateFmt = DateFormatter()
        dateFmt.locale = Locale(identifier: "en_US")
        dateFmt.timeZone = tz
        dateFmt.dateFormat = "EEE, MMM d"

        return (
            hm: String(format: "%02d:%02d", hour, minute),
            sec: String(format: "%02d", second),
            hour: hour,
            dateLabel: dateFmt.string(from: date).uppercased()
        )
    }
}

struct ChronoView: View {
    let status: AmbientStatus
    let fleet: FleetLoadPresentation
    let selectedMachine: MachineStatus?
    let displayScope: DisplayScope
    let isFleet: Bool
    let paused: Bool

    @Environment(\.cockpitTheme) private var palette
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    private var largeCanvas: Bool { horizontalSizeClass == .regular }

    var body: some View {
        let timeZone = status.site.timeZone
        let activeTps = (isFleet && displayScope == .fleet) ? fleet.oneMinuteTps : (selectedMachine?.effectiveTps ?? 0)
        let activeSessions = (isFleet && displayScope == .fleet) ? fleet.activeSessions : (selectedMachine?.effectiveSessions ?? 0)
        let working = activeTps > 0.05 || activeSessions > 0
        let daily = status.daily
        let peakClock = ChronoHelper.formatPeakClock(iso: daily?.peakAt, timeZoneIdentifier: timeZone)

        TimelineView(.periodic(from: .now, by: 1.0)) { timeline in
            let now = paused ? .now : timeline.date
            let parts = ChronoHelper.components(at: now, timeZoneIdentifier: timeZone)

            GeometryReader { proxy in
                let wideGrid = proxy.size.width >= 600 && !dynamicTypeSize.isAccessibilitySize
                ScrollView {
                    VStack(spacing: largeCanvas ? 20 : 14) {
                        HStack(spacing: 10) {
                            Text(parts.dateLabel)
                                .font(.caption.weight(.semibold).monospaced())
                                .foregroundStyle(palette.muted)
                            Spacer(minLength: 8)
                            HStack(spacing: 6) {
                                Circle()
                                    .fill(working ? palette.primary : palette.muted)
                                    .frame(width: 7, height: 7)
                                Text(
                                    working
                                        ? "\(MetricFormat.tps(activeTps)) TPS · ×\(Int(activeSessions.rounded()))"
                                        : "\(fleet.liveNodeCount)/\(fleet.totalNodeCount) STANDBY"
                                )
                                .font(.caption.weight(.bold).monospacedDigit())
                                .foregroundStyle(working ? palette.primary : palette.muted)
                                .lineLimit(1)
                            }
                            .padding(.horizontal, 10)
                            .padding(.vertical, 5)
                            .background(palette.surface)
                            .overlay {
                                Capsule().stroke(working ? palette.primary.opacity(0.35) : palette.line, lineWidth: 1)
                            }
                            .clipShape(Capsule())
                        }

                        // Clock Stage
                        Group {
                            if palette.id == .nothing {
                                DotMatrixClockView(hm: parts.hm, sec: parts.sec, palette: palette, maxWidth: proxy.size.width - 48)
                                    .frame(height: largeCanvas ? 120 : 88)
                            } else {
                                HStack(alignment: .firstTextBaseline, spacing: 6) {
                                    Text(parts.hm)
                                        .font(.system(size: largeCanvas ? 92 : 64, weight: .bold, design: .rounded))
                                        .foregroundStyle(palette.text)
                                        .monospacedDigit()
                                        .minimumScaleFactor(0.55)
                                        .lineLimit(1)
                                    Text(":\(parts.sec)")
                                        .font(.system(size: largeCanvas ? 38 : 26, weight: .semibold, design: .monospaced))
                                        .foregroundStyle(working ? palette.primary : palette.secondary)
                                        .monospacedDigit()
                                }
                            }
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, largeCanvas ? 18 : 10)
                        .background(palette.surface.opacity(0.62))
                        .overlay {
                            RoundedRectangle(cornerRadius: 12)
                                .stroke(working ? palette.primary.opacity(0.28) : palette.line)
                        }
                        .clipShape(RoundedRectangle(cornerRadius: 12))

                        // 24H Activity Heatmap
                        ChronoDayStripView(
                            buckets: ChronoHelper.buildHourlyStripBuckets(
                                hourlyTokens: daily?.hourlyTokens,
                                currentHour: parts.hour
                            ),
                            palette: palette
                        )

                        // 4-Tile Arena
                        LazyVGrid(
                            columns: wideGrid
                                ? [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]
                                : [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)],
                            spacing: 10
                        ) {
                            ChronoArenaTile(
                                icon: "flame.fill",
                                label: "TODAY BURN",
                                value: daily.map { MetricFormat.compactTokens($0.totalTokens) } ?? "—",
                                unit: (daily?.activeSeconds ?? 0) > 0 ? "TOK · \(MetricFormat.duration(daily?.activeSeconds))" : "TOK",
                                color: palette.primary
                            )
                            ChronoArenaTile(
                                icon: "gauge.with.dots.needle.67percent",
                                label: "PEAK TPS",
                                value: daily?.peakOneMinuteTps.map { MetricFormat.tps($0) } ?? "—",
                                unit: peakClock.map { "t/s @ \($0)" } ?? "t/s",
                                color: palette.secondary
                            )
                            ChronoArenaTile(
                                icon: "sparkles",
                                label: "CACHE SAVED",
                                value: daily?.cacheSavingsPercent.map { "\(Int($0.rounded()))%" } ?? "\(Int(status.codex.cachePercent.rounded()))%",
                                unit: "HIT RATE",
                                color: palette.accent
                            )
                            ChronoArenaTile(
                                icon: "clock.fill",
                                label: "STREAK",
                                value: daily.map { MetricFormat.duration($0.currentStreakSeconds) } ?? "0s",
                                unit: (daily?.longestStreakSeconds ?? 0) > 0 ? "BEST \(MetricFormat.duration(daily?.longestStreakSeconds))" : "",
                                color: palette.warn
                            )
                        }
                    }
                    .padding(largeCanvas ? 20 : 14)
                    .frame(minHeight: proxy.size.height, alignment: .center)
                }
            }
        }
        .background(palette.background)
    }
}

private struct DotMatrixClockView: View {
    let hm: String
    let sec: String
    let palette: CockpitThemePalette
    let maxWidth: CGFloat

    var body: some View {
        HStack(alignment: .lastTextBaseline, spacing: 10) {
            Canvas { context, size in
                let chars = Array(hm)
                let cell = min(size.height / 7.0, max(5.0, size.width / 28.0))
                let gapChar = cell * 1.15
                var totalW = 0.0
                for ch in chars {
                    let cols = (DotMatrixGlyphs.bitmaps[ch]?.first?.count ?? 5)
                    totalW += Double(cols) * cell + gapChar
                }
                totalW = max(10, totalW - gapChar)
                var cursorX = max(0, (size.width - totalW) * 0.5)
                let startY = max(0, (size.height - 7 * cell) * 0.5)

                for ch in chars {
                    let rows = DotMatrixGlyphs.bitmaps[ch] ?? DotMatrixGlyphs.bitmaps["0"]!
                    let cols = rows.first?.count ?? 5
                    for (r, row) in rows.enumerated() {
                        for (c, bit) in row.enumerated() {
                            let lit = bit == "1"
                            let cx = cursorX + Double(c) * cell + cell * 0.5
                            let cy = startY + Double(r) * cell + cell * 0.5
                            let radius = lit ? cell * 0.38 : cell * 0.16
                            let color: Color = lit ? (ch == ":" ? palette.accent : palette.primary) : palette.grid
                            context.fill(
                                Path(ellipseIn: CGRect(x: cx - radius, y: cy - radius, width: radius * 2, height: radius * 2)),
                                with: .color(color.opacity(lit ? 0.96 : 0.45))
                            )
                        }
                    }
                    cursorX += Double(cols) * cell + gapChar
                }
            }
            .frame(maxWidth: min(360, max(160, maxWidth * 0.72)))

            Text(":\(sec)")
                .font(.system(.title, design: .monospaced, weight: .bold))
                .foregroundStyle(palette.accent)
                .monospacedDigit()
        }
        .accessibilityLabel("Current time \(hm):\(sec)")
    }
}

private struct ChronoDayStripView: View {
    let buckets: [ChronoHourlyBucket]
    let palette: CockpitThemePalette

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text("24H TOKEN HEATMAP")
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(palette.muted)
                Spacer()
                if let peak = buckets.first(where: { $0.isPeak }), peak.tokens > 0 {
                    Text(String(format: "PEAK %02d:00 · %@", peak.hour, MetricFormat.compactInt(peak.tokens)))
                        .font(.caption2.weight(.semibold).monospacedDigit())
                        .foregroundStyle(palette.primary)
                }
            }

            HStack(alignment: .bottom, spacing: 3) {
                ForEach(buckets) { bucket in
                    VStack(spacing: 3) {
                        if bucket.isPeak {
                            Circle()
                                .fill(palette.warn)
                                .frame(width: 4, height: 4)
                        } else {
                            Color.clear.frame(width: 4, height: 4)
                        }
                        GeometryReader { geo in
                            VStack {
                                Spacer(minLength: 0)
                                RoundedRectangle(cornerRadius: 2)
                                    .fill(barColor(for: bucket))
                                    .frame(height: max(3, geo.size.height * max(0.08, bucket.level)))
                            }
                        }
                    }
                    .frame(maxWidth: .infinity)
                }
            }
            .frame(height: 54)

            HStack {
                Text("00")
                Spacer()
                Text("06")
                Spacer()
                Text("12")
                Spacer()
                Text("18")
                Spacer()
                Text("23")
            }
            .font(.caption2.monospaced())
            .foregroundStyle(palette.muted)
        }
        .padding(12)
        .background(palette.surface)
        .overlay {
            RoundedRectangle(cornerRadius: 10).stroke(palette.line)
        }
        .clipShape(RoundedRectangle(cornerRadius: 10))
        .accessibilityElement(children: .combine)
        .accessibilityLabel("24 hour activity heatmap")
    }

    private func barColor(for bucket: ChronoHourlyBucket) -> Color {
        if bucket.isPeak { return palette.warn }
        if bucket.isCurrent { return palette.secondary }
        if bucket.tokens > 0 { return palette.primary.opacity(0.76) }
        return palette.grid.opacity(0.55)
    }
}

private struct ChronoArenaTile: View {
    let icon: String
    let label: String
    let value: String
    let unit: String
    let color: Color

    @Environment(\.cockpitTheme) private var palette

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 5) {
                Image(systemName: icon)
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(color)
                Text(label)
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(palette.muted)
                    .lineLimit(1)
            }
            Text(value)
                .font(.system(.title2, design: .rounded, weight: .bold))
                .foregroundStyle(palette.text)
                .monospacedDigit()
                .lineLimit(1)
                .minimumScaleFactor(0.65)
            if !unit.isEmpty {
                Text(unit)
                    .font(.caption2.weight(.medium))
                    .foregroundStyle(palette.muted)
                    .lineLimit(1)
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(palette.surface)
        .overlay {
            RoundedRectangle(cornerRadius: 10).stroke(palette.line)
        }
        .clipShape(RoundedRectangle(cornerRadius: 10))
    }
}
