import SwiftUI

struct SettingsView: View {
    @Bindable var store: OPLFleetCockpitStore
    @Environment(\.verticalSizeClass) private var verticalSizeClass
    @Environment(\.cockpitTheme) private var palette
    @FocusState private var isServerAddressFocused: Bool

    var body: some View {
        NavigationStack {
            Form {
                Section("Connection") {
                    HStack(spacing: 12) {
                        Image(systemName: connectionIcon)
                            .font(.title3)
                            .foregroundStyle(connectionColor)
                            .frame(width: 28)
                        VStack(alignment: .leading, spacing: 3) {
                            Text("Current source")
                                .font(.caption)
                                .foregroundStyle(palette.muted)
                            Text(currentSourceName)
                                .font(.headline)
                                .lineLimit(1)
                            Text(currentSourceDetail)
                                .font(.caption)
                                .foregroundStyle(palette.muted)
                                .lineLimit(1)
                        }
                        Spacer(minLength: 8)
                        connectionBadge
                    }
                    .padding(.vertical, 4)

                    LabeledContent("Transport") {
                        HStack(spacing: 6) {
                            Circle()
                                .fill(store.transport == .sse ? palette.primary : (store.transport == .demo ? palette.secondary : palette.muted))
                                .frame(width: 7, height: 7)
                            Text(transportDescription)
                                .font(.caption.weight(.semibold).monospaced())
                                .foregroundStyle(palette.text)
                        }
                    }

                    if let lastArrivalAt = store.lastArrivalAt {
                        LabeledContent("Last update") {
                            Text(lastArrivalAt, style: .relative)
                                .font(.caption.monospacedDigit())
                                .foregroundStyle(palette.muted)
                        }
                    }

                    Button(
                        store.isDiscovering ? "Search Again" : "Find on Local Network",
                        systemImage: "dot.radiowaves.left.and.right"
                    ) {
                        store.startDiscovery()
                    }
                }

                appearanceSection

                standBySection

                if !store.discoveredServers.isEmpty {
                    Section("Nearby sources") {
                        ForEach(store.discoveredServers) { server in
                            Button {
                                store.choose(server)
                            } label: {
                                VStack(alignment: .leading, spacing: 4) {
                                    HStack {
                                        Text(server.name)
                                        Spacer()
                                        Text(server.kind.providerLabel)
                                            .font(.caption2.weight(.bold))
                                            .foregroundStyle(
                                                server.kind == .gateway
                                                    ? palette.secondary
                                                    : palette.primary
                                            )
                                    }
                                    Text(server.url.absoluteString)
                                        .font(.caption)
                                        .foregroundStyle(palette.muted)
                                }
                            }
                        }
                    }
                }

                Section("Manual Connection") {
                    TextField("http://gateway.local:8787", text: $store.serverAddress)
                        .textInputAutocapitalization(.never)
                        .keyboardType(.URL)
                        .autocorrectionDisabled()
                        .focused($isServerAddressFocused)
                        .submitLabel(.done)
                        .onSubmit { isServerAddressFocused = false }

                    Button("Connect", systemImage: "arrow.trianglehead.2.clockwise") {
                        Task { await store.connect() }
                    }
                    .disabled(store.serverAddress.trimmingCharacters(in: .whitespaces).isEmpty)
                }

                Section("Privacy") {
                    LabeledContent("Conversation content", value: "Never collected")
                    LabeledContent("Session identifiers", value: "Never collected")
                    LabeledContent("Metrics", value: "Aggregate only")
                    Text("Fleet Cockpit reads your self-hosted Gateway status. It does not need Codex credentials or router credentials.")
                        .font(.footnote)
                        .foregroundStyle(palette.muted)
                }

                Section("About") {
                    LabeledContent("Product", value: "OPL Fleet Cockpit")
                    LabeledContent("Source", value: store.providerLabel)
                    LabeledContent("Status schema", value: "v\(store.status.schemaVersion)")
                    LabeledContent("Server", value: store.status.serverVersion)
                    LabeledContent("Push relay") {
                        Text(
                            store.status.capabilities.liveActivityPush
                                ? String(localized: "Available")
                                : String(localized: "Not configured")
                        )
                    }
                }

                Section("Preview") {
                    Toggle(
                        "Demo Mode",
                        isOn: Binding(
                            get: { store.isDemoMode },
                            set: { enabled in
                                if enabled {
                                    store.useDemoMode()
                                } else {
                                    store.useAutomaticSourceMode()
                                }
                            }
                        )
                    )
                    Text("Demo Mode uses sample fleet data for preview and App Store review.")
                        .font(.footnote)
                        .foregroundStyle(palette.muted)
                }
            }
            .scrollContentBackground(.hidden)
            .scrollDismissesKeyboard(.interactively)
            .background(palette.background)
            .navigationTitle("Settings")
            .toolbar {
                ToolbarItemGroup(placement: .keyboard) {
                    Spacer()
                    Button("Done") {
                        isServerAddressFocused = false
                    }
                }
            }
        }
    }

    private var appearanceSection: some View {
        Section("Appearance") {
            VStack(alignment: .leading, spacing: 10) {
                Text("Theme")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(palette.muted)

                LazyVGrid(
                    columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)],
                    spacing: 8
                ) {
                    ForEach(CockpitThemeID.allCases) { themeID in
                        let p = themeID.palette
                        let selected = store.theme == themeID
                        Button {
                            store.setTheme(themeID, syncSkin: true)
                        } label: {
                            HStack(spacing: 8) {
                                HStack(spacing: 2) {
                                    Circle().fill(p.primary).frame(width: 8, height: 8)
                                    Circle().fill(p.secondary).frame(width: 8, height: 8)
                                    Circle().fill(p.accent).frame(width: 8, height: 8)
                                }
                                VStack(alignment: .leading, spacing: 1) {
                                    Text(themeID.label)
                                        .font(.caption.weight(.bold))
                                        .foregroundStyle(p.text)
                                        .lineLimit(1)
                                    Text(themeID.subtitle)
                                        .font(.caption2)
                                        .foregroundStyle(p.muted)
                                        .lineLimit(1)
                                }
                                Spacer(minLength: 0)
                            }
                            .padding(9)
                            .background(p.background)
                            .overlay {
                                RoundedRectangle(cornerRadius: 8)
                                    .stroke(selected ? p.primary : p.line, lineWidth: selected ? 1.8 : 1)
                            }
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
            .padding(.vertical, 4)

            Picker("Vibe Stage Skin", selection: $store.vibeSkin) {
                ForEach(VibeSkin.allCases) { skin in
                    Label(skin.label, systemImage: skin.systemImage).tag(skin)
                }
            }
        }
    }

    private var standBySection: some View {
        Section {
            Button {
                guard let machine = store.selectedMachine else { return }
                Task { await store.liveActivity.start(status: store.status, machine: machine) }
            } label: {
                if store.liveActivity.isActive {
                    Label("Restart Full-Screen StandBy", systemImage: "rectangle.inset.filled")
                } else {
                    Label("Start Full-Screen StandBy", systemImage: "rectangle.inset.filled")
                }
            }
            .disabled(store.selectedMachine == nil)

            if store.liveActivity.isActive {
                Button("End Live Activity", systemImage: "stop.circle", role: .destructive) {
                    Task { await store.liveActivity.end() }
                }
            }

            if let message = store.liveActivity.errorMessage {
                Text(message)
                    .font(.footnote)
                    .foregroundStyle(palette.danger)
            }
        } header: {
            Text("StandBy & Lock Screen")
        } footer: {
            Text("Starts the full-width StandBy view and Lock Screen card. This is separate from the widget gallery.")
        }
    }

    private var transportDescription: String {
        switch store.transport {
        case .sse: "SSE (/api/v1/events)"
        case .poll: "POLL (/api/v1/status)"
        case .demo: "DEMO FIXTURES"
        case .disconnected: "DISCONNECTED"
        }
    }

    private var currentSourceName: String {
        if store.isDemoMode {
            return String(localized: "Demo data")
        }
        switch store.connectionState {
        case .live, .stale:
            return store.status.effectiveProvider.name
        case .loading where store.isDiscovering:
            return String(localized: "Searching local network…")
        default:
            return OPLFleetCockpitClient.normalizedServerURL(store.serverAddress)?.host
                ?? String(localized: "No live source")
        }
    }

    private var currentSourceDetail: String {
        if store.isDemoMode {
            return String(localized: "Sample fleet preview")
        }
        switch store.connectionState {
        case .live, .stale:
            return store.status.effectiveProvider.productName
                ?? (store.isFleet
                    ? "OPL Fleet Telemetry Gateway"
                    : "OPL Fleet Agent")
        case .loading where store.isDiscovering:
            return String(localized: "Fleet Gateway and Fleet Agent")
        case let .error(message):
            return message
        default:
            return String(localized: "Fleet Gateway and Fleet Agent")
        }
    }

    private var connectionIcon: String {
        if store.isDemoMode { return "play.rectangle" }
        return switch store.connectionState {
        case .live: "checkmark.circle.fill"
        case .stale: "clock.badge.exclamationmark"
        case .error: "exclamationmark.triangle.fill"
        default: store.isDiscovering ? "dot.radiowaves.left.and.right" : "network.slash"
        }
    }

    private var connectionColor: Color {
        if store.isDemoMode { return palette.secondary }
        return switch store.connectionState {
        case .live: palette.primary
        case .stale: palette.warn
        case .error: palette.danger
        default: store.isDiscovering ? palette.primary : palette.muted
        }
    }

    @ViewBuilder
    private var connectionBadge: some View {
        if store.isDemoMode {
            StatusPill(status: "active", label: "DEMO")
        } else {
            switch store.connectionState {
            case .live:
                StatusPill(status: "live", label: store.transport.badgeLabel)
            case .stale:
                StatusPill(status: "stale")
            case .error:
                StatusPill(status: "error")
            default:
                if store.isDiscovering {
                    HStack(spacing: 7) {
                        ProgressView()
                            .controlSize(.small)
                        Text("AUTO")
                            .font(.caption.weight(.bold))
                            .foregroundStyle(palette.primary)
                    }
                } else {
                    StatusPill(status: "idle", label: "OFFLINE")
                }
            }
        }
    }
}
