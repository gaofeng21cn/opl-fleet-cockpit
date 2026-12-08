# OPL Fleet Cockpit for iOS & iPadOS

OPL Cockpit for iOS & iPadOS (`2.0`) is a native SwiftUI / SpriteKit / Canvas companion for the self-hosted OPL Fleet Telemetry Gateway.
It streams live telemetry over `/api/v1/events` SSE (falling back cleanly to `/api/v1/status` & `/api/v1/matrix/live` polling) and never embeds a browser dashboard.

## Product surfaces

- **Home**: Scrollable Bento cockpit overview on compact, landscape/foldable, and iPad sizes summarizing fleet & focused-host compute throughput, active multi-engine harnesses (`CDX`, `AGY`, `CLD`, `GEM`, `BEE`, `OPC`, `CSR`), daily token burn, host health, quick stage/theme switchers, and amber `Needs input` alerts whenever a live agent enters `pet.state == "waiting"`.
- **Machines**: Adaptive multi-column grid (single-column push on iPhone, split list + side-by-side detail inspector on `width >= 820` non-accessibility layouts) ordering constrained/unavailable hosts first, showing per-engine TPS/session breakdowns and mini `PetStageView`.
- **Display (5 Native Stages)**:
  - **Vibe**: Fleet cluster and focused-host animated activity across 4 skins (`hive`, `piglets`, `fleet`, `reactor`), supporting tap-to-inspect machine drilldown and double-tap skin cycling.
  - **Pet**: Native 60fps 2D hierarchical layered cutout puppets (**Ledger Owl v2** & **Xunxun v3**) with 5-act Schmitt-trigger motion choreography (`idle`, `work`, `workHeavy`, `wait`, `overheat`), tap cheer impulse, pixel CRT workbench pedestal, CPU/MEM rack, 6-cartridge session dock, and token conveyor.
  - **Matrix**: Dynamic 100%-area BSP tiled live CLI/telemetry terminal wall alongside a 360° continuous orbital sonar radar across Fleet/Host scopes (`auto` / `wall` / `radar`).
  - **Pulse**: 3-channel DL/UL/TPS oscilloscope canvas + network/host KPI grids and wide-screen node rail.
  - **Chrono**: 5×7 dot-matrix cockpit clock, 24-hour token burn heatmap, and Today/Peak/Cache/Streak telemetry Arena.
- **Themes & Icons**: Live switchable `Obsidian Ops`, `CRT Green`, `Avionics Amber`, and `Nothing Mono` themes across app and Widgets, paired with Light, Dark, and Tinted Liquid Glass App Icons.
- **iPad & Foldable Adaptation**: iOS 18 `TabView` `.tabViewStyle(.sidebarAdaptable)` with `.tabPlacement(.sidebarOnly)` stage shortcuts, multi-window `UIApplicationSupportsMultipleScenes` via `@SceneStorage`, Dynamic Type scaling, and hardware keyboard commands (`⌘1-4`, `⌘⇧1-5`, `⌘R`, `⌘T`, `⌘⇧S`, `⌘F`).
- **Widgets & Live Activities**: Shared `AppGroup` snapshot powering Lock Screen Widgets, Live Activities, Dynamic Island, and StandBy, automatically prioritizing any live host awaiting input.
- **Localization**: Full English and Simplified Chinese (`en` / `zh-Hans`) support across navigation, stages, settings, Widgets, and Live Activities.

## Demo Mode

To explore or review the full app without a server, account, or local-network permission, open Settings and enable **Demo Mode** under Preview. It provides deterministic coverage across:

- 4 hosts (`Lab Mini` stale, `Studio` constrained/Ledger Owl v2, `Workstation` heavy/Xunxun v3, `Notebook` active) across multi-engine harnesses (`CDX`, `AGY`, `CLD`, `GEM`, `BEE`, `OPC`);
- Known and unavailable (`nil`) CPU telemetry;
- 24-hour hourly token heatmap, 30-minute TPS & network throughput histories, and simulated Fleet CLI BSP panes; and
- Configurable theme & Vibe skin previewing.

Launch arguments for simulator QA: `-OPLDemoMode 1`, `-OPLTheme <id>`, `-OPLVibeSkin <skin>`, `-OPLTab <tab>`, `-OPLDisplayMode <mode>`, `-OPLDisplayScope <fleet|host>`, `-OPLMatrixMode <auto|wall|radar>`, `-OPLMachine <id>`, `-OPLDisableAnimations <0|1>`.

## Connecting a server

1. Open Settings.
2. Enter a server URL and choose Connect, or choose Find on Local Network.
3. The app explains why local-network access is needed before Bonjour discovery triggers the system prompt.

Discovery uses `_ambient-ops._tcp` for Gateway mode and `_opl-fleet-agent._tcp` for Direct mode, preferring a saved source, then Gateway, then a single Direct source. Gateway/Agent/router credentials never enter the app.

## Live Activity boundary

The user explicitly starts and ends a Live Activity from Settings. While active in the foreground, the app updates it locally. Background near-real-time updates would require an APNs relay; no relay is implemented (`liveActivityPush: false`).

## Build

The Xcode project is generated with XcodeGen:

```bash
cd ios-app
xcodegen generate
open OPLFleetCockpit.xcodeproj
```

App target facts:

- Version / Build: `2.0.0` (`7`)
- App bundle ID: `cn.gaofeng.oplfleetcockpit`
- Widget bundle ID: `cn.gaofeng.oplfleetcockpit.widgets`
- App Group: `group.cn.gaofeng.oplfleetcockpit`
- URL scheme: `oplfleetcockpit`
- Team: `SVVC4TA784`
- Minimum iOS version: iOS 18 (`UIApplicationSupportsMultipleScenes: true`)

Debug uses automatic signing. Release archives use manual Apple Distribution signing and provisioning profiles declared in `ios-app/project.yml`. Store copy and review notes live in [App Store submission](app-store-submission.md).

## TestFlight & Distribution

Using `~/.config/opl/asc-testflight.json` (or `OPL_ASC_*` env vars), `scripts/distribute-ios.mjs` defaults to `cn.gaofeng.oplfleetcockpit` and automatically syncs uploaded builds to **all** internal and external TestFlight groups, enables tester auto-notifications, and submits Beta App Review when needed:

```bash
node scripts/distribute-ios.mjs archive /tmp/opl-cockpit-release
node scripts/distribute-ios.mjs upload /tmp/opl-cockpit-release --whats-new "Release summary"
node scripts/distribute-ios.mjs sync-groups --latest --whats-new "Release summary"
node scripts/distribute-ios.mjs status --latest
```

Internal group `OPL Cockpit Internal Auto` (`hasAccessToAllBuilds: true`) also receives all future Xcode builds automatically from Apple, while `upload` / `sync-groups` keeps `Automatic Testers` and all external groups (`OPL Cockpit External`) synchronized in one pass.
