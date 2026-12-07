# 宠物偶动画制作与持续优化工作流

本文档沉淀 OPL Fleet Cockpit 当前采用的 **2D 分层偶动画（2D Layered Cutout Puppet）+ 离线烘焙双轨架构**、全部资产/代码目录归属，以及供后续 Agent 或开发者持续调优宠物效果与新增物种的标准工作流程。

## 为什么选择 2D 分层偶动画（技术选型结论）

- **兼顾 2.5D 厚涂插画上限与数学级体积守恒**：早期全图序列帧切换时容易因逐帧包围盒与脚底落点漂移产生“呼吸式忽大忽小”和叠影，而纯运行时 3D 建模（Blender/Three.js）在缺乏长周期专业绑骨精修时容易呈低多边形玩具感、动画抽动生硬，且在 HTC 5G Hub 上同屏六宫格运行多个 WebGL 实例存在功耗与上下文回收风险。
- **零 WebGL、确定性时间驱动**：采用高精 2.5D 厚涂插画分层拆件 + Canvas 2D 刚性骨骼随动引擎（参考《咩咩启示录》/《饥荒》/《多邻国》工艺），以 `C^∞` 余弦缓动、显式停顿节拍与解析相位延迟实现自然灵动的二次运动，同时保持角点锚定与角色体积严格恒定。
- **Kiosk 常驻兼容**：动作全部由确定性时间函数直接解算（不依赖 CSS `@keyframes`），在 HTC 5G Hub Android Kiosk 关闭系统动画导致报告 `prefers-reduced-motion` 时仍可稳定驱动。详见 [贡献约束](../AGENTS.md)。

---

## 目录与职责速查

| 资产 / 代码位置 | 当前职责 | 备注 |
| --- | --- | --- |
| [ledger-owl 图集](../public/pets/ledger-owl/puppet-atlas.webp) / [骨骼清单](../public/pets/ledger-owl/puppet-rig.json) | `Ledger Owl`（猫头鹰）偶动画运行时核心资产 | 包含 4 表情锁定头部及躯干/双翅/账本/双爪拆件 |
| [xunxun 图集](../public/pets/xunxun/puppet-atlas.webp) / [骨骼清单](../public/pets/xunxun/puppet-rig.json) | `Xunxun`（循循兔）偶动画运行时核心资产 | 包含 4 表情锁定头部、双耳、丝带、棉球尾、手臂与双足 |
| [旧版 v1 序列帧](../public/pets/ledger-owl/spritesheet.webp) / [v2 序列帧](../public/pets/ledger-owl/spritesheet-v2.webp) | 原生 iOS SpriteKit、Docker 冒烟测试与离线降级兜底资产 | **禁止删除**，多处构建脚本与单测依赖 |
| [偶动画舞台](../src/PetPuppetStage.jsx) | Retina Canvas 2D 分层绘制、遥测光晕融合、表情切换与交互触发 | 自动路由已内置物种，失败时回退到传统序列帧舞台 |
| [偶动画解算器](../src/pet-puppet-math.mjs) | 纯计算姿态、呼吸/眨眼/三站点巡逻、二阶延迟随动与点击欢呼跳跃 | 无 DOM/Canvas 依赖，可直接做 Node 单测 |
| [物种路由与白名单](../src/pet-display.mjs) | `resolvePetPuppetPresentation` 物种识别与烘焙哈希白名单 | 新增或更新烘焙 `spritesheet.webp` 后需登记 SHA-256 |
| [通用序列帧稳像](../src/pet-motion.mjs) | 任意第三方自定义 Codex 宠物的防跨行叠影与帧序编排 | 不改动用户上传身份，所有自定义物种自动受益 |
| [猫头鹰打包脚本](../scripts/pack-owl-puppet.py) / [循循打包脚本](../scripts/pack-xunxun-puppet.py) | 从品红底拆件图 + 2×2 表情图自动抠图、去紫边并输出图集与 `puppet-rig.json` | 直接复用无头 Blender 内置 Python（零额外 pip 依赖） |
| [离线烘焙脚本](../scripts/bake-puppet-spritesheet.py) | 将偶动画姿态烘焙为严格体积锁定的 `1536×2288`（8×11）WebP 序列帧 | 用于同步至各节点 `~/.codex/pets/` 与原生 iOS 端 |
| [偶动画单测](../server/pet-puppet.test.mjs) / [展示单测](../server/pet-display.test.mjs) / [动作单测](../server/pet-motion.test.mjs) / [资产单测](../server/pet-assets.test.mjs) | 验证姿态数学收敛、哈希路由、WebP 维度与节点同步协议 | 任何修改提交前必过 |

运行态终端宠物目录（位于各联网主机本地，随 OPL Fleet Agent 上报给 Gateway，协议见 [Agent 遥测 API](agent-push-api.md)）：

- `~/.codex/pets/<pet-id>/pet.json`（清单，声明 `id`、`displayName`、`spriteVersionNumber`、`spritesheetPath`）
- `~/.codex/pets/<pet-id>/spritesheet.webp`（`1536×2288` v2 或 `1536×1872` v1 序列帧）

---

## 持续优化与新增物种的三级工作流

### L1：仅优化动作表现、手感与光影（零重绘成本，推荐优先尝试）

适用场景：希望动作更自然、减少呆板/抽动、调快或放慢巡逻步伐、增强耳羽/丝带/尾巴随动，或调整遥测状态（`idle` / `running` / `turbo` / `waiting` / `failed` / `sleep`）光效节奏。

1. **调整关节挂载与比例**：编辑对应物种的 [ledger-owl 骨骼清单](../public/pets/ledger-owl/puppet-rig.json) 或 [xunxun 骨骼清单](../public/pets/xunxun/puppet-rig.json) 中的 `joints`（关节 `x`、`y`、`scale`、`restRot`）与 `glowAnchors`。上举挥手类动作须将肩轴锚入躯干毛领内侧并保持连续角度插值（禁止跨阈值翻转 `scaleX` 产生帧间镜像跳变）。
2. **调优时间解算曲线**：编辑 [pet-puppet-math.mjs](../src/pet-puppet-math.mjs) 中的 `samplePuppetPatrol`（巡逻起停与停顿时长）、`resolvePuppetExpression`（眨眼频率与双击节奏）、`sampleOwlPuppetPose` / `sampleXunxunPuppetPose`（椭圆步态 `footRX`/`footLX`、耳先头随二次相位差、挤压拉伸系数与跳起弧线）。
3. **调优舞台对齐与光晕**：[PetPuppetStage.jsx](../src/PetPuppetStage.jsx) 在 `HostPetView` 下自动对齐像素工作台桌面垫（`baseY = stageHeight * 0.756`）并预留顶部气泡防裁切余量，确保 `640×360` Kiosk 与桌面大屏均脚底稳踏垫面、跳跃不碰顶；遥测光晕、护目镜视线高光与逐爪接触遮蔽阴影随姿态实时联动。

### L2：重绘美术风格、精修部件或新增物种（2.5D 分层偶管线）

适用场景：觉得现有角色比例/五官不够满意，或要为新主机新增自定义偶动画物种。

1. **先锁定一张标准全身主参考图（Hero Sheet）**：
   - 先做 1 张清晰正/微侧立绘，明确身材头身比、核心配色、材质质感、脚底平齐站姿及暗背景高可读性。
   - 画面中**不要**包含地面阴影、外发光光环、飘浮文字或气泡。
2. **在纯品红（`#FF00FF`）背景上生成两张结构化素材图**：
   - **部件拆件图（Parts Sheet）**：基于主参考图将躯干、左/右手臂（或翅膀）、左右耳/羽簇、尾巴/丝带、道具、左右脚拆分平铺，确保部件之间留足间距且**互不遮挡、不被画幅边缘裁切**。
   - **2×2 像素锁位表情图（Expressions 2×2 Sheet）**：4 个象限分别绘制常态（neutral）、闭眼眨眼（blink）、开心欢呼（happy）和专注凝视（focus）；四个头部轮廓、外耳缘、颈底连接位置必须在像素网格上严格对齐，确保切换表情时头部零抖动。
3. **使用无头 Blender 打包为图集与骨骼清单**：
   ```bash
   blender -b --factory-startup -P scripts/pack-xunxun-puppet.py -- \
     --parts-sheet /path/to/parts.jpg \
     --expr-sheet /path/to/expressions_2x2.jpg \
     --out-dir public/pets/xunxun \
     --check-png /tmp/xunxun_assembly_check.png
   ```
   （猫头鹰对应使用 [pack-owl-puppet.py](../scripts/pack-owl-puppet.py)）。脚本内置品红泛洪抠图与边缘溢色消除（spill suppression），会自动生成紧凑 `puppet-atlas.webp`、`puppet-rig.json` 与装配验收静帧 `--check-png`。
   - 若更新了 `puppet-atlas.webp` 或 `puppet-rig.json`，请同步递增 [pet-display.mjs](../src/pet-display.mjs) 中对应的 `XUNXUN_PUPPET_ASSET_REV` / `OWL_PUPPET_ASSET_REV`，确保 Web 与 HTC 5G Hub Kiosk 立即跳过旧缓存。
4. **视觉与多状态验收**：
   - 先审查 `--check-png`，确认无品红紫边、无关节错位或悬空、部件边缘完整无截断。
   - 再到 Cockpit `Pet` 视图逐一预览 `idle` / `running` / `turbo` / `waiting` / `failed` / `sleep` 及点击交互态，确认 4 种表情切换时头部轮廓完全稳固不跳帧。

### L3：离线烘焙为通用 `1536×2288` 序列帧并同步多端

适用场景：Web 偶动画打磨完成后，希望各台电脑本地的 Codex 宠物以及 [原生 iOS 客户端](ios-app.md) 同步享有零体积漂移的新版动作。

1. **运行离线烘焙脚本**：
   ```bash
   blender -b --factory-startup -P scripts/bake-puppet-spritesheet.py -- \
     --rig public/pets/ledger-owl/puppet-rig.json \
     --atlas public/pets/ledger-owl/puppet-atlas.webp \
     --out /tmp/ledger-owl-baked.webp
   ```
   脚本严格按 OpenAI 官方 v2 每行有效帧数 `(6, 8, 8, 4, 5, 8, 6, 6, 6, 8, 8)` 渲染，每行超出有效帧数的尾部单元格保持全透明。
2. **登记内容哈希白名单**：
   - 计算输出 WebP 的 SHA-256（`shasum -a 256 /tmp/ledger-owl-baked.webp`），更新 [pet-display.mjs](../src/pet-display.mjs) 中的烘焙哈希白名单（如 `BAKED_OWL_PUPPET_V2_HASH` / `BAKED_XUNXUN_PUPPET_V2_HASH`）并递增对应的 `OWL_PUPPET_ASSET_REV` / `XUNXUN_PUPPET_ASSET_REV`，确保 Agent 上报新版图集后 Cockpit 准确启用 2D 分层偶动画舞台且跳过旧缓存。
   - 在 [pet-puppet.test.mjs](../server/pet-puppet.test.mjs) 与 [pet-display.test.mjs](../server/pet-display.test.mjs) 中补齐对应断言。
3. **分发至目标主机并严格遵守防重复纪律**：
   - 仅更新目标主机对应的 `~/.codex/pets/<id>/spritesheet.webp`（例如猫头鹰主机更新 `ledger-owl`，循循主机更新 `xunxun`）。
   - **禁止把旧版备份目录（如 `.backups/`）留在 `~/.codex/pets/` 内部**，也不要在不同电脑上反复触发云端 `create_pet`；如需更新 OpenAI 云端自定义宠物，须通过 `codex_apps__pets` 的 `validate_pet_spritesheet -> prepare_pet_upload -> update_pet` 原地更新固定 `pet_id`。

---

## 必过验证门禁

1. **单元测试与构建**：
   ```bash
   npm test
   npm run build
   ```
2. **HTC 5G Hub 实机与无障碍降级验证**：
   - 验证 `640×360` CSS 视口（`1280×720` 物理分辨率，横屏）下为完整不滚动单屏，宠物与遥测徽章无裁切或互相遮挡。
   - 验证在 `prefers-reduced-motion: reduce` 环境下动画仍能按预期运行关键状态（不退化成静止死图）。
