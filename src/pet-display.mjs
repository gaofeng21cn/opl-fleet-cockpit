import { shouldReduceKioskMotion } from "./kiosk-motion.mjs";

const LEGACY_PET_ID = "ledger-owl";
const LEGACY_PET_HASH = "783854af87d6ee8639843ca7812917e062345b0095d43f9be5ea2374a41ada6c";
const LEGACY_PET_URL = "/pets/ledger-owl/spritesheet.webp";
export const DEFAULT_V2_PET_ID = "ledger-owl";
export const DEFAULT_V2_PET_HASH = "e90f5ed1271bc6de6614b2998dea788fb6a0fb3ca9886ae471149c5e56dab95a";
export const DEFAULT_V2_PET_URL = "/pets/ledger-owl/spritesheet-v2.webp";
export const DEFAULT_OWL_PUPPET_RIG_URL = "/pets/ledger-owl/puppet-rig.json";
export const DEFAULT_OWL_PUPPET_ATLAS_URL = "/pets/ledger-owl/puppet-atlas.webp";
export const OWL_PUPPET_ASSET_REV = "v4-9a1ba64f";
export const BAKED_OWL_PUPPET_V2_LEGACY_HASH = "d132ae2ddff5cb009247d24b4fdd902d8eac895e97bfcb7ff198595cf5b40675";
export const BAKED_OWL_PUPPET_V2_CLOUD_HASH = "c61a30ba8a1b2ee04df5fb0238d49e62865bca8e43f4035bf308ef2b62a505c7";
export const BAKED_OWL_PUPPET_V2_HASH = "f9fb297e6e22c1b655c88e490b8e9bc268730df5e67fd810f6fc53782786ffe6";
export const BAKED_OWL_PUPPET_V3_CLOUD_RAW_HASH = "f3c549985f23b956f7b514f411db6aec9aca8b1b3fa44f863e3a65ec535226e1";
export const BAKED_OWL_PUPPET_V4_FLIGHT_HASH = "a81a1cdd468f37bc511c8711a2940f59171a0cb8c9b30376368653b49cd9bf81";
export const GAOFENG_CLOUD_OWL_PET_ID = "pet_6b120c797ae88191bc3ab4286d8ef719";
export const XUNXUN_PET_ID = "xunxun";
export const XUNXUN_PET_HASH = "186ec54a0c48e7c2a3f26e69fee8af09ed3f9dbef662b62f749692ee2768635a";
export const BAKED_XUNXUN_PUPPET_V2_LEGACY_HASH = "843564f5e85643200da1afe33528c1be110c11bbf70ad2867b3624ebe4cf0a6b";
export const BAKED_XUNXUN_PUPPET_V2_CLOUD_HASH = "733f28fce94b0389a4ebab332a732251c702e9309dcb1a60d186f274077fad6a";
export const BAKED_XUNXUN_PUPPET_V2_HASH = "b3616ca0e3af1f991e3d0b98a0c9ec4feea71547ab4c40f0474094de3be0680c";
export const BAKED_XUNXUN_PUPPET_V3_CLOUD_RAW_HASH = "a2c967006517a7d786ebf52f8f21e76492e07e7e78b5fc236a94b6c2e5ac7d0f";
export const BAKED_XUNXUN_PUPPET_V4_GALLOP_HASH = "c8e304a747b46397e34b2e8be7f5f184ff25cdf3dc42b3c0c45b743deb937a1a";
export const SHUTING_CLOUD_XUNXUN_PET_ID = "pet_6abd1099b800819187988a1952bc96b7";
export const DEFAULT_XUNXUN_PUPPET_RIG_URL = "/pets/xunxun/puppet-rig.json";
export const DEFAULT_XUNXUN_PUPPET_ATLAS_URL = "/pets/xunxun/puppet-atlas.webp";
export const XUNXUN_PUPPET_ASSET_REV = "v4-25a623e5";

const KNOWN_OWL_PUPPET_HASHES = new Set([
  LEGACY_PET_HASH,
  DEFAULT_V2_PET_HASH,
  BAKED_OWL_PUPPET_V2_LEGACY_HASH,
  BAKED_OWL_PUPPET_V2_CLOUD_HASH,
  BAKED_OWL_PUPPET_V2_HASH,
  BAKED_OWL_PUPPET_V3_CLOUD_RAW_HASH,
  BAKED_OWL_PUPPET_V4_FLIGHT_HASH,
]);

const KNOWN_XUNXUN_PUPPET_HASHES = new Set([
  XUNXUN_PET_HASH,
  BAKED_XUNXUN_PUPPET_V2_LEGACY_HASH,
  BAKED_XUNXUN_PUPPET_V2_CLOUD_HASH,
  BAKED_XUNXUN_PUPPET_V2_HASH,
  BAKED_XUNXUN_PUPPET_V3_CLOUD_RAW_HASH,
  BAKED_XUNXUN_PUPPET_V4_GALLOP_HASH,
]);
const CONTENT_ADDRESSED_URL = /^\/api\/v1\/pets\/[a-f0-9]{64}(?:\.webp)?$/;
const BUNDLED_PET_URLS = new Set([LEGACY_PET_URL, DEFAULT_V2_PET_URL]);
const CODEX_IDLE_DURATION_SCALE = 6;

export const PET_ANIMATIONS = Object.freeze({
  idle: animation("idle", 0, [280, 110, 110, 140, 140, 320]),
  jumping: animation("jumping", 4, [140, 140, 140, 140, 280]),
  failed: animation("failed", 5, [140, 140, 140, 140, 140, 140, 140, 240]),
  waiting: animation("waiting", 6, [150, 150, 150, 150, 150, 260]),
  running: animation("running", 7, [120, 120, 120, 120, 120, 220]),
  review: animation("review", 8, [150, 150, 150, 150, 150, 280]),
  waving: animation("waving", 3, [140, 140, 140, 280]),
});

function machineEffectiveTps(machine) {
  const direct = Math.max(0, Number(machine?.oneMinute?.tps) || 0);
  if (!machine?.harnesses || typeof machine.harnesses !== "object") return direct;
  let harnessSum = 0;
  for (const entry of Object.values(machine.harnesses)) {
    harnessSum += Math.max(0, Number(entry?.tps) || 0);
  }
  return Math.max(direct, harnessSum);
}

function machineEffectiveSessions(machine) {
  const direct = Math.max(0, Math.round(Number(machine?.activeSessions) || 0));
  if (!machine?.harnesses || typeof machine.harnesses !== "object") return direct;
  let harnessSum = 0;
  for (const entry of Object.values(machine.harnesses)) {
    harnessSum += Math.max(0, Math.round(Number(entry?.activeSessions) || 0));
  }
  return Math.max(direct, harnessSum);
}

function machineTimestampMs(machine) {
  const parsed = Date.parse(machine?.generatedAt || "");
  return Number.isFinite(parsed) ? parsed : 0;
}

export function selectDisplayMachine(machines, selectedMachineId, followMode) {
  const candidates = Array.isArray(machines) ? machines : [];
  if (followMode !== "auto") {
    return candidates.find((machine) => machine.machineId === selectedMachineId) || null;
  }
  const autoMachine = [...candidates].sort((a, b) => {
    const aLive = a?.status === "live";
    const bLive = b?.status === "live";
    if (aLive !== bLive) return aLive ? -1 : 1;

    if (aLive && bLive) {
      const aWaiting = a?.pet?.state === "waiting";
      const bWaiting = b?.pet?.state === "waiting";
      if (aWaiting !== bWaiting) return aWaiting ? -1 : 1;
    }

    const aTps = machineEffectiveTps(a);
    const bTps = machineEffectiveTps(b);
    const aSessions = machineEffectiveSessions(a);
    const bSessions = machineEffectiveSessions(b);
    const aWorking = aLive && (aTps > 0.05 || aSessions > 0);
    const bWorking = bLive && (bTps > 0.05 || bSessions > 0);
    if (aWorking !== bWorking) return aWorking ? -1 : 1;

    if (aWorking && bWorking) {
      if (bTps !== aTps) return bTps - aTps;
      if (bSessions !== aSessions) return bSessions - aSessions;
    }

    if (selectedMachineId) {
      const aSelected = a?.machineId === selectedMachineId;
      const bSelected = b?.machineId === selectedMachineId;
      if (aSelected !== bSelected) return aSelected ? -1 : 1;
    }

    return machineTimestampMs(b) - machineTimestampMs(a);
  })[0];
  return autoMachine || null;
}

export function resolveDisplayMachineSelection(machines, selectedMachineId, followMode) {
  const candidates = Array.isArray(machines) ? machines : [];
  const exact = selectDisplayMachine(candidates, selectedMachineId, followMode);
  if (exact) {
    return {
      machine: exact,
      pinnedMissing: false,
      pinnedMachineId: followMode === "fixed" ? selectedMachineId : null,
    };
  }
  if (followMode === "fixed" && selectedMachineId) {
    const fallback = selectDisplayMachine(candidates, null, "auto") || null;
    return {
      machine: fallback,
      pinnedMissing: true,
      pinnedMachineId: selectedMachineId,
    };
  }
  return {
    machine: null,
    pinnedMissing: false,
    pinnedMachineId: null,
  };
}

export function selectedMachineIdForFollowMode(selectedMachineId, displayedMachine, nextMode) {
  if (nextMode === "fixed" && displayedMachine?.machineId) return displayedMachine.machineId;
  return selectedMachineId;
}

export function resolvePetSpriteUrl(pet) {
  if (!pet) return null;
  if (
    pet.id === DEFAULT_V2_PET_ID
    && (pet.assetHash === DEFAULT_V2_PET_HASH || (Number(pet.spriteVersionNumber) === 2 && !pet.assetHash))
  ) {
    const assetUrl = String(pet.assetUrl || "");
    if (/^https?:\/\//i.test(assetUrl) && pet.assetUrlTrustedOrigin === true) {
      return assetUrl;
    }
    return DEFAULT_V2_PET_URL;
  }
  if (
    pet.id === LEGACY_PET_ID
    && (!pet.assetHash || pet.assetHash === LEGACY_PET_HASH)
  ) {
    return LEGACY_PET_URL;
  }
  const assetUrl = String(pet.assetUrl || "");
  if (BUNDLED_PET_URLS.has(assetUrl)) return assetUrl;
  const relativeAsset = /^\/(?!\/)/.test(assetUrl);
  const trustedAbsoluteAsset = /^https?:\/\//i.test(assetUrl)
    && pet.assetUrlTrustedOrigin === true;
  if (!relativeAsset && !trustedAbsoluteAsset) return null;
  let candidate;
  try {
    candidate = new URL(assetUrl, "http://ambient-ops.invalid");
  } catch {
    candidate = null;
  }
  if (candidate && BUNDLED_PET_URLS.has(candidate.pathname) && trustedAbsoluteAsset) {
    return assetUrl;
  }
  const contentAddressed = candidate
    && CONTENT_ADDRESSED_URL.test(candidate.pathname)
    && candidate.pathname.replace(/\.webp$/, "").endsWith(`/${pet.assetHash}`);
  if (/^[a-f0-9]{64}$/.test(pet.assetHash || "") && contentAddressed) {
    return assetUrl;
  }
  return null;
}

function isLegacyBundledOwl(pet) {
  return Boolean(
    pet
    && pet.id === LEGACY_PET_ID
    && Number(pet.spriteVersionNumber || 1) === 1
    && (!pet.assetHash || pet.assetHash === LEGACY_PET_HASH),
  );
}

function isBundledLedgerOwl(pet) {
  if (!pet) return false;
  const id = String(pet.id || "").trim().toLowerCase();
  const hash = String(pet.assetHash || "").trim().toLowerCase() || null;
  if (hash && KNOWN_OWL_PUPPET_HASHES.has(hash)) return true;
  if (id !== DEFAULT_V2_PET_ID && id !== GAOFENG_CLOUD_OWL_PET_ID) return false;
  if (!hash || KNOWN_OWL_PUPPET_HASHES.has(hash)) {
    return true;
  }
  const url = String(pet.assetUrl || "");
  return BUNDLED_PET_URLS.has(url) || url.endsWith(DEFAULT_V2_PET_URL) || url.endsWith(LEGACY_PET_URL);
}

function isBundledXunxun(pet) {
  if (!pet) return false;
  const id = String(pet.id || "").trim().toLowerCase();
  const displayName = String(pet.displayName || "").trim();
  const hash = String(pet.assetHash || "").trim().toLowerCase();
  if (KNOWN_XUNXUN_PUPPET_HASHES.has(hash)) return true;
  if (id === XUNXUN_PET_ID || id === SHUTING_CLOUD_XUNXUN_PET_ID || displayName === "循循") {
    return !hash || KNOWN_XUNXUN_PUPPET_HASHES.has(hash);
  }
  return false;
}

/**
 * Resolves whether a host's pet should render on the zero-WebGL 2D Layered Cutout Puppet
 * stage (bundled for Ledger Owl and Xunxun 循循) while preserving all other custom per-computer
 * spritesheets on <PetSprite>.
 */
export function resolvePetPuppetPresentation(pet, { baseUrl } = {}) {
  const resolvedBase = typeof baseUrl === "string"
    ? baseUrl.replace(/\/$/, "")
    : (typeof import.meta !== "undefined" && import.meta.env?.BASE_URL
      ? String(import.meta.env.BASE_URL).replace(/\/$/, "")
      : "");

  const isRelativeBundle = resolvedBase === ".";

  if (isBundledXunxun(pet)) {
    const query = isRelativeBundle ? "" : `?v=${XUNXUN_PUPPET_ASSET_REV}`;
    return {
      enabled: true,
      species: XUNXUN_PET_ID,
      rigUrl: `${resolvedBase}${DEFAULT_XUNXUN_PUPPET_RIG_URL}${query}`,
      atlasUrl: `${resolvedBase}${DEFAULT_XUNXUN_PUPPET_ATLAS_URL}${query}`,
    };
  }
  if (isBundledLedgerOwl(pet)) {
    const query = isRelativeBundle ? "" : `?v=${OWL_PUPPET_ASSET_REV}`;
    return {
      enabled: true,
      species: DEFAULT_V2_PET_ID,
      rigUrl: `${resolvedBase}${DEFAULT_OWL_PUPPET_RIG_URL}${query}`,
      atlasUrl: `${resolvedBase}${DEFAULT_OWL_PUPPET_ATLAS_URL}${query}`,
    };
  }
  return { enabled: false, species: null, rigUrl: null, atlasUrl: null };
}

function deriveFallbackPetState(machine) {
  if (machine?.status === "error") return "failed";
  if (machine?.status === "stale") return "waiting";
  if (machine?.pet?.state) return machine.pet.state;
  const tps = Math.max(0, Number(machine?.oneMinute?.tps) || 0);
  const sessions = Math.max(0, Number(machine?.activeSessions) || 0);
  const requests = Math.max(0, Number(machine?.oneMinute?.requests) || 0);
  return tps > 0 && (sessions > 0 || requests > 0) ? "running" : "idle";
}

/**
 * Resolves the effective companion pet & sprite URL for a connected computer:
 * - Strictly preserves every computer's own custom pet species/identity (e.g. Rabbit, Fox, Owl),
 *   across both v1 (9-row) and v2 (11-row) atlases, never overwriting with another host's pet,
 *   even while `spriteUrl` is `null` during an in-flight WebP upload.
 * - Upgrades only the factory-bundled v1 Ledger Owl hash to the v2 Ledger Owl sheet.
 * - Equips truly unconfigured (`pet: null`) headless hosts with the built-in v2 companion.
 */
export function resolveDisplayPet(machine) {
  if (!machine) return { pet: null, spriteUrl: null };
  const rawPet = machine.pet || null;
  const baseUrl = typeof import.meta !== "undefined" && import.meta.env?.BASE_URL
    ? String(import.meta.env.BASE_URL).replace(/\/$/, "")
    : "";
  const fallbackUrl = `${baseUrl}${DEFAULT_V2_PET_URL}`;

  if (rawPet) {
    if (isLegacyBundledOwl(rawPet)) {
      return {
        pet: {
          ...rawPet,
          id: DEFAULT_V2_PET_ID,
          displayName: rawPet.displayName || "Ledger Owl",
          spriteVersionNumber: 2,
          assetHash: DEFAULT_V2_PET_HASH,
          assetUrl: fallbackUrl,
          state: deriveFallbackPetState(machine),
          stateSince: rawPet.stateSince || machine.generatedAt || new Date().toISOString(),
        },
        spriteUrl: fallbackUrl,
      };
    }
    const directUrl = resolvePetSpriteUrl(rawPet);
    return {
      pet: {
        ...rawPet,
        state: deriveFallbackPetState(machine),
      },
      spriteUrl: directUrl,
    };
  }

  return {
    pet: {
      id: DEFAULT_V2_PET_ID,
      displayName: "Ledger Owl",
      spriteVersionNumber: 2,
      assetHash: DEFAULT_V2_PET_HASH,
      assetUrl: fallbackUrl,
      state: deriveFallbackPetState(machine),
      stateSince: machine.generatedAt || new Date().toISOString(),
    },
    spriteUrl: fallbackUrl,
  };
}

export function petSpriteKey(machine, pet) {
  return `${machine.machineId}:${pet.assetHash || "legacy"}:${pet.spriteVersionNumber || 1}`;
}

export function petSpriteGrid(pet) {
  const rows = pet?.spriteVersionNumber === 2 ? 11 : 9;
  return {
    backgroundSize: `800% ${rows * 100}%`,
    columnPosition: (column) => `${column * 100 / 7}%`,
    rowPosition: (row) => `${row * 100 / (rows - 1)}%`,
    sheetHeight: `${rows * 100}%`,
    rowOffset: (row) => `${row * -100}%`,
  };
}

export function petAnimationForState(state) {
  return PET_ANIMATIONS[state] || PET_ANIMATIONS.idle;
}

export function petPlaybackForState(state, reduceMotion = false) {
  const action = petAnimationForState(state);
  const actionFrames = framesForAnimation(action);
  if (reduceMotion) {
    return Object.freeze({
      frames: Object.freeze([actionFrames[0]]),
      durationMs: actionFrames[0].frameDurationMs,
      loopStartIndex: null,
    });
  }

  const frames = action.name === "idle"
    ? framesForAnimation(PET_ANIMATIONS.idle, CODEX_IDLE_DURATION_SCALE)
    : actionFrames;
  return Object.freeze({
    frames: Object.freeze(frames),
    durationMs: frames.reduce((total, frame) => total + frame.frameDurationMs, 0),
    loopStartIndex: 0,
  });
}

export function petFramePosition(frame, pet) {
  const grid = petSpriteGrid(pet);
  return `${grid.columnPosition(frame.columnIndex)} ${grid.rowPosition(frame.rowIndex)}`;
}

export function shouldReducePetMotion(userAgent, prefersReducedMotion) {
  return shouldReduceKioskMotion(userAgent, prefersReducedMotion);
}

export function petFrameAtElapsed(playback, elapsedMs) {
  const frames = playback?.frames || [];
  if (frames.length === 0 || playback.loopStartIndex === null) return 0;
  const elapsed = Number.isFinite(elapsedMs) && elapsedMs > 0 ? elapsedMs : 0;
  if (playback.durationMs <= 0) return 0;
  return frameIndexAtElapsed(frames, elapsed % playback.durationMs);
}

function frameIndexAtElapsed(frames, elapsedMs) {
  let frameEnd = 0;
  for (let frame = 0; frame < frames.length; frame += 1) {
    frameEnd += frames[frame].frameDurationMs;
    if (elapsedMs < frameEnd) return frame;
  }
  return 0;
}

function framesForAnimation(animationDefinition, durationScale = 1) {
  return animationDefinition.frameDurations.map((frameDurationMs, columnIndex) => Object.freeze({
    rowIndex: animationDefinition.row,
    columnIndex,
    frameDurationMs: frameDurationMs * durationScale,
  }));
}

function animation(name, row, frameDurations) {
  const durations = Object.freeze(frameDurations);
  return Object.freeze({
    name,
    row,
    frameDurations: durations,
    duration: durations.reduce((total, duration) => total + duration, 0),
  });
}
