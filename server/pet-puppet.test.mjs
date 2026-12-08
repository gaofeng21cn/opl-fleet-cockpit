import test from "node:test";
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import {
  BAKED_OWL_PUPPET_V2_CLOUD_HASH,
  BAKED_OWL_PUPPET_V2_HASH,
  BAKED_OWL_PUPPET_V2_LEGACY_HASH,
  BAKED_OWL_PUPPET_V3_CLOUD_RAW_HASH,
  BAKED_OWL_PUPPET_V4_FLIGHT_HASH,
  BAKED_XUNXUN_PUPPET_V2_CLOUD_HASH,
  BAKED_XUNXUN_PUPPET_V2_HASH,
  BAKED_XUNXUN_PUPPET_V2_LEGACY_HASH,
  BAKED_XUNXUN_PUPPET_V3_CLOUD_RAW_HASH,
  BAKED_XUNXUN_PUPPET_V4_GALLOP_HASH,
  DEFAULT_OWL_PUPPET_ATLAS_URL,
  DEFAULT_OWL_PUPPET_RIG_URL,
  DEFAULT_V2_PET_HASH,
  DEFAULT_XUNXUN_PUPPET_ATLAS_URL,
  DEFAULT_XUNXUN_PUPPET_RIG_URL,
  GAOFENG_CLOUD_OWL_PET_ID,
  OWL_PUPPET_ASSET_REV,
  SHUTING_CLOUD_XUNXUN_PET_ID,
  XUNXUN_PET_HASH,
  XUNXUN_PUPPET_ASSET_REV,
  resolveDisplayPet,
  resolvePetPuppetPresentation,
} from "../src/pet-display.mjs";
import { staticAssetCacheControl } from "./http-response.mjs";
import {
  buildNaturalPetTimeline,
  computeSpriteCellStabilization,
  inferPetArchetype,
  resolveEffectivePetAct,
  resolvePetWorkMode,
  sampleNaturalPetMotion,
} from "../src/pet-motion.mjs";
import {
  PUPPET_EXPRESSIONS,
  PUPPET_WORK_MODES,
  resolvePuppetExpression,
  resolvePuppetTelemetryGlow,
  sampleMultitaskDispatch,
  sampleOwlPuppetPose,
  samplePuppetPatrol,
  samplePuppetPose,
  sampleXunxunPuppetPose,
} from "../src/pet-puppet-math.mjs";

const atlasFile = new URL("../public/pets/ledger-owl/puppet-atlas.webp", import.meta.url);
const rigFile = new URL("../public/pets/ledger-owl/puppet-rig.json", import.meta.url);
const xunxunAtlasFile = new URL("../public/pets/xunxun/puppet-atlas.webp", import.meta.url);
const xunxunRigFile = new URL("../public/pets/xunxun/puppet-rig.json", import.meta.url);

test("bundled Ledger Owl dual-stance 2D cutout puppet atlas and rig (including symmetrical flight wings) are valid and in-bounds", async () => {
  const [atlasBytes, atlasInfo, rigText] = await Promise.all([
    readFile(atlasFile),
    stat(atlasFile),
    readFile(rigFile, "utf8"),
  ]);

  assert.equal(atlasBytes.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(atlasBytes.subarray(8, 12).toString("ascii"), "WEBP");
  assert.ok(atlasInfo.size > 10_000 && atlasInfo.size < 200_000, `expected compact WebP atlas, got ${atlasInfo.size} bytes`);

  const rig = JSON.parse(rigText);
  assert.equal(rig.species, "ledger-owl");
  assert.ok(rig.atlasWidth > 0 && rig.atlasHeight > 0);
  assert.ok(rig.logicalWidth > 0 && rig.logicalHeight > 0);
  assert.ok(rig.groundY > 0 && rig.groundY < rig.logicalHeight);

  const expectedParts = [
    ...PUPPET_EXPRESSIONS,
    "torso",
    "wing_r",
    "wing_l",
    "wing_r_flight",
    "wing_l_flight",
    "ledger",
    "foot_r",
    "foot_l",
  ];
  for (const name of expectedParts) {
    const part = rig.parts?.[name];
    assert.ok(part, `missing puppet part: ${name}`);
    assert.ok(part.x >= 0 && part.y >= 0);
    assert.ok(part.w > 0 && part.h > 0);
    assert.ok(part.x + part.w <= rig.atlasWidth, `${name} exceeds atlasWidth`);
    assert.ok(part.y + part.h <= rig.atlasHeight, `${name} exceeds atlasHeight`);
    assert.ok(part.pivotX >= 0 && part.pivotX <= 1);
    assert.ok(part.pivotY >= 0 && part.pivotY <= 1);
  }

  for (const jointName of ["foot_r", "foot_l", "torso", "wing_r", "wing_l", "wing_r_flight", "wing_l_flight", "ledger", "head"]) {
    assert.ok(rig.joints?.[jointName], `missing joint: ${jointName}`);
  }
  assert.ok(rig.glowAnchors?.core && rig.glowAnchors?.goggle_r && rig.glowAnchors?.goggle_l && rig.glowAnchors?.ledger);
});

test("resolvePetPuppetPresentation enables 2D puppet for bundled & v4-baked Ledger Owl while preserving custom per-host pets", () => {
  const defaultHost = resolveDisplayPet({
    machineId: "ws",
    machineName: "Workstation",
    status: "live",
    generatedAt: "2026-12-06T00:00:00.000Z",
    oneMinute: { tps: 0, requests: 0 },
    activeSessions: 0,
    pet: null,
  });

  const webPuppet = resolvePetPuppetPresentation(defaultHost.pet, { baseUrl: "/" });
  assert.equal(webPuppet.enabled, true);
  assert.equal(webPuppet.rigUrl, `${DEFAULT_OWL_PUPPET_RIG_URL}?v=${OWL_PUPPET_ASSET_REV}`);
  assert.equal(webPuppet.atlasUrl, `${DEFAULT_OWL_PUPPET_ATLAS_URL}?v=${OWL_PUPPET_ASSET_REV}`);

  const androidPuppet = resolvePetPuppetPresentation(defaultHost.pet, { baseUrl: "./" });
  assert.equal(androidPuppet.enabled, true);
  assert.equal(androidPuppet.rigUrl, `.${DEFAULT_OWL_PUPPET_RIG_URL}`);
  assert.equal(androidPuppet.atlasUrl, `.${DEFAULT_OWL_PUPPET_ATLAS_URL}`);

  const customOwlHash = "e".repeat(64);
  const customUploadedOwl = resolvePetPuppetPresentation({
    id: "ledger-owl",
    displayName: "Custom Owl",
    spriteVersionNumber: 2,
    assetHash: customOwlHash,
    assetUrl: `/api/v1/pets/${customOwlHash}.webp`,
  });
  assert.equal(customUploadedOwl.enabled, false, "custom uploaded spritesheets stay on PetSprite");

  const bundledV2Owl = resolvePetPuppetPresentation({
    id: "ledger-owl",
    displayName: "Ledger Owl",
    spriteVersionNumber: 2,
    assetHash: DEFAULT_V2_PET_HASH,
    assetUrl: "/pets/ledger-owl/spritesheet-v2.webp",
  });
  assert.equal(bundledV2Owl.enabled, true);

  for (const owlHash of [
    BAKED_OWL_PUPPET_V2_LEGACY_HASH,
    BAKED_OWL_PUPPET_V2_CLOUD_HASH,
    BAKED_OWL_PUPPET_V2_HASH,
    BAKED_OWL_PUPPET_V3_CLOUD_RAW_HASH,
    BAKED_OWL_PUPPET_V4_FLIGHT_HASH,
  ]) {
    const syncedOwl = resolvePetPuppetPresentation({
      id: GAOFENG_CLOUD_OWL_PET_ID,
      displayName: "Ledger Owl",
      spriteVersionNumber: 2,
      assetHash: owlHash,
      assetUrl: `/api/v1/pets/${owlHash}.webp`,
    });
    assert.equal(syncedOwl.enabled, true);
    assert.equal(syncedOwl.species, "ledger-owl");
  }
});

test("pure animal-instinct dual-stance choreography eliminates lateral crab-walk and activates Owl flight + Xunxun gallop", () => {
  for (const state of ["running", "work", "turbo", "idle"]) {
    const p = samplePuppetPatrol(2_800, { state, allowPatrol: true });
    assert.equal(p.moving, false);
    assert.equal(p.xNorm, 0);
  }

  assert.equal(sampleMultitaskDispatch(0.15).look, 0);
  assert.equal(sampleMultitaskDispatch(0.56).look, 1);
  assert.equal(sampleMultitaskDispatch(0.84).look, -1);

  assert.equal(resolvePetWorkMode({ tps: 10, cpu: 90 }).workMode, "hardware_hot");
  assert.equal(resolvePetWorkMode({ tps: 400, reasonPercent: 32 }).workMode, "thinking");
  assert.equal(resolvePetWorkMode({ tps: 400, sessions: 3 }).workMode, "multitask");
  assert.equal(resolvePetWorkMode({ tps: 400, sessions: 1 }).workMode, "coding");

  const heavyCpuHost = resolveEffectivePetAct({
    status: "live",
    cpuPercent: 91,
    oneMinute: { tps: 0 },
    activeSessions: 0,
    pet: { state: "idle" },
  });
  assert.equal(heavyCpuHost.act, "work");
  assert.equal(heavyCpuHost.workMode, "hardware_hot");
  assert.equal(heavyCpuHost.label, "HEAVY CPU");

  for (const species of ["ledger-owl", "xunxun"]) {
    for (const workMode of PUPPET_WORK_MODES) {
      for (let ms = 0; ms <= 3_200; ms += 160) {
        const pose = samplePuppetPose(species, ms, {
          state: workMode === "coding" ? "turbo" : "running",
          effectiveAct: workMode === "coding" ? "turbo" : "work",
          workMode,
          tps: workMode === "coding" ? 7_200 : 1_400,
          sessions: workMode === "multitask" ? 4 : 1,
          cpu: workMode === "hardware_hot" ? 93 : 42,
          reasonPercent: workMode === "thinking" ? 45 : 8,
          seedKey: "animal-locomotion-test",
        });
        assert.equal(pose.rootX, 0, `${species} ${workMode} must never crab-walk horizontally`);
        assert.equal(pose.workMode, workMode);
        assert.equal(pose.holoActive, undefined);

        if (workMode === "thinking") {
          assert.equal(pose.stance, "upright");
          assert.equal(pose.windIntensity, 0);
        } else {
          assert.equal(pose.stance, "locomotion");
          assert.ok(pose.windIntensity > 0.3);
        }
      }
    }
  }
});

test("resolvePuppetExpression covers all 4 pixel-locked expressions and calm blink cadence", () => {
  assert.equal(resolvePuppetExpression(500, { state: "sleep" }), "head_blink");
  assert.equal(resolvePuppetExpression(500, { state: "jumping" }), "head_happy");
  assert.equal(resolvePuppetExpression(500, { state: "idle", pokedAgoMs: 200 }), "head_happy");
  assert.equal(resolvePuppetExpression(40, { state: "idle", seedOffsetMs: 0 }), "head_blink");
  assert.equal(resolvePuppetExpression(1_500, { state: "idle", seedOffsetMs: 0 }), "head_neutral");
  assert.equal(resolvePuppetExpression(1_500, { state: "running", seedOffsetMs: 0 }), "head_focus");
  assert.equal(resolvePuppetExpression(1_500, { state: "review", seedOffsetMs: 0 }), "head_focus");
});

test("sampleOwlPuppetPose & sampleXunxunPuppetPose express authentic avian flight, hare gallop, CoT listening, and headwind gale", () => {
  let minWingR = Infinity;
  let maxWingR = -Infinity;
  for (let ms = 0; ms <= 800; ms += 40) {
    const owlFly = sampleOwlPuppetPose(ms, { state: "turbo", effectiveAct: "turbo", workMode: "coding", tps: 8_200 });
    assert.equal(owlFly.stance, "locomotion");
    assert.ok(owlFly.rootY < -20);
    assert.equal(owlFly.flightWingLRot, -owlFly.flightWingRRot);
    assert.ok(owlFly.footRY > 12 && owlFly.footLY > 12);
    if (owlFly.flightWingRRot < minWingR) minWingR = owlFly.flightWingRRot;
    if (owlFly.flightWingRRot > maxWingR) maxWingR = owlFly.flightWingRRot;
  }
  assert.ok(maxWingR > 0.35 && minWingR < -0.35);

  const xunSprint = sampleXunxunPuppetPose(320, { state: "turbo", effectiveAct: "turbo", workMode: "coding", tps: 7_800 });
  const xunThink = sampleXunxunPuppetPose(320, { state: "running", effectiveAct: "work", workMode: "thinking", tps: 900, reasonPercent: 45 });
  assert.equal(xunSprint.stance, "locomotion");
  assert.ok(xunSprint.earRRot > 0.72 && xunSprint.earLRot > 0.62);
  assert.equal(xunThink.stance, "upright");
  assert.ok(xunThink.earLRot < -0.15);

  const owlHot = sampleOwlPuppetPose(600, { state: "running", effectiveAct: "work", workMode: "hardware_hot", cpu: 94 });
  assert.equal(owlHot.stance, "locomotion");
  assert.equal(owlHot.headwindMode, true);
  assert.ok(owlHot.windIntensity > 0.9);

  const turboGlow = resolvePuppetTelemetryGlow("turbo", 8_000, { workMode: "coding" });
  const hotGlow = resolvePuppetTelemetryGlow("work", 800, { workMode: "hardware_hot" });
  assert.ok(turboGlow.deskRgb.startsWith("36,"));
  assert.ok(hotGlow.deskRgb.startsWith("238,"));
});

test("PetSprite anti-ghosting cuts crisply across row transitions and stabilizer aligns foot/torso drift", () => {
  const idleV2 = buildNaturalPetTimeline("idle", 2, false);
  const crossIdx = idleV2.frames.findIndex((f, i) => i > 0 && f.rowIndex !== idleV2.frames[i - 1].rowIndex);
  assert.ok(crossIdx > 0);
  const crossStartMs = idleV2.offsetsMs[crossIdx];
  const sampleAtCross = sampleNaturalPetMotion(idleV2, crossStartMs + 5, { state: "idle" });
  assert.equal(sampleAtCross.crossfadeAlpha, 1);

  const cells = Array.from({ length: 72 }, (_, idx) => {
    const row = Math.floor(idx / 8);
    if (row === 1) return { bottomY: 22.8, centerX: 12.6, coreWidth: 11.2, valid: true };
    if (row === 4) return { bottomY: 18.0, centerX: 12.0, coreWidth: 12.0, valid: true };
    return { bottomY: 24.0, centerX: 12.0, coreWidth: 12.0, valid: true };
  });
  const offsets = computeSpriteCellStabilization(cells, { cols: 8, cellWidth: 24, cellHeight: 26 });
  assert.equal(offsets.length, 72);
  assert.equal(offsets[0].dxPct, 0);
  assert.equal(offsets[32].dyPct, 0);
});

test("bundled Xunxun (循循) dual-stance 2D cutout puppet atlas, rig (including 4-legged gallop cutouts), and binky jump are valid", async () => {
  const [atlasBytes, atlasInfo, rigText] = await Promise.all([
    readFile(xunxunAtlasFile),
    stat(xunxunAtlasFile),
    readFile(xunxunRigFile, "utf8"),
  ]);

  assert.equal(atlasBytes.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(atlasBytes.subarray(8, 12).toString("ascii"), "WEBP");
  assert.ok(atlasInfo.size > 5_000 && atlasInfo.size < 160_000);

  const rig = JSON.parse(rigText);
  assert.equal(rig.species, "xunxun");
  for (const name of [
    ...PUPPET_EXPRESSIONS,
    "ear_r", "ear_l", "torso", "ribbon", "tail", "arm_r", "arm_l", "foot_r", "foot_l",
    "run_torso", "run_fore", "run_hind",
  ]) {
    const part = rig.parts?.[name];
    assert.ok(part, `missing Xunxun part: ${name}`);
    assert.ok(part.x + part.w <= rig.atlasWidth && part.y + part.h <= rig.atlasHeight);
  }
  for (const jointName of [
    "tail", "foot_r", "foot_l", "torso", "ribbon", "arm_r", "arm_l", "head", "ear_r", "ear_l",
    "run_torso", "run_fore_l", "run_fore_r", "run_hind_l", "run_hind_r",
  ]) {
    assert.ok(rig.joints?.[jointName], `missing Xunxun joint: ${jointName}`);
  }

  for (const xunxunHash of [
    XUNXUN_PET_HASH,
    BAKED_XUNXUN_PUPPET_V2_LEGACY_HASH,
    BAKED_XUNXUN_PUPPET_V2_CLOUD_HASH,
    BAKED_XUNXUN_PUPPET_V2_HASH,
    BAKED_XUNXUN_PUPPET_V3_CLOUD_RAW_HASH,
    BAKED_XUNXUN_PUPPET_V4_GALLOP_HASH,
  ]) {
    const syncedXunxun = resolvePetPuppetPresentation({
      id: SHUTING_CLOUD_XUNXUN_PET_ID,
      displayName: "循循",
      spriteVersionNumber: 2,
      assetHash: xunxunHash,
      assetUrl: `/api/v1/pets/${xunxunHash}.webp`,
    });
    assert.equal(syncedXunxun.enabled, true);
    assert.equal(syncedXunxun.species, "xunxun");
  }
  assert.equal(inferPetArchetype({ id: "xunxun", displayName: "循循" }), "hopper");

  const doneLeap = sampleXunxunPuppetPose(620, { state: "jumping", effectiveAct: "done" });
  assert.equal(doneLeap.stance, "upright");
  assert.ok(doneLeap.rootY < -20);
});

test("staticAssetCacheControl marks only hashed Vite assets immutable and disables immutable caching for mutable pet files", () => {
  assert.equal(staticAssetCacheControl("assets/index-abc123.js"), "public, max-age=31536000, immutable");
  assert.equal(staticAssetCacheControl("/assets/index-abc123.css"), "public, max-age=31536000, immutable");
  assert.equal(staticAssetCacheControl("pets/xunxun/puppet-atlas.webp"), "no-cache");
  assert.equal(staticAssetCacheControl("pets/xunxun/puppet-rig.json"), "no-cache");
  assert.equal(staticAssetCacheControl("index.html"), "no-cache");
});
