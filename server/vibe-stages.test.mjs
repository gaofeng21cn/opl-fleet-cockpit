import test from "node:test";
import assert from "node:assert/strict";
import {
  VIBE_SKINS,
  VIBE_SKIN_LABELS,
  nextVibeSkin,
  normalizeVibeSkin,
  paintPetPedestal,
  paintVibeStage,
  resolveHiveTargets,
  resolvePigletPalette,
  sampleFleetArmada,
  sampleHiveSwarm,
  samplePigletPasture,
  sampleReactorCore,
} from "../src/vibe-stages.mjs";
import {
  THEME_DEFAULT_VIBE_SKIN,
  THEME_ORDER,
  defaultVibeSkinForTheme,
  harnessPresentation,
  themeCanvasPalette,
} from "../src/themes.mjs";

test("VIBE_SKINS curates hive, piglets, fleet, and reactor with 1-to-1 theme pairing and legacy skin migration", () => {
  assert.deepEqual(VIBE_SKINS, ["hive", "piglets", "fleet", "reactor"]);
  assert.deepEqual(THEME_DEFAULT_VIBE_SKIN, {
    obsidian: "hive",
    phosphor: "piglets",
    amber: "fleet",
    nothing: "reactor",
  });
  assert.equal(defaultVibeSkinForTheme("obsidian"), "hive");
  assert.equal(defaultVibeSkinForTheme("phosphor"), "piglets");
  assert.equal(defaultVibeSkinForTheme("amber"), "fleet");
  assert.equal(defaultVibeSkinForTheme("nothing"), "reactor");

  // Legacy skin migration & theme fallback
  assert.equal(normalizeVibeSkin("synth", "obsidian"), "reactor");
  assert.equal(normalizeVibeSkin("workbench", "amber"), "hive");
  assert.equal(normalizeVibeSkin("", "phosphor"), "piglets");
  assert.equal(normalizeVibeSkin(null, "nothing"), "reactor");
  assert.equal(normalizeVibeSkin("fleet", "obsidian"), "fleet");

  // Forward & reverse wrap cycling
  assert.equal(VIBE_SKIN_LABELS.piglets, "PIGLETS");
  assert.equal(VIBE_SKIN_LABELS.fleet, "FLEET");
  assert.equal(nextVibeSkin("hive", 1), "piglets");
  assert.equal(nextVibeSkin("piglets", 1), "fleet");
  assert.equal(nextVibeSkin("fleet", 1), "reactor");
  assert.equal(nextVibeSkin("reactor", 1), "hive");
  assert.equal(nextVibeSkin("hive", -1), "reactor");
  assert.equal(nextVibeSkin("fleet", -1), "piglets");
});

test("resolvePigletPalette gives piglets natural rosy/peach coats while harnessPresentation assimilates non-obsidian themes", () => {
  for (const themeId of ["phosphor", "amber", "nothing"]) {
    const palette = themeCanvasPalette(themeId);
    const pigPalette = resolvePigletPalette(themeId, palette);
    assert.ok(
      !/#4ade80|#5ef296|#16a34a|#1ea855/i.test(pigPalette.coat),
      `theme ${themeId} should render natural piglet coat rather than green: ${pigPalette.coat}`,
    );
    assert.ok(pigPalette.fence && pigPalette.stageGlow, `theme ${themeId} should keep theme-matched pasture fence & glow`);
    const claudeMeta = harnessPresentation("claude", themeId);
    const codexMeta = harnessPresentation("codex", themeId);
    assert.notEqual(claudeMeta.color, harnessPresentation("claude", "obsidian").color);
    assert.ok(claudeMeta.color.startsWith("#") && codexMeta.color.startsWith("#"));
  }
});

test("resolveHiveTargets separates idle stillness, ×N standby guard bees, foraging bees, and WAIT alert", () => {
  const palette = themeCanvasPalette("obsidian");
  const targets = resolveHiveTargets({
    theme: "obsidian",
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
  assert.equal(targets[0].foraging, false);
  assert.equal(targets[0].hovering, false);
  assert.equal(targets[0].sub, "LIVE");

  assert.equal(targets[1].foraging, false);
  assert.equal(targets[1].hovering, true);
  assert.equal(targets[1].sub, "×2");
  assert.equal(targets[1].satellites[0].short, "BEE");

  assert.equal(targets[2].foraging, true);
  assert.equal(targets[2].hovering, false);
  assert.equal(targets[2].sub, "17k");
  assert.equal(targets[2].satellites[0].short, "AGY");
  assert.equal(targets[2].satellites[1].short, "CDX");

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

test("sampleHiveSwarm disperses bees across 2D quadrants with input/output nectar semantics and zero clumping", () => {
  const palette = themeCanvasPalette("obsidian");

  const standbyResult = sampleHiveSwarm(404, 334, 1800, {
    theme: "obsidian",
    scope: "fleet",
    stateId: "idle",
    activity: 0,
    score: 0,
    tps: 0,
    nodes: [
      { id: "s1", machineId: "s1", name: "Mac Studio", status: "live", petState: "idle", tps: 0, sessions: 4, intensity: 0 },
      { id: "s2", machineId: "s2", name: "Mac mini", status: "live", petState: "idle", tps: 0, sessions: 2, intensity: 0 },
    ],
  }, palette);
  assert.equal(standbyResult.bees.length, 0);

  const highTpsVisual = {
    theme: "obsidian",
    scope: "fleet",
    stateId: "heavy",
    activity: 0.94,
    score: 0.9,
    tps: 28400,
    cachePercent: 84,
    inputTps: 19200,
    outputTps: 9200,
    reasonTps: 3800,
    overdrive: true,
    nodes: [
      {
        id: "m1",
        machineId: "m1",
        name: "Workstation",
        status: "live",
        petState: "running",
        tps: 16200,
        sessions: 5,
        intensity: 0.96,
        harnesses: { codex: { tps: 9800, activeSessions: 3 }, antigravity: { tps: 6400, activeSessions: 2 } },
      },
      {
        id: "m2",
        machineId: "m2",
        name: "Mac Studio",
        status: "live",
        petState: "running",
        tps: 9400,
        sessions: 4,
        intensity: 0.82,
        harnesses: { claude: { tps: 5200, activeSessions: 2 }, cromma_bees: { tps: 4200, activeSessions: 2 } },
      },
      {
        id: "m3",
        machineId: "m3",
        name: "MBP M5",
        status: "live",
        petState: "running",
        tps: 2800,
        sessions: 3,
        intensity: 0.54,
        harnesses: { gemini: { tps: 2800, activeSessions: 3 } },
      },
      {
        id: "m4",
        machineId: "m4",
        name: "Mac mini",
        status: "live",
        petState: "idle",
        tps: 0,
        sessions: 3,
        intensity: 0,
        harnesses: { codex: { tps: 0, activeSessions: 3 } },
      },
    ],
  };

  for (const [width, height] of [[404, 334], [780, 500]]) {
    const occupiedQuadrants = new Set();
    let sawCarrying = false;
    let sawOutbound = false;
    for (const elapsed of [0, 950, 2150, 3420, 5180]) {
      const { layout, bees } = sampleHiveSwarm(width, height, elapsed, highTpsVisual, palette);
      assert.ok(bees.length >= 10 && bees.length <= 22, `expected bounded swarm size, got ${bees.length}`);
      assert.ok(bees.some((b) => b.role === "forager") && bees.some((b) => b.role === "scout"));

      for (let i = 0; i < bees.length; i += 1) {
        const a = bees[i];
        if (a.role === "forager") {
          if (a.carryingPollen) sawCarrying = true;
          else sawOutbound = true;
        }
        assert.ok(a.x >= 12 && a.x <= width - 12, `bee x out of bounds: ${a.x}`);
        assert.ok(a.y >= layout.topSafe && a.y <= height - layout.bottomSafe, `bee y out of safe stage: ${a.y}`);
        assert.ok(
          Math.hypot(a.x - layout.cx, a.y - layout.cy) >= layout.hubRadius + 12,
          "bee intruded into central hive readout",
        );

        const qx = a.x < layout.cx ? "L" : "R";
        const qy = a.y < layout.cy ? "T" : "B";
        occupiedQuadrants.add(`${qx}${qy}`);

        for (let j = i + 1; j < bees.length; j += 1) {
          const b = bees[j];
          const dist = Math.hypot(b.x - a.x, b.y - a.y);
          assert.ok(dist >= 12, `bees[${i},${j}] clumped too close (${dist.toFixed(2)}px) at t=${elapsed}`);
        }
      }
    }
    assert.equal(occupiedQuadrants.size, 4, "2D bee swarm should span all 4 open quadrants");
    assert.ok(sawCarrying && sawOutbound, "foragers must distinguish outbound input flights from pollen-laden return flights");
  }
});

test("samplePigletPasture scatters piglets across open farmyard quadrants with rooting/sprint gait and zero clumping", () => {
  const palette = themeCanvasPalette("phosphor");

  const standbyOnly = samplePigletPasture(404, 334, 2400, {
    theme: "phosphor",
    scope: "fleet",
    stateId: "idle",
    activity: 0,
    score: 0,
    tps: 0,
    nodes: [
      { id: "p1", machineId: "p1", name: "Workstation", status: "live", petState: "idle", tps: 0, sessions: 3, intensity: 0 },
    ],
  }, palette);
  assert.equal(standbyOnly.piglets.length, 0);

  const busyPastureVisual = {
    theme: "phosphor",
    scope: "fleet",
    stateId: "heavy",
    activity: 0.92,
    score: 0.88,
    tps: 28400,
    cachePercent: 76,
    overdrive: true,
    nodes: [
      {
        id: "m1",
        machineId: "m1",
        name: "Workstation",
        status: "live",
        petState: "running",
        tps: 16200,
        sessions: 5,
        intensity: 0.96,
        harnesses: { codex: { tps: 9800, activeSessions: 3 }, antigravity: { tps: 6400, activeSessions: 2 } },
      },
      {
        id: "m2",
        machineId: "m2",
        name: "Mac Studio",
        status: "live",
        petState: "running",
        tps: 9400,
        sessions: 4,
        intensity: 0.82,
        harnesses: { claude: { tps: 5200, activeSessions: 2 } },
      },
      {
        id: "m3",
        machineId: "m3",
        name: "MBP M5",
        status: "live",
        petState: "running",
        tps: 2800,
        sessions: 3,
        intensity: 0.54,
        harnesses: { gemini: { tps: 2800, activeSessions: 3 } },
      },
      {
        id: "m4",
        machineId: "m4",
        name: "Mac mini",
        status: "live",
        petState: "idle",
        tps: 0,
        sessions: 3,
        intensity: 0,
        harnesses: { codex: { tps: 0, activeSessions: 3 } },
      },
    ],
  };

  for (const [width, height] of [[404, 334], [780, 500]]) {
    const occupiedQuadrants = new Set();
    let sawRooting = false;
    let sawSprint = false;
    let sawCarrying = false;

    for (const elapsed of [0, 820, 1740, 2680, 3420, 4560]) {
      const { layout, piglets } = samplePigletPasture(width, height, elapsed, busyPastureVisual, palette);
      assert.ok(piglets.length >= 6 && piglets.length <= 13, `expected readable herd size, got ${piglets.length}`);

      for (let i = 0; i < piglets.length; i += 1) {
        const pig = piglets[i];
        if (pig.rooting) sawRooting = true;
        if (pig.sprint) sawSprint = true;
        if (pig.carrying) sawCarrying = true;
        if (i > 0) assert.ok(pig.y >= piglets[i - 1].y, "piglets must be Y-sorted back-to-front");

        const qx = pig.x < layout.cx ? "L" : "R";
        const qy = pig.y < layout.cy ? "T" : "B";
        occupiedQuadrants.add(`${qx}${qy}`);

        for (let j = i + 1; j < piglets.length; j += 1) {
          const other = piglets[j];
          const dist = Math.hypot(other.x - pig.x, other.y - pig.y);
          assert.ok(dist >= 18, `piglets[${i},${j}] crowded too close (${dist.toFixed(2)}px) at t=${elapsed}`);
        }
      }
    }

    assert.equal(occupiedQuadrants.size, 4, "piglets should scamper across all 4 farmyard quadrants");
    assert.ok(sawRooting && sawSprint && sawCarrying);
  }
});

test("sampleFleetArmada forms a forward-cruising carrier strike group with escort destroyers and carrier air wing sorties", () => {
  const palette = themeCanvasPalette("amber");
  const nodes = [
    { id: "d1", machineId: "d1", name: "Studio", status: "live", petState: "running", tps: 14200, sessions: 3, intensity: 0.9, harnesses: { codex: { tps: 14200, activeSessions: 3 } } },
    { id: "d2", machineId: "d2", name: "Mini", status: "live", petState: "running", tps: 6400, sessions: 2, intensity: 0.7, harnesses: { claude: { tps: 6400, activeSessions: 2 } } },
    { id: "d3", machineId: "d3", name: "Laptop", status: "live", petState: "idle", tps: 0, sessions: 2, intensity: 0, harnesses: { gemini: { tps: 0, activeSessions: 2 } } },
  ];

  const standby = sampleFleetArmada(404, 334, 1500, {
    theme: "amber",
    scope: "fleet",
    tps: 0,
    cachePercent: 65,
    nodes: nodes.map((n) => ({ ...n, tps: 0, intensity: 0 })),
  }, palette);
  assert.equal(standby.escorts.length, 3);
  assert.equal(standby.sortieCraft.length, 0);

  const cruising = sampleFleetArmada(404, 334, 2400, {
    theme: "amber",
    scope: "fleet",
    activity: 0.86,
    score: 0.82,
    tps: 20600,
    cachePercent: 88,
    outputTps: 6200,
    reasonTps: 2900,
    nodes,
  }, palette);
  assert.equal(cruising.escorts.length, 3);
  assert.ok(cruising.sortieCraft.length >= 6, `expected active air wing sorties, got ${cruising.sortieCraft.length}`);
  assert.ok(cruising.sortieCraft.some((s) => s.role === "strike") && cruising.sortieCraft.some((s) => s.role === "cap"));
});

test("sampleReactorCore models Tokamak toroidal coils, radial injector manifolds, confined plasma ions, and fusion sparks", () => {
  const palette = themeCanvasPalette("nothing");
  const nodes = [
    { id: "n1", machineId: "n1", name: "Injector-A", status: "live", petState: "running", tps: 11800, sessions: 3, intensity: 0.88, harnesses: { codex: { tps: 11800, activeSessions: 3 } } },
    { id: "n2", machineId: "n2", name: "Injector-B", status: "live", petState: "idle", tps: 0, sessions: 2, intensity: 0, harnesses: { claude: { tps: 0, activeSessions: 2 } } },
  ];

  const idleCore = sampleReactorCore(404, 334, 1000, {
    theme: "nothing",
    scope: "fleet",
    tps: 0,
    nodes: nodes.map((n) => ({ ...n, tps: 0, intensity: 0 })),
  }, palette);
  assert.equal(idleCore.coils.length, 12);
  assert.equal(idleCore.plasmaIons.length, 0);
  assert.equal(idleCore.fuelPellets.length, 0);

  const activeCore = sampleReactorCore(404, 334, 2200, {
    theme: "nothing",
    scope: "fleet",
    activity: 0.85,
    score: 0.8,
    tps: 18500,
    cpu: 74,
    memory: 68,
    cachePercent: 82,
    outputTps: 7400,
    reasonTps: 4200,
    nodes,
  }, palette);
  assert.equal(activeCore.coils.length, 12);
  assert.equal(activeCore.manifolds.length, 2);
  assert.ok(activeCore.plasmaIons.length >= 16);
  assert.ok(activeCore.fuelPellets.length >= 2);
  assert.ok(activeCore.plasmaIons.some((ion) => ion.isSpark));
});

test("paintVibeStage and paintPetPedestal invoke Canvas 2D APIs cleanly across all 4 themes and render telemetry pixel workbench", () => {
  const baseVisual = {
    stateId: "active",
    activity: 0.72,
    score: 0.68,
    tps: 3420,
    cpu: 62,
    memory: 58,
    cachePercent: 81,
    sessions: 4,
    inputTps: 2400,
    outputTps: 1020,
    reasonTps: 480,
    arrivalAgeMs: 120,
    skinTransitionAgeMs: 90,
    history: [120, 480, 1620, 3420],
    harnesses: {
      antigravity: { tps: 2100, activeSessions: 2 },
      codex: { tps: 1320, activeSessions: 2 },
    },
    nodes: Array.from({ length: 4 }, (_, idx) => ({
      id: `m${idx + 1}`,
      machineId: `m${idx + 1}`,
      name: `Host-${idx + 1}`,
      status: "live",
      petState: idx === 1 ? "waiting" : "running",
      tps: idx < 2 ? (2 - idx) * 1710 : 0,
      sessions: idx === 2 ? 2 : 1,
      intensity: idx < 2 ? 0.85 - idx * 0.25 : 0,
      harnesses: { antigravity: { tps: idx < 2 ? 1200 : 0, activeSessions: 1 }, claude: { tps: idx === 0 ? 510 : 0, activeSessions: 1 } },
    })),
  };

  for (const themeId of THEME_ORDER) {
    const palette = themeCanvasPalette(themeId);
    for (const [width, height] of [[404, 334], [640, 360], [1280, 720]]) {
      for (const scope of ["fleet", "host"]) {
        for (const skin of VIBE_SKINS) {
          const texts = [];
          const hitTargets = [];
          paintVibeStage(
            createStrictCanvasContext(texts),
            width,
            height,
            1850,
            { ...baseVisual, theme: themeId, scope, skin },
            {},
            palette,
            hitTargets,
          );
          if (scope === "fleet") {
            assert.equal(hitTargets.length, 4);
          }
          assert.ok(texts.length > 0);
        }
      }
    }

    for (const effectiveAct of ["sleep", "chill", "work", "turbo", "done", "waiting", "review", "failed"]) {
      const benchTexts = [];
      paintPetPedestal(
        createStrictCanvasContext(benchTexts),
        396,
        334,
        1420,
        {
          theme: themeId,
          effectiveAct,
          activity: effectiveAct === "sleep" ? 0 : 0.72,
          stateId: "active",
          localHour: effectiveAct === "sleep" ? 2 : 14,
          tps: effectiveAct === "sleep" ? 0 : 2840,
          sessions: 3,
          cpu: 64,
          memory: 52,
          cachePercent: 79,
          inputTps: 1920,
          outputTps: 920,
          reasonTps: 410,
        },
        palette,
      );
      assert.ok(benchTexts.includes("CPU") && benchTexts.includes("MEM"), "pixel workbench must label CPU and MEM rack columns");
      assert.ok(benchTexts.includes("×3"), "pixel workbench must display active session cartridge count");
    }
  }
});
