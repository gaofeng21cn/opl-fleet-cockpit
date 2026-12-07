import SwiftUI

enum VibeSkin: String, CaseIterable, Identifiable, Codable, Sendable {
    case hive
    case piglets
    case fleet
    case reactor

    var id: String { rawValue }

    var label: String {
        switch self {
        case .hive: "HIVE"
        case .piglets: "PIGLETS"
        case .fleet: "FLEET"
        case .reactor: "REACTOR"
        }
    }

    var systemImage: String {
        switch self {
        case .hive: "hexagon"
        case .piglets: "hare"
        case .fleet: "airplane"
        case .reactor: "atom"
        }
    }

    func next(step: Int = 1) -> VibeSkin {
        let all = Self.allCases
        let index = all.firstIndex(of: self) ?? 0
        let wrapped = ((index + step) % all.count + all.count) % all.count
        return all[wrapped]
    }
}

enum CockpitThemeID: String, CaseIterable, Identifiable, Codable, Sendable {
    case obsidian
    case phosphor
    case amber
    case nothing

    var id: String { rawValue }

    var label: String {
        switch self {
        case .obsidian: "OBSIDIAN"
        case .phosphor: "CRT GREEN"
        case .amber: "AVIONICS"
        case .nothing: "DOT MONO"
        }
    }

    var subtitle: String {
        switch self {
        case .obsidian: "Deep space neon telemetry"
        case .phosphor: "Phosphor terminal scanline"
        case .amber: "Cockpit amber high-contrast"
        case .nothing: "Matte dot-matrix industrial"
        }
    }

    var defaultVibeSkin: VibeSkin {
        switch self {
        case .obsidian: .hive
        case .phosphor: .piglets
        case .amber: .fleet
        case .nothing: .reactor
        }
    }

    func next() -> CockpitThemeID {
        let all = Self.allCases
        let index = all.firstIndex(of: self) ?? 0
        return all[(index + 1) % all.count]
    }

    var palette: CockpitThemePalette {
        CockpitThemePalette.forTheme(self)
    }

    func harnessColor(for key: String) -> Color {
        let normalized = key.lowercased()
        switch self {
        case .obsidian:
            return switch normalized {
            case "codex": Color(hex: 0x38D891)
            case "antigravity": Color(hex: 0x38BDF8)
            case "claude": Color(hex: 0xF59E0B)
            case "gemini": Color(hex: 0x818CF8)
            case "cromma_bees": Color(hex: 0xFFD166)
            case "opencode": Color(hex: 0xC084FC)
            case "cursor": Color(hex: 0x2DD4BF)
            default: Color(hex: 0x94A3B8)
            }
        case .phosphor:
            return switch normalized {
            case "codex": Color(hex: 0x4ADE80)
            case "antigravity": Color(hex: 0x2DD4BF)
            case "claude": Color(hex: 0xA3E635)
            case "gemini": Color(hex: 0x86EFAC)
            case "cromma_bees": Color(hex: 0xBEF264)
            case "opencode": Color(hex: 0x34D399)
            case "cursor": Color(hex: 0x5EEAD4)
            default: Color(hex: 0x7FB599)
            }
        case .amber:
            return switch normalized {
            case "codex": Color(hex: 0xFFB020)
            case "antigravity": Color(hex: 0xFFD166)
            case "claude": Color(hex: 0xFB923C)
            case "gemini": Color(hex: 0xF5CB78)
            case "cromma_bees": Color(hex: 0xFDE68A)
            case "opencode": Color(hex: 0xF59E0B)
            case "cursor": Color(hex: 0xFDBA74)
            default: Color(hex: 0xB99A6C)
            }
        case .nothing:
            return switch normalized {
            case "codex": Color(hex: 0xFFFFFF)
            case "antigravity": Color(hex: 0xD4D4D8)
            case "claude": Color(hex: 0xFF2D42)
            case "gemini": Color(hex: 0xE4E4E7)
            case "cromma_bees": Color(hex: 0xF4F4F5)
            case "opencode": Color(hex: 0xA1A8B3)
            case "cursor": Color(hex: 0xD1D5DB)
            default: Color(hex: 0x9CA6B2)
            }
        }
    }
}

struct CockpitThemePalette: Equatable, Sendable {
    let id: CockpitThemeID
    let background: Color
    let surface: Color
    let elevated: Color
    let line: Color
    let grid: Color
    let primary: Color
    let secondary: Color
    let accent: Color
    let warn: Color
    let danger: Color
    let text: Color
    let muted: Color
    let glow: Color

    static let obsidian = CockpitThemePalette(
        id: .obsidian,
        background: Color(hex: 0x05090E),
        surface: Color(hex: 0x0D1217),
        elevated: Color(hex: 0x131A22),
        line: Color.white.opacity(0.11),
        grid: Color(red: 42 / 255, green: 64 / 255, blue: 82 / 255, opacity: 0.34),
        primary: Color(hex: 0x38D891),
        secondary: Color(hex: 0x38BDF8),
        accent: Color(hex: 0xB264EB),
        warn: Color(hex: 0xFFB21A),
        danger: Color(hex: 0xFF5D6C),
        text: Color(hex: 0xEEF3F8),
        muted: Color(hex: 0x95A8BA),
        glow: Color(hex: 0x38BDF8)
    )

    static let phosphor = CockpitThemePalette(
        id: .phosphor,
        background: Color(hex: 0x030A05),
        surface: Color(hex: 0x08130B),
        elevated: Color(hex: 0x0D1E13),
        line: Color(hex: 0x4ADE80).opacity(0.18),
        grid: Color(red: 38 / 255, green: 108 / 255, blue: 62 / 255, opacity: 0.32),
        primary: Color(hex: 0x4ADE80),
        secondary: Color(hex: 0x2DD4BF),
        accent: Color(hex: 0xA3E635),
        warn: Color(hex: 0xFACC15),
        danger: Color(hex: 0xFB7185),
        text: Color(hex: 0xDCFCE7),
        muted: Color(hex: 0x7FB599),
        glow: Color(hex: 0x4ADE80)
    )

    static let amber = CockpitThemePalette(
        id: .amber,
        background: Color(hex: 0x0A0704),
        surface: Color(hex: 0x140E08),
        elevated: Color(hex: 0x1D150C),
        line: Color(hex: 0xFFB020).opacity(0.2),
        grid: Color(red: 116 / 255, green: 78 / 255, blue: 32 / 255, opacity: 0.30),
        primary: Color(hex: 0xFFB020),
        secondary: Color(hex: 0xF5CB78),
        accent: Color(hex: 0xFFD166),
        warn: Color(hex: 0xFB923C),
        danger: Color(hex: 0xFF4D5A),
        text: Color(hex: 0xFFF3DB),
        muted: Color(hex: 0xB99A6C),
        glow: Color(hex: 0xFFB020)
    )

    static let nothing = CockpitThemePalette(
        id: .nothing,
        background: Color(hex: 0x060608),
        surface: Color(hex: 0x101115),
        elevated: Color(hex: 0x181A20),
        line: Color.white.opacity(0.14),
        grid: Color(red: 112 / 255, green: 118 / 255, blue: 128 / 255, opacity: 0.25),
        primary: Color(hex: 0xF5F5F7),
        secondary: Color(hex: 0x9CA3AF),
        accent: Color(hex: 0xFF2D42),
        warn: Color(hex: 0xFBBF24),
        danger: Color(hex: 0xFF2D42),
        text: Color(hex: 0xFFFFFF),
        muted: Color(hex: 0x9CA6B2),
        glow: Color(hex: 0xFFFFFF)
    )

    static func forTheme(_ id: CockpitThemeID) -> CockpitThemePalette {
        switch id {
        case .obsidian: .obsidian
        case .phosphor: .phosphor
        case .amber: .amber
        case .nothing: .nothing
        }
    }

    func statusColor(_ status: String) -> Color {
        switch status {
        case "live", "active", "work", "done": primary
        case "turbo": id == .nothing ? accent : warn
        case "stale", "heavy", "waiting": warn
        case "error", "constrained", "failed": danger
        case "review": accent
        case "sleep", "standby": secondary
        case "quiet", "idle": muted
        default: muted
        }
    }
}

private struct CockpitThemeEnvironmentKey: EnvironmentKey {
    static let defaultValue: CockpitThemePalette = .obsidian
}

extension EnvironmentValues {
    var cockpitTheme: CockpitThemePalette {
        get { self[CockpitThemeEnvironmentKey.self] }
        set { self[CockpitThemeEnvironmentKey.self] = newValue }
    }
}

extension Color {
    init(hex: UInt32, opacity: Double = 1.0) {
        let r = Double((hex >> 16) & 0xFF) / 255.0
        let g = Double((hex >> 8) & 0xFF) / 255.0
        let b = Double(hex & 0xFF) / 255.0
        self.init(red: r, green: g, blue: b, opacity: opacity)
    }
}

enum AmbientTheme {
    static let background = Color(red: 0.025, green: 0.035, blue: 0.045)
    static let surface = Color(red: 0.055, green: 0.071, blue: 0.083)
    static let elevated = Color(red: 0.075, green: 0.094, blue: 0.106)
    static let line = Color.white.opacity(0.1)
    static let muted = Color(red: 0.47, green: 0.52, blue: 0.56)
    static let green = Color(red: 0.22, green: 0.85, blue: 0.57)
    static let blue = Color(red: 0.22, green: 0.74, blue: 0.97)
    static let purple = Color(red: 0.70, green: 0.46, blue: 0.96)
    static let amber = Color(red: 1.0, green: 0.71, blue: 0.30)
    static let red = Color(red: 1.0, green: 0.36, blue: 0.42)

    static func statusColor(_ status: String) -> Color {
        switch status {
        case "live", "active", "work", "done": green
        case "stale", "heavy", "waiting", "turbo": amber
        case "error", "constrained", "failed": red
        case "review": purple
        case "sleep", "standby": blue
        case "quiet", "idle": .secondary
        default: muted
        }
    }
}

struct StatusPill: View {
    let status: String
    var label: String? = nil
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Environment(\.cockpitTheme) private var theme

    private var largeCanvas: Bool { horizontalSizeClass == .regular }

    var body: some View {
        let color = theme.statusColor(status)
        HStack(spacing: 6) {
            Circle()
                .fill(color)
                .frame(width: largeCanvas ? 8 : 7, height: largeCanvas ? 8 : 7)
            Text(label ?? status.uppercased())
                .font((largeCanvas ? Font.caption : .caption2).weight(.bold))
                .lineLimit(1)
        }
        .foregroundStyle(color)
        .padding(.horizontal, largeCanvas ? 11 : 9)
        .padding(.vertical, largeCanvas ? 5 : 4)
        .background(color.opacity(0.12))
        .overlay {
            RoundedRectangle(cornerRadius: 6)
                .stroke(color.opacity(0.32))
        }
        .clipShape(RoundedRectangle(cornerRadius: 6))
        .accessibilityElement(children: .combine)
    }
}

struct OpsPanel<Content: View>: View {
    let title: String?
    @ViewBuilder let content: Content
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Environment(\.cockpitTheme) private var theme

    private var largeCanvas: Bool { horizontalSizeClass == .regular }

    init(_ title: String? = nil, @ViewBuilder content: () -> Content) {
        self.title = title
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: largeCanvas ? 16 : 12) {
            if let title {
                Text(title.uppercased())
                    .font((largeCanvas ? Font.subheadline : .caption).weight(.semibold))
                    .foregroundStyle(theme.muted)
            }
            content
        }
        .padding(largeCanvas ? 18 : 15)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(theme.surface)
        .overlay {
            RoundedRectangle(cornerRadius: 10)
                .stroke(theme.line)
        }
        .clipShape(RoundedRectangle(cornerRadius: 10))
    }
}

struct MetricValue: View {
    let label: String
    let value: String
    var unit: String? = nil
    var color: Color? = nil
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Environment(\.cockpitTheme) private var theme

    private var largeCanvas: Bool { horizontalSizeClass == .regular }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label.uppercased())
                .font((largeCanvas ? Font.caption : .caption2).weight(.semibold))
                .foregroundStyle(theme.muted)
                .lineLimit(1)
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(value)
                    .font(.system(largeCanvas ? .title : .title2, design: .rounded, weight: .semibold))
                    .foregroundStyle(color ?? theme.text)
                    .monospacedDigit()
                    .contentTransition(.numericText())
                    .lineLimit(1)
                    .minimumScaleFactor(0.65)
                if let unit {
                    Text(unit)
                        .font(largeCanvas ? .caption : .caption2)
                        .foregroundStyle(theme.muted)
                        .lineLimit(1)
                }
            }
        }
    }
}

enum MetricFormat {
    static func tps(_ value: Double) -> String {
        let maximumFractionDigits = abs(value) >= 100 ? 0 : 1
        return value.formatted(
            .number
                .locale(Locale(identifier: "en_US"))
                .grouping(.automatic)
                .precision(.fractionLength(0...maximumFractionDigits))
        )
    }

    static func tpsShort(_ value: Double) -> String {
        let n = max(0, value)
        if n >= 1_000_000 {
            return String(format: "%.1fM", n / 1_000_000)
        }
        if n >= 1_000 {
            return String(format: "%.1fk", n / 1_000)
        }
        if n >= 10 {
            return String(Int(n.rounded()))
        }
        if n > 0 {
            return String(format: "%.1f", n)
        }
        return "0"
    }

    static func decimal(_ value: Double?) -> String {
        guard let value else { return "N/A" }
        return String(format: value >= 100 ? "%.0f" : "%.1f", value)
    }

    static func integer(_ value: Double) -> String {
        String(Int(value.rounded()))
    }

    static func percent(_ value: Double?) -> String {
        guard let value else { return "N/A" }
        return "\(Int(value.rounded()))%"
    }

    static func compactTokens(_ value: Double?) -> String {
        guard let value, value > 0 else { return "—" }
        return value.formatted(
            .number
                .locale(Locale(identifier: "en_US"))
                .notation(.compactName)
                .precision(.fractionLength(0...1))
        )
    }

    static func compactInt(_ value: Double?) -> String {
        let n = max(0, value ?? 0)
        if n >= 1_000_000 {
            return String(format: "%.1fM", n / 1_000_000)
        }
        if n >= 1_000 {
            return String(format: "%.1fk", n / 1_000)
        }
        return String(Int(n.rounded()))
    }

    static func duration(_ seconds: Double?) -> String {
        guard let seconds, seconds.isFinite, seconds > 0 else { return "0s" }
        let total = Int(seconds.rounded())
        let hours = total / 3_600
        let minutes = (total % 3_600) / 60
        let secs = total % 60
        if hours > 0 {
            return minutes > 0 ? "\(hours)h \(minutes)m" : "\(hours)h"
        }
        if minutes > 0 {
            return "\(minutes)m"
        }
        return "\(secs)s"
    }
}
