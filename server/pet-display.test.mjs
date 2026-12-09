import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_V2_PET_HASH,
  DEFAULT_V2_PET_URL,
  PET_ANIMATIONS,
  petAnimationForState,
  petFrameAtElapsed,
  petFramePosition,
  petPlaybackForState,
  petSpriteKey,
  petSpriteGrid,
  resolveDisplayMachineSelection,
  resolveDisplayPet,
  resolvePetSpriteUrl,
  selectDisplayMachine,
  selectedMachineIdForFollowMode,
  shouldReducePetMotion,
} from "../src/pet-display.mjs";

test("fixed pet display keeps the explicitly selected machine", () => {
  const machines = [
    machine("primary", "Primary", "live", "2026-07-25T00:00:10.000Z"),
    machine("wife", "Wife", "live", "2026-07-25T00:00:00.000Z"),
  ];

  assert.equal(selectDisplayMachine(machines, "wife", "fixed").machineId, "wife");
});

test("automatic pet display follows the most recent live machine", () => {
  const machines = [
    machine("stale", "Stale", "stale", "2026-07-25T00:00:30.000Z"),
    machine("older-live", "Older", "live", "2026-07-25T00:00:10.000Z"),
    machine("newer-live", "Newer", "live", "2026-07-25T00:00:20.000Z"),
  ];

  assert.equal(selectDisplayMachine(machines, "stale", "auto").machineId, "newer-live");
});

test("fixed pet display does not switch when the selected machine is unavailable", () => {
  const machines = [
    machine("newer-live", "Newer", "live", "2026-07-25T00:00:20.000Z"),
  ];

  assert.equal(selectDisplayMachine(machines, "wife", "fixed"), null);
});

test("fixing automatic follow captures the machine currently on screen", () => {
  assert.equal(
    selectedMachineIdForFollowMode("older-live", { machineId: "newer-live" }, "fixed"),
    "newer-live",
  );
  assert.equal(
    selectedMachineIdForFollowMode("older-live", { machineId: "newer-live" }, "auto"),
    "older-live",
  );
});

test("automatic pet display prefers working hosts over idle hosts with newer heartbeats", () => {
  const machines = [
    machine("shuting-macbook-pro", "Shuting的MacBook Pro", "live", "2026-12-10T00:00:22.000Z", {
      tps: 0,
      activeSessions: 0,
      petState: "idle",
    }),
    machine("gaofeng-mini", "Gaofeng-Mini", "live", "2026-12-10T00:00:18.000Z", {
      tps: 0,
      activeSessions: 0,
      harnesses: { antigravity: { tps: 36_480, activeSessions: 3, requests: 10 } },
      petState: "running",
    }),
  ];

  assert.equal(selectDisplayMachine(machines, "shuting-macbook-pro", "auto").machineId, "gaofeng-mini");
});

test("automatic pet display prioritizes waiting live host while fixed mode stays locked", () => {
  const machines = [
    machine("gaofeng-mini", "Gaofeng-Mini", "live", "2026-12-10T00:00:18.000Z", {
      tps: 42_000,
      activeSessions: 2,
      petState: "running",
    }),
    machine("shuting-macbook-pro", "Shuting的MacBook Pro", "live", "2026-12-10T00:00:10.000Z", {
      tps: 0,
      activeSessions: 1,
      petState: "waiting",
    }),
  ];

  assert.equal(selectDisplayMachine(machines, "gaofeng-mini", "auto").machineId, "shuting-macbook-pro");
  assert.equal(selectDisplayMachine(machines, "gaofeng-mini", "fixed").machineId, "gaofeng-mini");
});

test("automatic pet display sticks to current idle live host instead of bouncing on heartbeats", () => {
  const machines = [
    machine("gaofeng-mini", "Gaofeng-Mini", "live", "2026-12-10T00:00:10.000Z", {
      tps: 0,
      activeSessions: 0,
      petState: "idle",
    }),
    machine("shuting-macbook-pro", "Shuting的MacBook Pro", "live", "2026-12-10T00:00:22.000Z", {
      tps: 0,
      activeSessions: 0,
      petState: "idle",
    }),
  ];

  assert.equal(selectDisplayMachine(machines, "gaofeng-mini", "auto").machineId, "gaofeng-mini");
});

test("resolveDisplayMachineSelection preserves pinned machine across transient offline fallback", () => {
  const mini = machine("gaofeng-mini", "Gaofeng-Mini", "live", "2026-12-10T00:00:18.000Z", {
    tps: 32_000,
    activeSessions: 2,
    petState: "running",
  });
  const mbp = machine("shuting-macbook-pro", "Shuting的MacBook Pro", "live", "2026-12-10T00:00:22.000Z", {
    tps: 0,
    activeSessions: 0,
    petState: "idle",
  });

  const missingPinned = resolveDisplayMachineSelection([mbp], "gaofeng-mini", "fixed");
  assert.equal(missingPinned.pinnedMissing, true);
  assert.equal(missingPinned.pinnedMachineId, "gaofeng-mini");
  assert.equal(missingPinned.machine.machineId, "shuting-macbook-pro");

  const recoveredPinned = resolveDisplayMachineSelection([mbp, mini], "gaofeng-mini", "fixed");
  assert.equal(recoveredPinned.pinnedMissing, false);
  assert.equal(recoveredPinned.pinnedMachineId, "gaofeng-mini");
  assert.equal(recoveredPinned.machine.machineId, "gaofeng-mini");
});

test("uses only trusted content-addressed sprite URLs and invalidates on pet updates", () => {
  const firstHash = "a".repeat(64);
  const secondHash = "b".repeat(64);
  const first = {
    id: "lab-owl",
    assetHash: firstHash,
    assetUrl: `/api/v1/pets/${firstHash}.webp`,
    spriteVersionNumber: 2,
  };
  const second = {
    ...first,
    assetHash: secondHash,
    assetUrl: `/api/v1/pets/${secondHash}.webp`,
    spriteVersionNumber: 3,
  };
  const host = { machineId: "wife" };

  assert.equal(resolvePetSpriteUrl(first), first.assetUrl);
  const directAssetUrl = `http://192.168.1.8:47321/api/v1/pets/${firstHash}.webp`;
  assert.equal(
    resolvePetSpriteUrl({
      ...first,
      assetUrl: directAssetUrl,
      assetUrlTrustedOrigin: true,
    }),
    directAssetUrl,
  );
  assert.equal(resolvePetSpriteUrl({ ...first, assetUrl: directAssetUrl }), null);
  assert.notEqual(petSpriteKey(host, first), petSpriteKey(host, second));
  assert.equal(resolvePetSpriteUrl({ ...first, assetUrl: "https://tracker.invalid/pet.webp" }), null);
  assert.equal(
    resolvePetSpriteUrl({ ...first, assetUrl: `/api/v1/pets/${secondHash}.webp` }),
    null,
  );
});

test("keeps the bundled Ledger Owl URL for old machine state and resolves v2 bundled URL", () => {
  assert.equal(
    resolvePetSpriteUrl({ id: "ledger-owl", assetHash: null, spriteVersionNumber: 1 }),
    "/pets/ledger-owl/spritesheet.webp",
  );
  assert.equal(
    resolvePetSpriteUrl({ id: "ledger-owl", assetHash: DEFAULT_V2_PET_HASH, spriteVersionNumber: 2 }),
    DEFAULT_V2_PET_URL,
  );
});

test("resolveDisplayPet strictly preserves per-computer pets including v1 rabbit and syncing assets while upgrading only legacy bundled owls", () => {
  const customHash = "c".repeat(64);
  const rabbitHash = "d".repeat(64);
  const workstationNoPet = {
    machineId: "workstation",
    machineName: "Workstation",
    status: "live",
    generatedAt: "2026-12-05T00:00:10.000Z",
    oneMinute: { tps: 185, requests: 4 },
    activeSessions: 2,
    pet: null,
  };
  const mbpLegacyOwl = {
    machineId: "mbp-i9",
    machineName: "MBP i9",
    status: "live",
    generatedAt: "2026-12-05T00:00:10.000Z",
    oneMinute: { tps: 0, requests: 0 },
    activeSessions: 0,
    pet: {
      id: "ledger-owl",
      displayName: "Ledger Owl",
      spriteVersionNumber: 1,
      assetHash: null,
      assetUrl: "/pets/ledger-owl/spritesheet.webp",
      state: "idle",
    },
  };
  const rabbitHost = {
    machineId: "studio-laptop",
    machineName: "Studio Laptop",
    status: "live",
    generatedAt: "2026-12-05T00:00:10.000Z",
    pet: {
      id: "rabbit",
      displayName: "兔子",
      spriteVersionNumber: 1,
      assetHash: rabbitHash,
      assetUrl: `/api/v1/pets/${rabbitHash}.webp`,
      state: "running",
    },
  };
  const rabbitSyncing = {
    machineId: "studio-syncing",
    machineName: "Studio Laptop",
    status: "live",
    generatedAt: "2026-12-05T00:00:10.000Z",
    pet: {
      id: "rabbit",
      displayName: "兔子",
      spriteVersionNumber: 1,
      assetHash: rabbitHash,
      assetUrl: null,
      state: "idle",
    },
  };
  const customHost = {
    machineId: "m4max",
    machineName: "MBP M4 Max",
    status: "live",
    generatedAt: "2026-12-05T00:00:10.000Z",
    pet: {
      id: "cyber-fox",
      displayName: "Cyber Fox",
      spriteVersionNumber: 2,
      assetHash: customHash,
      assetUrl: `/api/v1/pets/${customHash}.webp`,
      state: "review",
    },
  };

  const resolvedWs = resolveDisplayPet(workstationNoPet);
  assert.equal(resolvedWs.spriteUrl, DEFAULT_V2_PET_URL);
  assert.equal(resolvedWs.pet.spriteVersionNumber, 2);
  assert.equal(resolvedWs.pet.state, "running");

  const resolvedLegacy = resolveDisplayPet(mbpLegacyOwl);
  assert.equal(resolvedLegacy.spriteUrl, DEFAULT_V2_PET_URL);
  assert.equal(resolvedLegacy.pet.spriteVersionNumber, 2);
  assert.equal(resolvedLegacy.pet.state, "idle");

  const resolvedRabbit = resolveDisplayPet(rabbitHost);
  assert.equal(resolvedRabbit.pet.id, "rabbit");
  assert.equal(resolvedRabbit.pet.displayName, "兔子");
  assert.equal(resolvedRabbit.pet.spriteVersionNumber, 1);
  assert.equal(resolvedRabbit.spriteUrl, `/api/v1/pets/${rabbitHash}.webp`);

  const resolvedSyncing = resolveDisplayPet(rabbitSyncing);
  assert.equal(resolvedSyncing.pet.id, "rabbit");
  assert.equal(resolvedSyncing.pet.displayName, "兔子");
  assert.equal(resolvedSyncing.spriteUrl, null);

  const resolvedCustom = resolveDisplayPet(customHost);
  assert.equal(resolvedCustom.pet.id, "cyber-fox");
  assert.equal(resolvedCustom.spriteUrl, `/api/v1/pets/${customHash}.webp`);
});

test("maps standard animation rows correctly in v1 and v2 atlases", () => {
  const v1 = petSpriteGrid({ spriteVersionNumber: 1 });
  const v2 = petSpriteGrid({ spriteVersionNumber: 2 });

  assert.equal(v1.backgroundSize, "800% 900%");
  assert.equal(v1.columnPosition(0), "0%");
  assert.equal(v1.columnPosition(7), "100%");
  assert.equal(v1.rowPosition(8), "100%");
  assert.equal(v1.sheetHeight, "900%");
  assert.equal(v1.rowOffset(7), "-700%");
  assert.equal(v2.backgroundSize, "800% 1100%");
  assert.equal(v2.rowPosition(8), "80%");
  assert.equal(v2.sheetHeight, "1100%");
});

test("uses the Codex frame timing contract for every projected pet state", () => {
  assert.deepEqual(PET_ANIMATIONS.idle, {
    name: "idle",
    row: 0,
    frameDurations: [280, 110, 110, 140, 140, 320],
    duration: 1100,
  });
  assert.deepEqual(PET_ANIMATIONS.failed, {
    name: "failed",
    row: 5,
    frameDurations: [140, 140, 140, 140, 140, 140, 140, 240],
    duration: 1220,
  });
  assert.deepEqual(PET_ANIMATIONS.waiting, {
    name: "waiting",
    row: 6,
    frameDurations: [150, 150, 150, 150, 150, 260],
    duration: 1010,
  });
  assert.deepEqual(PET_ANIMATIONS.running, {
    name: "running",
    row: 7,
    frameDurations: [120, 120, 120, 120, 120, 220],
    duration: 820,
  });
  assert.deepEqual(PET_ANIMATIONS.review, {
    name: "review",
    row: 8,
    frameDurations: [150, 150, 150, 150, 150, 280],
    duration: 1030,
  });
  assert.equal(petAnimationForState("unknown"), PET_ANIMATIONS.idle);
});

test("keeps every projected pet state in its own animation loop", () => {
  const idle = petPlaybackForState("idle");
  assert.equal(idle.frames.length, 6);
  assert.equal(idle.durationMs, 6600);
  assert.equal(idle.loopStartIndex, 0);
  assert.deepEqual(idle.frames[0], {
    rowIndex: 0,
    columnIndex: 0,
    frameDurationMs: 1680,
  });
  assert.deepEqual(idle.frames[5], {
    rowIndex: 0,
    columnIndex: 5,
    frameDurationMs: 1920,
  });

  for (const state of ["jumping", "failed", "waiting", "running", "review", "waving"]) {
    const playback = petPlaybackForState(state);
    const animation = PET_ANIMATIONS[state];
    assert.equal(playback.frames.length, animation.frameDurations.length);
    assert.equal(playback.durationMs, animation.duration);
    assert.equal(playback.loopStartIndex, 0);
    assert.ok(playback.frames.every((frame) => frame.rowIndex === animation.row));
  }

  const reduced = petPlaybackForState("running", true);
  assert.equal(reduced.frames.length, 1);
  assert.equal(reduced.loopStartIndex, null);
  assert.deepEqual(reduced.frames[0], petPlaybackForState("running").frames[0]);
});

test("uses Codex background-position math for sprite frames", () => {
  assert.equal(
    petFramePosition({ rowIndex: 7, columnIndex: 5 }, { spriteVersionNumber: 2 }),
    "71.42857142857143% 70%",
  );
  assert.equal(
    petFramePosition({ rowIndex: 8, columnIndex: 7 }, { spriteVersionNumber: 1 }),
    "100% 100%",
  );
});

test("dedicated kiosk keeps the pet moving when Android animations are disabled", () => {
  assert.equal(shouldReducePetMotion("Chrome", true), true);
  assert.equal(shouldReducePetMotion("Chrome AmbientOpsKiosk/1.1", true), false);
  assert.equal(shouldReducePetMotion("Chrome", false), false);
});

test("locates playback frames from absolute elapsed time and catches up after throttling", () => {
  const running = petPlaybackForState("running");

  assert.equal(petFrameAtElapsed(running, -1), 0);
  assert.equal(petFrameAtElapsed(running, 119), 0);
  assert.equal(petFrameAtElapsed(running, 120), 1);
  assert.equal(petFrameAtElapsed(running, 599), 4);
  assert.equal(petFrameAtElapsed(running, 600), 5);
  assert.equal(petFrameAtElapsed(running, 819), 5);
  assert.equal(petFrameAtElapsed(running, 820), 0);
  assert.equal(petFrameAtElapsed(running, (820 * 12) + 360), 3);
  assert.equal(petFrameAtElapsed(running, (820 * 10_000) + 600), 5);

  const waiting = petPlaybackForState("waiting");
  assert.equal(petFrameAtElapsed(waiting, (1010 * 500) + 300), 2);

  const idle = petPlaybackForState("idle");
  assert.equal(idle.durationMs, 6600);
  assert.equal(petFrameAtElapsed(idle, 6599), 5);
  assert.equal(petFrameAtElapsed(idle, 6600), 0);

  const reduced = petPlaybackForState("running", true);
  assert.equal(petFrameAtElapsed(reduced, 600), 0);
});

function machine(machineId, machineName, status, generatedAt, options = {}) {
  return {
    machineId,
    machineName,
    status,
    generatedAt,
    oneMinute: { tps: options.tps ?? 0 },
    activeSessions: options.activeSessions ?? 0,
    ...(options.harnesses ? { harnesses: options.harnesses } : {}),
    ...(options.petState ? { pet: { state: options.petState } } : {}),
  };
}
