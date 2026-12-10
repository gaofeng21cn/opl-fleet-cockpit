<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/branding/opl-fleet-cockpit-logo-dark.webp" />
    <source media="(prefers-color-scheme: light)" srcset="assets/branding/opl-fleet-cockpit-logo.webp" />
    <img src="assets/branding/opl-fleet-cockpit-logo.webp" alt="OPL Fleet Cockpit logo" width="132" decoding="async" />
  </picture>
</p>

<p align="center">
  <strong>English</strong> | <a href="./README.zh-CN.md">中文</a>
</p>

<h1 align="center">OPL Fleet Cockpit</h1>

<p align="center"><strong>A quiet, always-on, self-hosted cockpit for OPL Fleet telemetry</strong></p>
<p align="center">OPL Fleet Agents · Telemetry Gateway · Browser, Android, and native iOS displays</p>

<p align="center">
  <a href="https://github.com/gaofeng21cn/opl-fleet-cockpit/releases/latest"><img src="https://img.shields.io/github/v/release/gaofeng21cn/opl-fleet-cockpit" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue.svg" alt="Apache-2.0 License"></a>
  <img src="https://img.shields.io/badge/deployment-Docker-blue.svg" alt="Docker deployment">
</p>

<p align="center">
  <img src="./docs/assets/readme-gallery/htc-load.webp" alt="Single-machine Codex load view running on an HTC 5G Hub" width="100%" decoding="async" loading="lazy">
</p>

<p align="center"><sub>Real 1280×720 capture from the deployed HTC 5G Hub kiosk</sub></p>

<table>
  <tr>
    <td width="50%"><img src="./docs/assets/readme-gallery/htc-overview.webp" alt="Overview display" decoding="async" loading="lazy"></td>
    <td width="50%"><img src="./docs/assets/readme-gallery/htc-network.webp" alt="Network display" decoding="async" loading="lazy"></td>
  </tr>
  <tr>
    <td align="center"><sub>Overview</sub></td>
    <td align="center"><sub>Network</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="./docs/assets/readme-gallery/htc-machines.webp" alt="Machines display" decoding="async" loading="lazy"></td>
    <td width="50%"><img src="./docs/assets/readme-gallery/htc-pet.webp" alt="Codex pet display" decoding="async" loading="lazy"></td>
  </tr>
  <tr>
    <td align="center"><sub>Machines</sub></td>
    <td align="center"><sub>Pet</sub></td>
  </tr>
</table>

<p align="center"><strong>Native iPhone companion</strong></p>

<table>
  <tr>
    <td width="25%"><img src="./docs/assets/readme-gallery/ios-home.webp" alt="OPL Fleet Cockpit native iPhone Home" decoding="async" loading="lazy"></td>
    <td width="25%"><img src="./docs/assets/readme-gallery/ios-load.webp" alt="Uncropped portrait Load animation on iPhone" decoding="async" loading="lazy"></td>
    <td width="25%"><img src="./docs/assets/readme-gallery/ios-pet.webp" alt="Codex Pet display on iPhone" decoding="async" loading="lazy"></td>
    <td width="25%"><img src="./docs/assets/readme-gallery/ios-live-activity.webp" alt="OPL Fleet Cockpit Load Live Activity on the iPhone Lock Screen" decoding="async" loading="lazy"></td>
  </tr>
  <tr>
    <td align="center"><sub>Home</sub></td>
    <td align="center"><sub>Load</sub></td>
    <td align="center"><sub>Pet</sub></td>
    <td align="center"><sub>Live Activity</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td width="33%" valign="top">
      <strong>Primary Use</strong><br/>
      See Codex activity, network throughput, device freshness, and pet state in one trusted-LAN dashboard
    </td>
    <td width="33%" valign="top">
      <strong>Interfaces</strong><br/>
      Browsers, a five-inch Android kiosk, Prometheus, and optional Home Assistant synchronization
    </td>
    <td width="33%" valign="top">
      <strong>Privacy Boundary</strong><br/>
      Raw Codex sessions remain on each computer; the server accepts only allowlisted aggregate metrics
    </td>
  </tr>
</table>

> OPL Fleet Cockpit is designed for a trusted local network, not as an internet-facing monitoring service. Display, status, and device-approval pages have no browser login by default. Add HTTPS and access control or use a private VPN before crossing an untrusted network.

## About

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/branding/opl-fleet-cockpit-overview-dark.webp" />
    <source media="(prefers-color-scheme: light)" srcset="assets/branding/opl-fleet-cockpit-overview.webp" />
    <img src="assets/branding/opl-fleet-cockpit-overview.webp" alt="OPL Fleet Cockpit telemetry architecture" width="100%" decoding="async" loading="lazy" />
  </picture>
</p>


OPL Fleet Cockpit aggregates Codex activity, host pressure, optional router WAN
metrics and pet state for a trusted LAN. Its Gateway owns telemetry aggregation,
persistence, discovery and presentation. Fleet registry, policy, admission,
leases and dispatch remain with OPL Flow, the private Instance and Fleet Controller.

[OPL Fleet Bridge](https://github.com/gaofeng21cn/opl-fleet-bridge) collects local
aggregates on each computer. Prompts, responses, session identifiers, repository
paths and credentials are outside the telemetry contract. Desktop senders pair
once and sign snapshots with per-device keys.

The Gateway ships the server and browser displays in one container, streaming live
updates over SSE (`/api/v1/events`) with six desk-display views ordered from
ambient awareness to live execution and diagnostics (`Vibe` with curated
`Hive`/`Piglets`/`Fleet`/`Reactor` stages paired 1-to-1 with the four cockpit
themes, per-host species-aware multi-act `Pet` framed by a procedural pixel-art
telemetry workbench, `Matrix` combining secret-redacted same-source live CLI
terminal streams with allowlisted telemetry wall & orbital radar fallback,
`Pulse` dual-channel oscilloscope, `Machines`, and standby `Chrono` clock/arena). Whichever screen you select stays pinned across live CLI activity, waiting alerts, and reloads (surfacing `WAIT` and `CLI ×N` via non-intrusive clickable pills), while optional `AUTO` burn-in standby borrows `Chrono` after prolonged fleet-wide silence and wakes directly back to your pinned screen. Every computer preserves its own configured
pet identity (`v1` 9-row or `v2` 11-row) with anti-ghosting frame transitions,
per-cell baseline stabilization, and smooth multi-station choreography, while
built-in `Ledger Owl` and `Xunxun` (`循循`) hosts render via lightweight Canvas 2D
layered cutout puppets (constant character volume, 4 pixel-locked expressions, grounded
patrol, and reflected telemetry desk glow) with automatic spritesheet fallback.
Android and iOS can discover either the Gateway (Fleet) or a single LAN Agent
(Direct). Direct mode needs no Gateway. Prometheus and Home Assistant are
downstream consumers.

## Install

Choose the entry point matching the surface you are setting up:

| Surface | Distribution artifact | First-time installation |
| --- | --- | --- |
| **Gateway & Browser Cockpit** | `ghcr.io/gaofeng21cn/opl-fleet-cockpit:<version>` (digest recorded in `OPL-Fleet-Cockpit-Gateway-Docker-<version>.txt` on the [Latest Release](https://github.com/gaofeng21cn/opl-fleet-cockpit/releases/latest)) | Follow the [installation guide](docs/installation.md) (Codex-only, SNMPv3, or UniFi API) and [Agent installation boundaries](docs/agent-installation.md) |
| **Android 5-inch Kiosk** | Signed `Ambient-Ops-Kiosk-<version>.apk` + `.sha256` on the [Latest Release](https://github.com/gaofeng21cn/opl-fleet-cockpit/releases/latest) *(retains the `Ambient-Ops-Kiosk` filename and `cn.gaofeng.ambientops.kiosk` package ID for in-place upgrades)* | Verify `shasum -a 256 -c` and run `adb install -r`; full steps in [Android kiosk](android-kiosk/README.md) |
| **Native iPhone Companion (iOS 18+)** | Source build (`ios-app/`) / owner TestFlight archive *(GitHub Releases do not carry an `.ipa`)* | Run `cd ios-app && xcodegen generate && open OPLFleetCockpit.xcodeproj`; details in [Native iOS](docs/ios-app.md) |
| **Monitored Computers (macOS / Windows)** | [OPL Fleet Bridge](https://github.com/gaofeng21cn/opl-fleet-bridge) | Install on each computer (`brew tap gaofeng21cn/one-person-lab && brew install --cask opl-fleet-bridge` on macOS, or Windows Setup `.exe`) |

- [Security](docs/security.md): trusted-LAN, authentication and credential boundaries.
- [Documentation index](docs/README.md): task-specific references and lifecycle.

## Development

The shared OPL daily product workflow checks delivery changes on `main`, prepares
the product version through CI, and creates its immutable source tag. This
repository's release workflow owns the signed Kiosk APK and Docker image. Both
display the `package.json` version; Android's internal build counter increments
independently for upgrades. Publication does not deploy the Gateway or update a kiosk.

```bash
npm ci
npm test
npm run build
docker compose -f compose.yaml config --quiet
python3 ops/public-readiness-check.py --current
```

The Docker smoke gate is `ops/docker/smoke-test.sh`; it qualifies an isolated
development container. Local build output does not prove a running deployment.

OPL Fleet Cockpit is available under the [Apache License 2.0](LICENSE).
