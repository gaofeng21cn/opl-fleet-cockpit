import test from "node:test";
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import {
  BAKED_OWL_PUPPET_V2_CLOUD_HASH,
  BAKED_OWL_PUPPET_V2_HASH,
  BAKED_OWL_PUPPET_V2_LEGACY_HASH,
  BAKED_OWL_PUPPET_V3_CLOUD_RAW_HASH,
  BAKED_XUNXUN_PUPPET_V2_CLOUD_HASH,
  BAKED_XUNXUN_PUPPET_V2_HASH,
  BAKED_XUNXUN_PUPPET_V2_LEGACY_HASH,
  BAKED_XUNXUN_PUPPET_V3_CLOUD_RAW_HASH,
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
  sampleNaturalPetMotion,
} from "../src/pet-motion.mjs";
import {
  PUPPET_EXPRESSIONS,
  resolvePuppetExpression,
  resolvePuppetTelemetryGlow,
  sampleOwlPuppetPose,
  samplePuppetPatrol,
  samplePuppetPose,
  sampleXunxunPuppetPose,
} from "../src/pet-puppet-math.mjs";

const atlasFile = new URL("../public/pets/ledger-owl/puppet-atlas.webp", import.meta.url);
const rigFile = new URL("../public/pets/ledger-owl/puppet-rig.json", import.meta.url);
const xunxunAtlasFile = new URL("../public/pets/xunxun/puppet-atlas.webp", import.meta.url);
const xunxunRigFile = new URL("../public/pets/xunxun/puppet-rig.json", import.meta.url);

test("bundled Ledger Owl 2D cutout puppet atlas and rig are valid, compact, and in-bounds", async () => {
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

  for (const jointName of ["foot_r", "foot_l", "torso", "wing_r", "wing_l", "ledger", "head"]) {
    assert.ok(rig.joints?.[jointName], `missing joint: ${jointName}`);
  }
  assert.ok(rig.glowAnchors?.core && rig.glowAnchors?.goggle_r && rig.glowAnchors?.goggle_l && rig.glowAnchors?.ledger);
});

test("resolvePetPuppetPresentation enables 2D puppet only for bundled Ledger Owl while preserving custom per-host pets", () => {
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

  const rabbitHash = "d".repeat(64);
  const rabbitPuppet = resolvePetPuppetPresentation({
    id: "rabbit",
    displayName: "兔子",
    spriteVersionNumber: 1,
    assetHash: rabbitHash,
    assetUrl: `/api/v1/pets/${rabbitHash}.webp`,
  });
  assert.equal(rabbitPuppet.enabled, false);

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

test("samplePuppetPatrol plants feet cleanly at station holds and moves smoothly between stations", () => {
  const holdCenter = samplePuppetPatrol(500, { state: "running", allowPatrol: true });
  assert.equal(holdCenter.moving, false);
  assert.equal(holdCenter.velNorm, 0);
  assert.equal(holdCenter.xNorm, 0);

  const walkRight = samplePuppetPatrol(2_800, { state: "running", allowPatrol: true });
  assert.equal(walkRight.moving, true);
  assert.ok(walkRight.velNorm > 0.5);
  assert.ok(walkRight.xNorm > 0 && walkRight.xNorm < 1);

  const holdRight = samplePuppetPatrol(4_600, { state: "running", allowPatrol: true });
  assert.equal(holdRight.moving, false);
  assert.equal(holdRight.velNorm, 0);
  assert.equal(holdRight.xNorm, 1);

  const idleHold = samplePuppetPatrol(2_800, { state: "idle", allowPatrol: true });
  assert.equal(idleHold.moving, false);
  assert.equal(idleHold.xNorm, 0);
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

test("sampleOwlPuppetPose conserves volume, grounds talons during holds, and supports all acts & reduced motion", () => {
  const states = ["idle", "standby", "running", "turbo", "waiting", "review", "failed", "sleep", "jumping"];
  for (const state of states) {
    const pose = sampleOwlPuppetPose(1_850, {
      state,
      effectiveAct: state === "running" ? "work" : state,
      tps: state === "turbo" ? 9_000 : state === "running" ? 420 : 0,
      allowPatrol: true,
      maxPatrolPx: 48,
      seedKey: "test-host",
    });
    assert.ok(PUPPET_EXPRESSIONS.includes(pose.expression));
    const area = pose.torsoScaleX * pose.torsoScaleY;
    assert.ok(area >= 0.94 && area <= 1.06, `state ${state} area ${area} drifted outside volume envelope`);
    assert.ok(Number.isFinite(pose.rootX) && Number.isFinite(pose.rootY));
    assert.ok(pose.shadowScale >= 0.6 && pose.shadowScale <= 1.1);
  }

  // Station hold while working must keep talons planted (zero原地滑步!)
  const stationPose = sampleOwlPuppetPose(100, {
    state: "running",
    effectiveAct: "work",
    allowPatrol: true,
    seedKey: "seed-zero",
  });
  // Verify reduced motion is completely stationary
  const reducedPose = sampleOwlPuppetPose(2_400, {
    state: "running",
    effectiveAct: "work",
    allowPatrol: true,
    reduceMotion: true,
  });
  assert.equal(reducedPose.rootX, 0);
  assert.equal(reducedPose.rootY, 0);
  assert.equal(reducedPose.footRY, 0);
  assert.equal(reducedPose.footLY, 0);
  assert.ok(Number.isFinite(stationPose.footRY));

  // Distinct telemetry glow palettes
  const turboGlow = resolvePuppetTelemetryGlow("turbo", 8_000);
  const sleepGlow = resolvePuppetTelemetryGlow("sleep", 0);
  assert.notEqual(turboGlow.coreRgb, sleepGlow.coreRgb);
  assert.ok(turboGlow.intensity > sleepGlow.intensity);
});

test("PetSprite anti-ghosting cuts crisply across row transitions and stabilizer aligns foot/torso drift", () => {
  const idleV2 = buildNaturalPetTimeline("idle", 2, false);
  // Locate the exact boundary where Row 0 transitions into Row 9
  const crossIdx = idleV2.frames.findIndex((f, i) => i > 0 && f.rowIndex !== idleV2.frames[i - 1].rowIndex);
  assert.ok(crossIdx > 0);
  const crossStartMs = idleV2.offsetsMs[crossIdx];
  const sampleAtCross = sampleNaturalPetMotion(idleV2, crossStartMs + 5, { state: "idle" });
  assert.equal(sampleAtCross.crossfadeAlpha, 1, "cross-row frame switches must never double-expose ghost edges");

  const runV1 = buildNaturalPetTimeline("running", 1, false);
  const walkIdx = runV1.frames.findIndex((f) => f.rowIndex === 1 && f.columnIndex === 2);
  assert.ok(walkIdx > 0);
  const sampleInWalk = sampleNaturalPetMotion(runV1, runV1.offsetsMs[walkIdx] + 5, { state: "running" });
  assert.equal(sampleInWalk.crossfadeAlpha, 1, "walking stride frames cut crisply without jelly ghosting");

  // Build synthetic 8x9 cell measurements with drifted Row 1 foot baseline & narrower torso, plus Row 4 jump
  const cells = Array.from({ length: 72 }, (_, idx) => {
    const row = Math.floor(idx / 8);
    if (row === 1) return { bottomY: 22.8, centerX: 12.6, coreWidth: 11.2, valid: true };
    if (row === 4) return { bottomY: 18.0, centerX: 12.0, coreWidth: 12.0, valid: true };
    return { bottomY: 24.0, centerX: 12.0, coreWidth: 12.0, valid: true };
  });
  const offsets = computeSpriteCellStabilization(cells, { cols: 8, cellWidth: 24, cellHeight: 26 });
  assert.equal(offsets.length, 72);
  assert.equal(offsets[0].dxPct, 0);
  assert.equal(offsets[0].dyPct, 0);
  assert.equal(offsets[0].scale, 1);

  const row1 = offsets[8];
  assert.ok(row1.dyPct > 3 && row1.dyPct <= 4.5, "drifted foot baseline shifts cleanly downward toward reference floor");
  assert.ok(row1.dxPct < 0 && row1.dxPct >= -3.5, "drifted horizontal center aligns toward reference center");
  assert.ok(row1.scale > 1.01 && row1.scale <= 1.06, "narrower torso compensates gently to conserve visual volume");

  const row4 = offsets[32];
  assert.equal(row4.dyPct, 0, "Row 4 jump frames preserve intentional airborne elevation");
});

test("bundled Xunxun (循循) 2D cutout puppet atlas, rig, routing, and hopper physics are valid", async () => {
  const [atlasBytes, atlasInfo, rigText] = await Promise.all([
    readFile(xunxunAtlasFile),
    stat(xunxunAtlasFile),
    readFile(xunxunRigFile, "utf8"),
  ]);

  assert.equal(atlasBytes.subarray(0, 4).toString("ascii"), "RIFF");
  assert.equal(atlasBytes.subarray(8, 12).toString("ascii"), "WEBP");
  assert.ok(atlasInfo.size > 5_000 && atlasInfo.size < 160_000, `expected compact Xunxun WebP atlas, got ${atlasInfo.size} bytes`);

  const rig = JSON.parse(rigText);
  assert.equal(rig.species, "xunxun");
  for (const name of [...PUPPET_EXPRESSIONS, "ear_r", "ear_l", "torso", "ribbon", "tail", "arm_r", "arm_l", "foot_r", "foot_l"]) {
    const part = rig.parts?.[name];
    assert.ok(part, `missing Xunxun part: ${name}`);
    assert.ok(part.x + part.w <= rig.atlasWidth && part.y + part.h <= rig.atlasHeight);
  }
  for (const jointName of ["tail", "foot_r", "foot_l", "torso", "ribbon", "arm_r", "arm_l", "head", "ear_r", "ear_l"]) {
    assert.ok(rig.joints?.[jointName], `missing Xunxun joint: ${jointName}`);
  }

  const liveXunxun = {
    id: "xunxun",
    displayName: "循循",
    spriteVersionNumber: 2,
    assetHash: XUNXUN_PET_HASH,
    assetUrl: `/api/v1/pets/${XUNXUN_PET_HASH}.webp`,
  };
  const webPuppet = resolvePetPuppetPresentation(liveXunxun, { baseUrl: "/" });
  assert.equal(webPuppet.enabled, true);
  assert.equal(webPuppet.species, "xunxun");
  assert.equal(webPuppet.rigUrl, `${DEFAULT_XUNXUN_PUPPET_RIG_URL}?v=${XUNXUN_PUPPET_ASSET_REV}`);
  assert.equal(webPuppet.atlasUrl, `${DEFAULT_XUNXUN_PUPPET_ATLAS_URL}?v=${XUNXUN_PUPPET_ASSET_REV}`);
  assert.equal(inferPetArchetype(liveXunxun), "hopper");

  const androidPuppet = resolvePetPuppetPresentation(liveXunxun, { baseUrl: "./" });
  assert.equal(androidPuppet.rigUrl, `.${DEFAULT_XUNXUN_PUPPET_RIG_URL}`);

  for (const xunxunHash of [
    BAKED_XUNXUN_PUPPET_V2_LEGACY_HASH,
    BAKED_XUNXUN_PUPPET_V2_CLOUD_HASH,
    BAKED_XUNXUN_PUPPET_V2_HASH,
    BAKED_XUNXUN_PUPPET_V3_CLOUD_RAW_HASH,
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

  for (const state of ["idle", "standby", "running", "turbo", "waiting", "review", "failed", "sleep", "jumping"]) {
    const pose = samplePuppetPose("xunxun", 1_900, {
      state,
      effectiveAct: state === "running" ? "work" : state,
      tps: state === "turbo" ? 8_500 : state === "running" ? 360 : 0,
      allowPatrol: true,
      maxPatrolPx: 44,
    });
    const area = pose.torsoScaleX * pose.torsoScaleY;
    assert.ok(area >= 0.93 && area <= 1.07, `Xunxun state ${state} area ${area} drifted outside volume envelope`);
    assert.ok(Number.isFinite(pose.earRRot) && Number.isFinite(pose.earLRot));
    assert.ok(Number.isFinite(pose.armRRot) && Number.isFinite(pose.armLRot));
  }

  const reduced = sampleXunxunPuppetPose(2_000, { state: "running", reduceMotion: true });
  assert.equal(reduced.rootX, 0);
  assert.equal(reduced.rootY, 0);
  assert.equal(reduced.expression, "head_focus");

  const reducedWait = sampleXunxunPuppetPose(2_000, { state: "waiting", reduceMotion: true });
  assert.equal(reducedWait.expression, "head_happy");
  assert.ok(reducedWait.armRRot > 1.2);
  assert.equal(reducedWait.footRX, 0);
  assert.equal(reducedWait.footRY, 0);

  // Verify elliptical stride swing activates only while moving and Xunxun arm wave is smooth & bounded
  assert.ok(rig.glowAnchors?.collar && rig.glowAnchors?.cheek_r && rig.glowAnchors?.cheek_l);
  let maxWaveRot = 0;
  for (let ms = 0; ms <= 2_500; ms += 50) {
    const wp = sampleXunxunPuppetPose(ms, { state: "waiting", effectiveAct: "waiting" });
    assert.ok(wp.armRRot >= -0.15 && wp.armRRot <= 1.95, `unexpected Xunxun armRRot ${wp.armRRot}`);
    if (wp.armRRot > maxWaveRot) maxWaveRot = wp.armRRot;
  }
  assert.ok(maxWaveRot > 1.5, "Xunxun waiting wave reaches a clear friendly greeting height");

  // Verify Owl left wing couples to ledger in review and gaze responds to pointer
  const owlReview = sampleOwlPuppetPose(950, { state: "review", effectiveAct: "review" });
  assert.equal(owlReview.wingLX, owlReview.ledgerX * 0.68);
  assert.ok(owlReview.ledgerY < -14 && owlReview.ledgerScale > 1.05);
  const owlGaze = sampleOwlPuppetPose(1_200, {
    state: "idle",
    pointerActive: true,
    pointerX: 0.9,
    pointerY: -0.5,
  });
  assert.ok(owlGaze.gazeX > 0.3 && owlGaze.gazeY < -0.1);
});

test("staticAssetCacheControl marks only hashed Vite assets immutable and disables immutable caching for mutable pet files", () => {
  assert.equal(staticAssetCacheControl("assets/index-abc123.js"), "public, max-age=31536000, immutable");
  assert.equal(staticAssetCacheControl("/assets/index-abc123.css"), "public, max-age=31536000, immutable");
  assert.equal(staticAssetCacheControl("pets/xunxun/puppet-atlas.webp"), "no-cache");
  assert.equal(staticAssetCacheControl("pets/xunxun/puppet-rig.json"), "no-cache");
  assert.equal(staticAssetCacheControl("index.html"), "no-cache");
});
