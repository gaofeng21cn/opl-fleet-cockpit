<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/branding/opl-fleet-cockpit-logo-dark.webp" />
    <source media="(prefers-color-scheme: light)" srcset="assets/branding/opl-fleet-cockpit-logo.webp" />
    <img src="assets/branding/opl-fleet-cockpit-logo.webp" alt="OPL Fleet Cockpit 标志" width="132" decoding="async" />
  </picture>
</p>

<p align="center">
  <a href="./README.md">English</a> | <strong>中文</strong>
</p>

<h1 align="center">OPL Fleet Cockpit</h1>

<p align="center"><strong>把 OPL Fleet 遥测汇总成一块安静、常亮、可自托管的驾驶舱</strong></p>
<p align="center">OPL Fleet Agent · Telemetry Gateway · 浏览器、Android 常驻屏与原生 iOS 客户端</p>

<p align="center">
  <a href="https://github.com/gaofeng21cn/opl-fleet-cockpit/releases/latest"><img src="https://img.shields.io/github/v/release/gaofeng21cn/opl-fleet-cockpit" alt="最新版本"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue.svg" alt="Apache-2.0 许可证"></a>
  <img src="https://img.shields.io/badge/deployment-Docker-blue.svg" alt="Docker 部署">
</p>

<p align="center">
  <img src="./docs/assets/readme-gallery/htc-load.webp" alt="HTC 5G Hub 上运行的单机 Codex 负载界面" width="100%" decoding="async" loading="lazy">
</p>

<p align="center"><sub>来自已部署 HTC 5G Hub 常驻屏的 1280×720 实机截图</sub></p>

<table>
  <tr>
    <td width="50%"><img src="./docs/assets/readme-gallery/htc-overview.webp" alt="总览界面" decoding="async" loading="lazy"></td>
    <td width="50%"><img src="./docs/assets/readme-gallery/htc-network.webp" alt="网络界面" decoding="async" loading="lazy"></td>
  </tr>
  <tr>
    <td align="center"><sub>总览</sub></td>
    <td align="center"><sub>网络</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="./docs/assets/readme-gallery/htc-machines.webp" alt="机器界面" decoding="async" loading="lazy"></td>
    <td width="50%"><img src="./docs/assets/readme-gallery/htc-pet.webp" alt="Codex 宠物界面" decoding="async" loading="lazy"></td>
  </tr>
  <tr>
    <td align="center"><sub>机器</sub></td>
    <td align="center"><sub>宠物</sub></td>
  </tr>
</table>

<p align="center"><strong>原生 iPhone 客户端</strong></p>

<table>
  <tr>
    <td width="25%"><img src="./docs/assets/readme-gallery/ios-home.webp" alt="OPL Fleet Cockpit 原生 iPhone 首页" decoding="async" loading="lazy"></td>
    <td width="25%"><img src="./docs/assets/readme-gallery/ios-load.webp" alt="iPhone 上完整显示的竖屏负载动画" decoding="async" loading="lazy"></td>
    <td width="25%"><img src="./docs/assets/readme-gallery/ios-pet.webp" alt="iPhone 上的 Codex 宠物显示" decoding="async" loading="lazy"></td>
    <td width="25%"><img src="./docs/assets/readme-gallery/ios-live-activity.webp" alt="iPhone 锁定屏幕上的 OPL Fleet Cockpit 负载实时活动" decoding="async" loading="lazy"></td>
  </tr>
  <tr>
    <td align="center"><sub>首页</sub></td>
    <td align="center"><sub>负载</sub></td>
    <td align="center"><sub>宠物</sub></td>
    <td align="center"><sub>实时活动</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td width="33%" valign="top">
      <strong>主要用途</strong><br/>
      在可信局域网内统一查看 Codex 活跃度、网络吞吐、设备在线状态和宠物状态
    </td>
    <td width="33%" valign="top">
      <strong>使用入口</strong><br/>
      浏览器、五英寸 Android 常驻屏、Prometheus，以及可选的 Home Assistant
    </td>
    <td width="33%" valign="top">
      <strong>隐私边界</strong><br/>
      Codex 原始会话始终留在各台电脑；服务端只接收允许清单内的汇总指标
    </td>
  </tr>
</table>

> OPL Fleet Cockpit 面向可信局域网，不是公网监控平台。显示页、状态接口和设备批准页默认没有浏览器登录；如需跨越不可信网络，必须增加 HTTPS、访问控制或私有 VPN。

## 产品定位

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/branding/opl-fleet-cockpit-overview-dark.webp" />
    <source media="(prefers-color-scheme: light)" srcset="assets/branding/opl-fleet-cockpit-overview.webp" />
    <img src="assets/branding/opl-fleet-cockpit-overview.webp" alt="OPL Fleet Cockpit 遥测架构总览" width="100%" decoding="async" loading="lazy" />
  </picture>
</p>


OPL Fleet Cockpit 在可信局域网聚合 Codex 活跃度、主机负载、可选路由器 WAN 指标及宠物状态。
Gateway 拥有遥测聚合、持久化、发现和展示；Fleet registry、policy、admission、lease
与 dispatch 由 OPL Flow、私有 Instance 和 Fleet Controller 负责。

[OPL Fleet Bridge](https://github.com/gaofeng21cn/opl-fleet-bridge) 在各电脑采集本机汇总数据。
提示词、回复、session 标识、仓库路径及凭据不属于遥测合同。桌面上报端完成一次设备批准后，
使用各自密钥签名快照。

Gateway 容器包含服务端和浏览器显示端，支持通过 SSE（`/api/v1/events`）实时推送状态，并提供按认知路径排布的六大桌面视图（含与四套主题一一配对且全量同化色板质感的 `Hive`/`Piglets`/`Fleet`/`Reactor` 四大精选 `Vibe` 舞台、嵌入程序化像素算力工位且保留各节点专属物种身份的多幕 `Pet` 伴侣、融合同源脱敏真实命令行输出与聚合指标流及轨道雷达的 `Matrix` 视图、双通道 `Pulse` 示波器、`Machines` 以及待机 `Chrono` 时钟/统计墙）；显示端严格遵循“用户选中哪一屏就停留哪一屏”原则（默认记忆手选屏幕，实时命令行与等待审批仅以非侵入胶囊徽标提醒而绝不强行抢屏，可选开启 `AUTO` 防烧屏待机在长时静默后暂借 `Chrono` 并在负载恢复时原路归还手选屏幕）。每台电脑各自的伴侣宠物（含 `v1` 9 行与 `v2` 11 行图集）均保留独立形象并启用防跨行叠影与逐格基线稳像的流畅多工位编排，内置 `Ledger Owl` 与 `循循（xunxun）` 默认通过零 WebGL 的 Canvas 2D 分层偶动画驱动（严格恒定体积、4 套像素锁定表情、着地巡逻与工位反光，并保留序列帧自动降级），仅未配置本地宠物的无头节点自动配备内置默认伴侣。Android 与 iOS 均可发现 Gateway（Fleet）或单台局域网 Agent（Direct）；Direct 不需要 Gateway。Prometheus 和 Home Assistant 是下游消费者。

## 安装入口

请根据你要接入的设备形态选择对应渠道：

| 终端形态 | 发布产物 | 初次安装与获取方式 |
| --- | --- | --- |
| **Gateway 服务端与浏览器大屏** | `ghcr.io/gaofeng21cn/opl-fleet-cockpit:<version>`（固定镜像摘要记录于 [最新发布页](https://github.com/gaofeng21cn/opl-fleet-cockpit/releases/latest) 的 `OPL-Fleet-Cockpit-Gateway-Docker-<version>.txt`） | 按[中文安装教程](docs/installation.zh-CN.md)配置（支持 Codex-only、SNMPv3 与 UniFi API），委托安装遵循 [Agent 安装边界](docs/agent-installation.zh-CN.md) |
| **Android 五英寸常驻屏** | [最新发布页](https://github.com/gaofeng21cn/opl-fleet-cockpit/releases/latest) 中的签名版 `Ambient-Ops-Kiosk-<version>.apk` 与 `.sha256` *（为兼容存量设备原地升级，保留 `Ambient-Ops-Kiosk` 文件名与 `cn.gaofeng.ambientops.kiosk` 包名）* | 执行 `shasum -a 256 -c` 校验后运行 `adb install -r`；完整验收步骤见 [Android 常驻屏](android-kiosk/README.md) |
| **原生 iPhone 客户端（iOS 18+）** | 源码工程构建（`ios-app/`）或维护者 TestFlight 归档 *（GitHub Releases 不附带 `.ipa` 安装包）* | 运行 `cd ios-app && xcodegen generate && open OPLFleetCockpit.xcodeproj` 签名安装；详见 [原生 iOS](docs/ios-app.md) |
| **被监控电脑采集端（macOS / Windows）** | [OPL Fleet Bridge](https://github.com/gaofeng21cn/opl-fleet-bridge) | 在各台电脑安装（macOS 运行 `brew tap gaofeng21cn/one-person-lab && brew install --cask opl-fleet-bridge`，Windows 下载 Setup `.exe`） |

- [安全边界](docs/security.md)：可信局域网、认证及凭据要求。
- [文档导航](docs/README.md)：按读者任务分工的专项参考及生命周期。

## 开发验证

```bash
npm ci
npm test
npm run build
docker compose -f compose.yaml config --quiet
python3 ops/public-readiness-check.py --current
```

Docker smoke 入口为 `ops/docker/smoke-test.sh`，用于隔离开发容器。
本地构建结果不证明已部署实例的运行状态。

项目采用 [Apache License 2.0](LICENSE)。
