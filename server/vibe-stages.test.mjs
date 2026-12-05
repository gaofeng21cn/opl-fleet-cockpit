import test from "node:test";
import assert from "node:assert/strict";
import {
  VIBE_SKINS,
  VIBE_SKIN_LABELS,
  nextVibeSkin,
  paintPetPedestal,
  paintVibeStage,
  resolveHiveTargets,
} from "../src/vibe-stages.mjs";
import { THEME_ORDER, themeCanvasPalette } from "../src/themes.mjs";

test("VIBE_SKINS includes hive, piglets, fleet, reactor, synth, and workbench with forward and reverse cycling", () => {
  assert.deepEqual(VIBE_SKINS, ["hive", "piglets", "fleet", "reactor", "synth", "workbench"]);
  assert.equal(VIBE_SKIN_LABELS.piglets, "PIGLETS");
  assert.equal(VIBE_SKIN_LABELS.fleet, "FLEET");
  assert.equal(nextVibeSkin("hive", 1), "piglets");
  assert.equal(nextVibeSkin("piglets", 1), "fleet");
  assert.equal(nextVibeSkin("hive", -1), "workbench");
  assert.equal(nextVibeSkin("fleet", -1), "piglets");
});

test("resolveHiveTargets separates idle stillness, ×N standby guard bees, foraging bees, and WAIT alert", () => {
  const palette = themeCanvasPalette("obsidian");
  const targets = resolveHiveTargets({
    scope: "fleet",
    nodes: [
      {
        id: "idle-node",
        machineId: "idle-node",
        name: "Quiet Mini",
        status: "live",
        petState: "idle",
        tps: 0,
        sessions: 0,
        intensity: 0,
        harnesses: {},
      },
      {
        id: "standby-node",
        machineId: "standby-node",
        name: "Standby Laptop",
        status: "live",
        petState: "idle",
        tps: 0,
        sessions: 2,
        intensity: 0.2,
        harnesses: {
          cromma_bees: { tps: 0, activeSessions: 2 },
        },
      },
      {
        id: "busy-node",
        machineId: "busy-node",
        name: "Primary Studio",
        status: "live",
        petState: "running",
        tps: 17041,
        sessions: 3,
        intensity: 0.9,
        harnesses: {
          antigravity: { tps: 13210, activeSessions: 2 },
          codex: { tps: 3831, activeSessions: 1 },
        },
      },
      {
        id: "wait-node",
        machineId: "wait-node",
        name: "Review Rig",
        status: "live",
        petState: "waiting",
        tps: 0,
        sessions: 1,
        intensity: 0.1,
        harnesses: {
          claude: { tps: 0, activeSessions: 1 },
        },
      },
    ],
  }, palette);

  assert.equal(targets.length, 4);

  // 0 TPS + 0 sessions => completely quiet, no foraging, no hovering
  assert.equal(targets[0].foraging, false);
  assert.equal(targets[0].hovering, false);
  assert.equal(targets[0].sub, "LIVE");

  // 0 TPS + 2 sessions => standby guard units only (`×2`, never `2 sess`)
  assert.equal(targets[1].foraging, false);
  assert.equal(targets[1].hovering, true);
  assert.equal(targets[1].sub, "×2");
  assert.equal(targets[1].satellites[0].short, "BEE");

  // 17k TPS => foraging corridor active with multi-harness colors sorted by TPS
  assert.equal(targets[2].foraging, true);
  assert.equal(targets[2].hovering, false);
  assert.equal(targets[2].sub, "17k");
  assert.equal(targets[2].satellites[0].short, "AGY");
  assert.equal(targets[2].satellites[1].short, "CDX");

  // Waiting node => amber WAIT callout
  assert.equal(targets[3].sub, "WAIT");
  assert.equal(targets[3].color, palette.warn);
});

function createStrictCanvasContext(recordedTexts = null) {
  const validateArgs = (method, minArgs, maxArgs, numericCount) => (...args) => {
    assert.ok(
      args.length >= minArgs && args.length <= maxArgs,
      `${method} expected ${minArgs}..${maxArgs} args, got ${args.length}`,
    );
    for (let index = 0; index < Math.min(numericCount, args.length); index += 1) {
      assert.equal(typeof args[index], "number", `${method} arg[${index}] must be number`);
      assert.ok(Number.isFinite(args[index]), `${method} arg[${index}] must be finite`);
    }
  };
  const createGradient = (method, expectedArgs) => (...args) => {
    validateArgs(method, expectedArgs, expectedArgs, expectedArgs)(...args);
    return {
      addColorStop(offset, color) {
        assert.equal(arguments.length, 2, "addColorStop requires 2 args");
        assert.ok(Number.isFinite(offset) && offset >= 0 && offset <= 1, `invalid color stop ${offset}`);
        assert.equal(typeof color, "string");
      },
    };
  };

  return {
    save() {},
    restore() {},
    beginPath() {},
    closePath() {},
    fill() {},
    stroke() {},
    clip() {},
    fillRect: validateArgs("fillRect", 4, 4, 4),
    strokeRect: validateArgs("strokeRect", 4, 4, 4),
    clearRect: validateArgs("clearRect", 4, 4, 4),
    moveTo: validateArgs("moveTo", 2, 2, 2),
    lineTo: validateArgs("lineTo", 2, 2, 2),
    quadraticCurveTo: validateArgs("quadraticCurveTo", 4, 4, 4),
    bezierCurveTo: validateArgs("bezierCurveTo", 6, 6, 6),
    arc: validateArgs("arc", 5, 6, 5),
    ellipse: validateArgs("ellipse", 7, 8, 7),
    roundRect: validateArgs("roundRect", 5, 5, 5),
    translate: validateArgs("translate", 2, 2, 2),
    scale: validateArgs("scale", 2, 2, 2),
    rotate: validateArgs("rotate", 1, 1, 1),
    setLineDash(segments) {
      assert.equal(arguments.length, 1, "setLineDash requires 1 arg");
      assert.ok(Array.isArray(segments), "setLineDash expects array");
    },
    fillText(text, x, y, maxWidth) {
      assert.ok(arguments.length === 3 || arguments.length === 4, `fillText got ${arguments.length} args`);
      assert.equal(typeof text, "string");
      assert.ok(Number.isFinite(x) && Number.isFinite(y));
      if (maxWidth !== undefined) assert.ok(Number.isFinite(maxWidth));
      if (Array.isArray(recordedTexts)) recordedTexts.push(text);
    },
    strokeText(text, x, y, maxWidth) {
      assert.ok(arguments.length === 3 || arguments.length === 4, `strokeText got ${arguments.length} args`);
      assert.equal(typeof text, "string");
      assert.ok(Number.isFinite(x) && Number.isFinite(y));
      if (maxWidth !== undefined) assert.ok(Number.isFinite(maxWidth));
    },
    drawImage: validateArgs("drawImage", 3, 9, 0),
    measureText(text) {
      return { width: String(text).length * 7 };
    },
    createLinearGradient: createGradient("createLinearGradient", 4),
    createRadialGradient: createGradient("createRadialGradient", 6),
  };
}

test("paintVibeStage renders piglets and fleet modes with interactive hitTargets and theme coherence", () => {
  const visual = {
    stateId: "active",
    activity: 0.78,
    score: 0.72,
    tps: 3250,
    overdrive: true,
    skinTransitionAgeMs: 90,
    arrivalAgeMs: 150,
    nodes: [
      {
        id: "m1",
        machineId: "m1",
        name: "Mac mini M5 Pro",
        status: "live",
        petState: "running",
        tps: 2400,
        sessions: 3,
        intensity: 0.85,
        harnesses: { codex: { tps: 1600, activeSessions: 2 }, antigravity: { tps: 800, activeSessions: 1 } },
      },
      {
        id: "m2",
        machineId: "m2",
        name: "Workstation",
        status: "live",
        petState: "idle",
        tps: 0,
        sessions: 2,
        intensity: 0,
        harnesses: { claude: { tps: 0, activeSessions: 2 } },
      },
      {
        id: "m3",
        machineId: "m3",
        name: "NUC Gateway",
        status: "live",
        petState: "idle",
        tps: 0,
        sessions: 0,
        intensity: 0,
        harnesses: {},
      },
    ],
  };

  for (const themeId of THEME_ORDER) {
    const palette = themeCanvasPalette(themeId);
    const pigTexts = [];
    const pigHits = [];
    paintVibeStage(
      createStrictCanvasContext(pigTexts),
      640,
      360,
      2450,
      { ...visual, scope: "fleet", skin: "piglets" },
      {},
      palette,
      pigHits,
    );
    assert.equal(pigHits.length, 3);
    assert.ok(pigTexts.includes("PIG PEN"));

    const fleetTexts = [];
    const fleetHits = [];
    paintVibeStage(
      createStrictCanvasContext(fleetTexts),
      640,
      360,
      2450,
      { ...visual, scope: "fleet", skin: "fleet" },
      {},
      palette,
      fleetHits,
    );
    assert.equal(fleetHits.length, 3);
    assert.ok(fleetTexts.includes("FLEET HQ"));
  }
});

test("paintVibeStage and paintPetPedestal invoke Canvas 2D APIs with valid arity across all skins and acts", () => {
  const palette = themeCanvasPalette("obsidian");
  const baseVisual = {
    stateId: "active",
    activity: 0.65,
    score: 0.55,
    tps: 1420,
    cpu: 42,
    mem: 61,
    cache: 78,
    sessions: 3,
    arrivalAgeMs: 120,
    history: [12, 85, 420, 1420],
    harnesses: {
      antigravity: { tps: 980, activeSessions: 2 },
      codex: { tps: 440, activeSessions: 1 },
    },
    nodes: [
      {
        id: "m1",
        machineId: "m1",
        name: "Mac Studio",
        status: "live",
        petState: "running",
        tps: 980,
        sessions: 2,
        intensity: 0.7,
        harnesses: { antigravity: { tps: 980, activeSessions: 2 } },
      },
      {
        id: "m2",
        machineId: "m2",
        name: "MBP",
        status: "live",
        petState: "waiting",
        tps: 0,
        sessions: 1,
        intensity: 0.15,
        harnesses: { codex: { tps: 0, activeSessions: 1 } },
      },
      {
        id: "m3",
        machineId: "m3",
        name: "Mini",
        status: "live",
        petState: "idle",
        tps: 0,
        sessions: 0,
        intensity: 0,
        harnesses: {},
      },
    ],
  };

  for (const [width, height] of [[640, 360], [1280, 720]]) {
    for (const scope of ["fleet", "host"]) {
      for (const skin of VIBE_SKINS) {
        const hitTargets = [];
        paintVibeStage(
          createStrictCanvasContext(),
          width,
          height,
          1234,
          { ...baseVisual, scope, skin },
          {},
          palette,
          hitTargets,
        );
      }
    }
  }

  for (const effectiveAct of ["sleep", "chill", "work", "turbo", "done", "waiting", "review", "failed"]) {
    for (const localHour of [2, 8, 14, 19, 23]) {
      paintPetPedestal(
        createStrictCanvasContext(),
        640,
        360,
        1234,
        { effectiveAct, activity: 0.6, stateId: "active", localHour },
        palette,
      );
    }
  }
});
