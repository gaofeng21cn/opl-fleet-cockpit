#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs, { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const DEFAULT_ASC_BASE_URL = 'https://api.appstoreconnect.apple.com';
export const DEFAULT_BUNDLE_ID = 'cn.gaofeng.oplfleetcockpit';
export const DEFAULT_EXTERNAL_GROUP = 'OPL Cockpit External';
export const DEFAULT_LOCALE = 'zh-Hans';
export const DEFAULT_TEAM_ID = 'SVVC4TA784';
export const DEFAULT_CONFIG_REL_PATH = path.join('.config', 'opl', 'asc-testflight.json');
export const MAX_PUBLIC_LINK_LIMIT = 10000;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const READY_BETA_EXTERNAL_STATES = new Set([
  'IN_BETA_TESTING',
  'WAITING_FOR_BETA_REVIEW',
  'IN_BETA_REVIEW',
  'READY_FOR_BETA_TESTING',
  'BETA_APPROVED',
]);

const SUBMITTED_REVIEW_STATES = new Set([
  'APPROVED',
  'WAITING_FOR_REVIEW',
  'IN_REVIEW',
]);

const USAGE = [
  'Usage:',
  '  node scripts/distribute-ios.mjs archive /absolute/output-directory',
  '  node scripts/distribute-ios.mjs export /absolute/output-directory',
  '  node scripts/distribute-ios.mjs upload /absolute/output-directory [--no-sync] [--whats-new "..."] [--timeout-sec 900] [--bundle-id <id>]',
  '  node scripts/distribute-ios.mjs sync-groups (--latest | --version <shortVersion> --build <buildNumber>) [--whats-new "..."] [--timeout-sec 900] [--bundle-id <id>]',
  '  node scripts/distribute-ios.mjs status (--latest | --version <shortVersion> --build <buildNumber>) [--bundle-id <id>]',
  '  node scripts/distribute-ios.mjs public-link [--enable|--disable] [--limit <1..10000|max>] [--group "..."] [--bundle-id <id>]',
].join('\n');

function expandHome(filePath, homeDir) {
  if (!filePath || typeof filePath !== 'string') return '';
  if (filePath === '~') return homeDir;
  if (filePath.startsWith('~/') || filePath.startsWith('~\\')) {
    return path.join(homeDir, filePath.slice(2));
  }
  return filePath;
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function getDefaultAscConfigPath(homeDir = os.homedir()) {
  return path.join(homeDir, DEFAULT_CONFIG_REL_PATH);
}

/**
 * Load App Store Connect API credentials from options, env vars, or ~/.config/opl/asc-testflight.json.
 * Explicitly defaults bundleId and externalGroup to OPL Cockpit so shared config defaults for other apps
 * never silently hijack Cockpit builds.
 */
export function loadCockpitAscConfig(options = {}) {
  const env = options.env ?? process.env;
  const homeDir = options.homeDir ?? env.HOME ?? os.homedir();
  const required = Boolean(options.required);
  const configPath = expandHome(
    options.configPath ?? env.OPL_ASC_CONFIG_PATH ?? getDefaultAscConfigPath(homeDir),
    homeDir,
  );

  let fileConfig = {};
  let hasFile = false;
  if (configPath && fs.existsSync(configPath)) {
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`Invalid App Store Connect config JSON at ${configPath}`);
    }
    fileConfig = parsed;
    hasFile = true;
  } else if (options.configPath || env.OPL_ASC_CONFIG_PATH) {
    throw new Error(`App Store Connect config file not found: ${configPath}`);
  }

  const keyId = String(options.keyId ?? env.OPL_ASC_KEY_ID ?? fileConfig.keyId ?? '').trim();
  const issuerId = String(options.issuerId ?? env.OPL_ASC_ISSUER_ID ?? fileConfig.issuerId ?? '').trim();
  const privateKeyPath = expandHome(
    String(options.privateKeyPath ?? env.OPL_ASC_PRIVATE_KEY_PATH ?? fileConfig.privateKeyPath ?? '').trim(),
    homeDir,
  );
  const inlinePrivateKey = String(options.privateKeyPem ?? env.OPL_ASC_PRIVATE_KEY ?? '').trim();
  const bundleId = String(options.bundleId ?? env.OPL_COCKPIT_BUNDLE_ID ?? DEFAULT_BUNDLE_ID).trim();
  const externalGroup = String(
    options.externalGroup ?? env.OPL_COCKPIT_EXTERNAL_GROUP ?? DEFAULT_EXTERNAL_GROUP,
  ).trim();
  const baseUrl = String(options.baseUrl ?? env.OPL_ASC_BASE_URL ?? fileConfig.baseUrl ?? DEFAULT_ASC_BASE_URL).trim();

  const hasAnyAuth = Boolean(keyId || issuerId || privateKeyPath || inlinePrivateKey || hasFile);
  if (!hasAnyAuth) {
    if (required) {
      throw new Error(
        `App Store Connect API is not configured. Create ${configPath} or set OPL_ASC_KEY_ID, OPL_ASC_ISSUER_ID, and OPL_ASC_PRIVATE_KEY_PATH.`,
      );
    }
    return null;
  }

  const missing = [];
  if (!issuerId) missing.push('issuerId (OPL_ASC_ISSUER_ID)');
  if (!keyId) missing.push('keyId (OPL_ASC_KEY_ID)');
  if (!inlinePrivateKey && !privateKeyPath) missing.push('privateKeyPath (OPL_ASC_PRIVATE_KEY_PATH)');
  if (missing.length > 0) {
    throw new Error(`Incomplete App Store Connect API config; missing: ${missing.join(', ')}.`);
  }

  let privateKeyPem = inlinePrivateKey;
  if (!privateKeyPem) {
    if (!fs.existsSync(privateKeyPath)) {
      throw new Error(`App Store Connect private key file not found at ${privateKeyPath}.`);
    }
    privateKeyPem = fs.readFileSync(privateKeyPath, 'utf8');
  }
  if (!privateKeyPem.includes('BEGIN PRIVATE KEY')) {
    throw new Error(`Invalid .p8 private key format${privateKeyPath ? ` at ${privateKeyPath}` : ''}.`);
  }

  return {
    issuerId,
    keyId,
    privateKeyPath: privateKeyPath || null,
    privateKeyPem,
    bundleId,
    externalGroup,
    baseUrl: baseUrl.replace(/\/+$/, ''),
    configPath: hasFile ? configPath : null,
  };
}

/**
 * Sign a short-lived ES256 JWT for the App Store Connect API.
 */
export function createAscJwt({ issuerId, keyId, privateKeyPem, nowSec = Math.floor(Date.now() / 1000), ttlSec = 900 }) {
  if (!issuerId || !keyId || !privateKeyPem) {
    throw new Error('createAscJwt requires issuerId, keyId, and privateKeyPem.');
  }
  const safeTtl = Math.min(Math.max(Number(ttlSec) || 900, 60), 1200);
  const header = Buffer.from(JSON.stringify({ alg: 'ES256', kid: keyId, typ: 'JWT' })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      iss: issuerId,
      iat: nowSec,
      exp: nowSec + safeTtl,
      aud: 'appstoreconnect-v1',
    }),
  ).toString('base64url');
  const signingInput = `${header}.${payload}`;
  const signature = crypto.sign('sha256', Buffer.from(signingInput), {
    key: privateKeyPem,
    dsaEncoding: 'ieee-p1363',
  });
  return `${signingInput}.${signature.toString('base64url')}`;
}

export class AscApiError extends Error {
  constructor(message, { status, method, path: apiPath, errors = [] }) {
    super(message);
    this.name = 'AscApiError';
    this.status = status;
    this.method = method;
    this.apiPath = apiPath;
    this.errors = errors;
  }
}

function formatAscError(status, method, apiPath, rawBody) {
  let errors = [];
  let summary = '';
  try {
    const parsed = rawBody ? JSON.parse(rawBody) : null;
    if (Array.isArray(parsed?.errors)) {
      errors = parsed.errors;
      summary = errors
        .map((e) => [e.code, e.title, e.detail].filter(Boolean).join(': '))
        .filter(Boolean)
        .join(' | ');
    }
  } catch {
    summary = rawBody ? rawBody.slice(0, 300) : '';
  }
  const suffix = summary ? ` - ${summary}` : '';
  return new AscApiError(`App Store Connect API ${method} ${apiPath} failed (HTTP ${status})${suffix}`, {
    status,
    method,
    path: apiPath,
    errors,
  });
}

/**
 * Lightweight App Store Connect REST client backed by cached ES256 JWTs.
 */
export function createAscClient({
  issuerId,
  keyId,
  privateKeyPem,
  baseUrl = DEFAULT_ASC_BASE_URL,
  fetchImpl = globalThis.fetch,
  nowMs = () => Date.now(),
}) {
  if (typeof fetchImpl !== 'function') {
    throw new Error('fetch implementation is required for createAscClient.');
  }
  const normalizedBase = baseUrl.replace(/\/+$/, '');
  let cachedToken = '';
  let tokenExpiresAtSec = 0;

  function getToken() {
    const nowSec = Math.floor(nowMs() / 1000);
    if (!cachedToken || nowSec >= tokenExpiresAtSec - 60) {
      const ttlSec = 900;
      cachedToken = createAscJwt({ issuerId, keyId, privateKeyPem, nowSec, ttlSec });
      tokenExpiresAtSec = nowSec + ttlSec;
    }
    return cachedToken;
  }

  async function request(method, apiPath, body) {
    const url = apiPath.startsWith('http://') || apiPath.startsWith('https://')
      ? apiPath
      : `${normalizedBase}${apiPath.startsWith('/') ? '' : '/'}${apiPath}`;
    const headers = {
      Authorization: `Bearer ${getToken()}`,
      Accept: 'application/json',
    };
    let serializedBody;
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      serializedBody = JSON.stringify(body);
    }
    const response = await fetchImpl(url, {
      method,
      headers,
      body: serializedBody,
    });
    const text = await response.text();
    if (!response.ok) {
      throw formatAscError(response.status, method, apiPath, text);
    }
    if (!text) return null;
    return JSON.parse(text);
  }

  return {
    get: (apiPath) => request('GET', apiPath),
    post: (apiPath, body) => request('POST', apiPath, body),
    patch: (apiPath, body) => request('PATCH', apiPath, body),
    request,
  };
}

function findIncluded(included = [], type, id) {
  if (!id) return null;
  return included.find((item) => item?.type === type && item?.id === id) ?? null;
}

function extractBuildParts(response, shortVersion, buildNumber) {
  const builds = Array.isArray(response?.data) ? response.data : response?.data ? [response.data] : [];
  const included = Array.isArray(response?.included) ? response.included : [];
  const targetVersion = buildNumber === undefined || buildNumber === null ? null : String(buildNumber);
  const targetShort = shortVersion ? String(shortVersion) : null;

  const matched = builds.find((b) => {
    if (targetVersion !== null && String(b?.attributes?.version ?? '') !== targetVersion) return false;
    if (!targetShort) return true;
    const preRef = b?.relationships?.preReleaseVersion?.data;
    const pre = findIncluded(included, 'preReleaseVersions', preRef?.id);
    return !pre || String(pre?.attributes?.version ?? '') === targetShort;
  });

  if (!matched) return null;

  const preRef = matched.relationships?.preReleaseVersion?.data;
  const detailRef = matched.relationships?.buildBetaDetail?.data;
  const reviewRef = matched.relationships?.betaAppReviewSubmission?.data;
  const encRef = matched.relationships?.appEncryptionDeclaration?.data;

  return {
    build: matched,
    preReleaseVersion: findIncluded(included, 'preReleaseVersions', preRef?.id),
    buildBetaDetail: findIncluded(included, 'buildBetaDetails', detailRef?.id),
    betaAppReviewSubmission: findIncluded(included, 'betaAppReviewSubmissions', reviewRef?.id),
    appEncryptionDeclaration: findIncluded(included, 'appEncryptionDeclarations', encRef?.id),
    betaGroups: included.filter((item) => item?.type === 'betaGroups'),
  };
}

async function fetchBuildWithIncludes(client, { appId, buildId, shortVersion, buildNumber }) {
  const include = 'buildBetaDetail,appEncryptionDeclaration,preReleaseVersion,betaAppReviewSubmission,betaGroups';
  if (buildId) {
    const resp = await client.get(`/v1/builds/${encodeURIComponent(buildId)}?include=${include}`);
    return extractBuildParts(resp, shortVersion, buildNumber);
  }
  const params = new URLSearchParams({
    'filter[app]': appId,
    'filter[version]': String(buildNumber),
    include,
    limit: '10',
  });
  if (shortVersion) {
    params.set('filter[preReleaseVersion.version]', String(shortVersion));
  }
  const resp = await client.get(`/v1/builds?${params.toString()}`);
  return extractBuildParts(resp, shortVersion, buildNumber);
}

async function fetchLatestBuildWithIncludes(client, appId) {
  const include = 'buildBetaDetail,appEncryptionDeclaration,preReleaseVersion,betaAppReviewSubmission,betaGroups';
  const params = new URLSearchParams({
    'filter[app]': appId,
    sort: '-uploadedDate',
    include,
    limit: '10',
  });
  const resp = await client.get(`/v1/builds?${params.toString()}`);
  const builds = Array.isArray(resp?.data) ? resp.data : [];
  const candidate =
    builds.find((b) => b?.attributes?.expired !== true && b?.attributes?.processingState === 'VALID') ??
    builds.find((b) => b?.attributes?.expired !== true) ??
    builds[0];
  if (!candidate) return null;
  return extractBuildParts({ data: [candidate], included: resp?.included ?? [] }, null, null);
}

async function fetchAppAndBetaGroups(client, bundleId) {
  const appResp = await client.get(`/v1/apps?filter[bundleId]=${encodeURIComponent(bundleId)}&limit=5`);
  const app = (appResp?.data ?? [])[0];
  if (!app) {
    throw new Error(`App not found in App Store Connect for bundleId "${bundleId}".`);
  }
  const groupsResp = await client.get(`/v1/apps/${encodeURIComponent(app.id)}/betaGroups?limit=200`);
  return { app, allGroups: groupsResp?.data ?? [] };
}

function findExternalGroup(allGroups, groupName) {
  const externalGroups = allGroups.filter((g) => g?.attributes?.isInternalGroup === false);
  const group = externalGroups.find((g) => g?.attributes?.name === groupName);
  if (!group) {
    const names = externalGroups.map((g) => g?.attributes?.name).filter(Boolean).join(', ') || 'none';
    throw new Error(`External TestFlight group "${groupName}" not found (available external groups: ${names}).`);
  }
  return group;
}

async function resolveAttachedGroupIds(client, buildParts) {
  const ids = new Set();
  for (const group of buildParts.betaGroups ?? []) {
    if (group?.id) ids.add(group.id);
  }
  const relData = buildParts.build?.relationships?.betaGroups?.data;
  if (Array.isArray(relData)) {
    for (const ref of relData) {
      if (ref?.id) ids.add(ref.id);
    }
    return ids;
  }
  const refreshed = await fetchBuildWithIncludes(client, { buildId: buildParts.build.id });
  for (const group of refreshed?.betaGroups ?? []) {
    if (group?.id) ids.add(group.id);
  }
  for (const ref of refreshed?.build?.relationships?.betaGroups?.data ?? []) {
    if (ref?.id) ids.add(ref.id);
  }
  return ids;
}

async function syncWhatsNew(client, buildId, whatsNew, locale = DEFAULT_LOCALE) {
  const text = String(whatsNew ?? '').trim();
  if (!text) return false;
  const resp = await client.get(`/v1/builds/${encodeURIComponent(buildId)}/betaBuildLocalizations?limit=50`);
  const existing = (resp?.data ?? []).find((item) => item?.attributes?.locale === locale);
  if (existing) {
    if (existing.attributes?.whatsNew === text) return false;
    await client.patch(`/v1/betaBuildLocalizations/${encodeURIComponent(existing.id)}`, {
      data: {
        type: 'betaBuildLocalizations',
        id: existing.id,
        attributes: { whatsNew: text },
      },
    });
    return true;
  }
  await client.post('/v1/betaBuildLocalizations', {
    data: {
      type: 'betaBuildLocalizations',
      attributes: { locale, whatsNew: text },
      relationships: {
        build: {
          data: { type: 'builds', id: buildId },
        },
      },
    },
  });
  return true;
}

async function ensureCompliance(client, appId, buildParts) {
  const usesNonExempt = buildParts.build?.attributes?.usesNonExemptEncryption;
  if (usesNonExempt !== null && usesNonExempt !== undefined) {
    return false;
  }
  const declResp = await client.get(
    `/v1/appEncryptionDeclarations?filter[app]=${encodeURIComponent(appId)}&limit=50`,
  );
  const declarations = declResp?.data ?? [];
  const candidate = declarations.find((d) => {
    const state = d?.attributes?.appEncryptionDeclarationState;
    return state === 'APPROVED' || state === 'EXEMPT' || d?.attributes?.exempt === true;
  });
  if (!candidate) {
    throw new Error(
      `Build ${buildParts.build.attributes?.version} is missing export compliance (usesNonExemptEncryption=null) and no approved/exempt App Encryption Declaration exists.`,
    );
  }
  await client.post(`/v1/appEncryptionDeclarations/${encodeURIComponent(candidate.id)}/relationships/builds`, {
    data: [{ type: 'builds', id: buildParts.build.id }],
  });
  return true;
}

function buildAllGroupsSummary({ app, internalGroups, externalGroups, attachedIds, parts, actions }) {
  const internalBuildState = parts.buildBetaDetail?.attributes?.internalBuildState ?? null;
  const externalBuildState = parts.buildBetaDetail?.attributes?.externalBuildState ?? null;
  const betaReviewState = parts.betaAppReviewSubmission?.attributes?.betaReviewState ?? null;
  const autoNotifyEnabled = parts.buildBetaDetail?.attributes?.autoNotifyEnabled ?? null;

  return {
    appId: app.id,
    appName: app.attributes?.name ?? null,
    bundleId: app.attributes?.bundleId ?? null,
    buildId: parts.build.id,
    shortVersion: parts.preReleaseVersion?.attributes?.version ?? null,
    buildNumber: parts.build.attributes?.version ?? null,
    processingState: parts.build.attributes?.processingState ?? null,
    usesNonExemptEncryption: parts.build.attributes?.usesNonExemptEncryption ?? null,
    internalGroups: internalGroups.map((g) => ({
      id: g.id,
      name: g.attributes?.name ?? null,
      hasAccessToAllBuilds: g.attributes?.hasAccessToAllBuilds ?? null,
      attached: g.attributes?.hasAccessToAllBuilds === true || attachedIds.has(g.id),
    })),
    externalGroups: externalGroups.map((g) => ({
      id: g.id,
      name: g.attributes?.name ?? null,
      attached: attachedIds.has(g.id),
      publicLinkEnabled: g.attributes?.publicLinkEnabled ?? null,
      publicLinkLimitEnabled: g.attributes?.publicLinkLimitEnabled ?? null,
      publicLinkLimit: g.attributes?.publicLinkLimit ?? null,
      publicLink: g.attributes?.publicLink ?? null,
    })),
    autoNotifyEnabled,
    internalBuildState,
    externalBuildState,
    betaReviewState,
    expirationDate: parts.build.attributes?.expirationDate ?? null,
    actions,
  };
}

/**
 * Sync an iOS build to ALL internal and external TestFlight groups for OPL Cockpit,
 * update release notes, enable automatic tester notifications, and submit Beta App Review.
 */
export async function syncBuildToAllGroups({
  client,
  bundleId = DEFAULT_BUNDLE_ID,
  shortVersion,
  buildNumber,
  latest = false,
  whatsNew = '',
  locale = DEFAULT_LOCALE,
  timeoutMs = 15 * 60 * 1000,
  pollIntervalMs = 15 * 1000,
  statusOnly = false,
  sleepImpl = defaultSleep,
  nowMs = () => Date.now(),
  onProgress,
}) {
  if (!client) throw new Error('ASC client is required.');
  if (!latest && !buildNumber) throw new Error('buildNumber is required (or pass latest: true).');

  const { app, allGroups } = await fetchAppAndBetaGroups(client, bundleId);
  const internalGroups = allGroups.filter((g) => g?.attributes?.isInternalGroup === true);
  const externalGroups = allGroups.filter((g) => g?.attributes?.isInternalGroup === false);
  const manualInternalGroups = internalGroups.filter((g) => g?.attributes?.hasAccessToAllBuilds !== true);

  const deadline = nowMs() + Math.max(0, Number(timeoutMs) || 0);
  const fetchTargetBuild = () =>
    latest
      ? fetchLatestBuildWithIncludes(client, app.id)
      : fetchBuildWithIncludes(client, { appId: app.id, shortVersion, buildNumber });
  let parts = await fetchTargetBuild();

  if (statusOnly) {
    if (!parts) {
      throw new Error(
        latest
          ? `No builds found in App Store Connect for ${bundleId}.`
          : `Build ${shortVersion ? `${shortVersion} ` : ''}(${buildNumber}) not found for ${bundleId}.`,
      );
    }
    const attachedIds = await resolveAttachedGroupIds(client, parts);
    return buildAllGroupsSummary({
      app,
      internalGroups,
      externalGroups,
      attachedIds,
      parts,
      actions: [],
    });
  }

  while (true) {
    const state = parts?.build?.attributes?.processingState;
    if (state === 'VALID') break;
    if (state === 'FAILED' || state === 'INVALID') {
      throw new Error(
        `Build ${parts?.preReleaseVersion?.attributes?.version ?? shortVersion ?? ''} (${parts?.build?.attributes?.version ?? buildNumber ?? 'latest'}) failed App Store Connect processing (${state}).`,
      );
    }
    if (nowMs() >= deadline) {
      throw new Error(
        `Timed out waiting for build ${shortVersion ?? ''} (${buildNumber ?? 'latest'}) to finish processing (last state: ${state ?? 'NOT_FOUND'}).`,
      );
    }
    if (typeof onProgress === 'function') {
      onProgress(
        `Waiting for App Store Connect build ${parts?.preReleaseVersion?.attributes?.version ?? shortVersion ?? ''} (${parts?.build?.attributes?.version ?? buildNumber ?? 'latest'}) processing (state: ${state ?? 'PENDING'})...`,
      );
    }
    await sleepImpl(pollIntervalMs);
    parts = await fetchTargetBuild();
  }

  const actions = [];
  if (await ensureCompliance(client, app.id, parts)) {
    actions.push('linked_export_compliance');
  }
  if (await syncWhatsNew(client, parts.build.id, whatsNew, locale)) {
    actions.push('updated_whats_new');
  }

  const attachedIds = await resolveAttachedGroupIds(client, parts);
  let attachedInternalCount = 0;
  for (const internalGroup of manualInternalGroups) {
    if (!attachedIds.has(internalGroup.id)) {
      await client.post(`/v1/betaGroups/${encodeURIComponent(internalGroup.id)}/relationships/builds`, {
        data: [{ type: 'builds', id: parts.build.id }],
      });
      attachedIds.add(internalGroup.id);
      attachedInternalCount += 1;
    }
  }
  if (attachedInternalCount > 0) {
    actions.push('attached_internal_groups');
  }

  let attachedExternalCount = 0;
  for (const externalGroup of externalGroups) {
    if (!attachedIds.has(externalGroup.id)) {
      await client.post(`/v1/betaGroups/${encodeURIComponent(externalGroup.id)}/relationships/builds`, {
        data: [{ type: 'builds', id: parts.build.id }],
      });
      attachedIds.add(externalGroup.id);
      attachedExternalCount += 1;
    }
  }
  if (attachedExternalCount > 0) {
    actions.push('attached_external_groups');
  }

  let detail = parts.buildBetaDetail;
  if (!detail) {
    const detailResp = await client.get(`/v1/builds/${encodeURIComponent(parts.build.id)}/buildBetaDetail`);
    detail = detailResp?.data ?? null;
  }
  if (detail && detail.attributes?.autoNotifyEnabled !== true) {
    await client.patch(`/v1/buildBetaDetails/${encodeURIComponent(detail.id)}`, {
      data: {
        type: 'buildBetaDetails',
        id: detail.id,
        attributes: { autoNotifyEnabled: true },
      },
    });
    actions.push('enabled_auto_notify');
  }

  if (externalGroups.length > 0) {
    const refreshedBeforeSubmit = await fetchBuildWithIncludes(client, { buildId: parts.build.id });
    const currentExtState = refreshedBeforeSubmit?.buildBetaDetail?.attributes?.externalBuildState ?? '';
    const currentReviewState = refreshedBeforeSubmit?.betaAppReviewSubmission?.attributes?.betaReviewState ?? '';
    const alreadySubmitted =
      READY_BETA_EXTERNAL_STATES.has(currentExtState) || SUBMITTED_REVIEW_STATES.has(currentReviewState);

    if (!alreadySubmitted) {
      if (currentExtState && currentExtState !== 'READY_FOR_BETA_SUBMISSION') {
        throw new Error(
          `Build ${parts?.preReleaseVersion?.attributes?.version ?? shortVersion ?? ''} (${parts?.build?.attributes?.version ?? buildNumber ?? 'latest'}) cannot be submitted to external testing from state ${currentExtState}.`,
        );
      }
      try {
        await client.post('/v1/betaAppReviewSubmissions', {
          data: {
            type: 'betaAppReviewSubmissions',
            relationships: {
              build: {
                data: { type: 'builds', id: parts.build.id },
              },
            },
          },
        });
        actions.push('submitted_beta_review');
      } catch (error) {
        if (error instanceof AscApiError && error.status === 409) {
          const afterConflict = await fetchBuildWithIncludes(client, { buildId: parts.build.id });
          const extAfter = afterConflict?.buildBetaDetail?.attributes?.externalBuildState ?? '';
          const revAfter = afterConflict?.betaAppReviewSubmission?.attributes?.betaReviewState ?? '';
          if (!READY_BETA_EXTERNAL_STATES.has(extAfter) && !SUBMITTED_REVIEW_STATES.has(revAfter)) {
            throw error;
          }
          actions.push('already_submitted_beta_review');
        } else {
          throw error;
        }
      }
    }
  }

  const finalParts = await fetchBuildWithIncludes(client, { buildId: parts.build.id });
  const finalGroupIds = await resolveAttachedGroupIds(client, finalParts);
  return buildAllGroupsSummary({
    app,
    internalGroups,
    externalGroups,
    attachedIds: finalGroupIds,
    parts: finalParts,
    actions,
  });
}

/**
 * Inspect or configure the TestFlight Public Link on an external beta group.
 */
export async function configureExternalPublicLink({
  client,
  bundleId = DEFAULT_BUNDLE_ID,
  groupName = DEFAULT_EXTERNAL_GROUP,
  enabled,
  limit,
  statusOnly = false,
}) {
  if (!client) throw new Error('ASC client is required.');
  const { app, allGroups } = await fetchAppAndBetaGroups(client, bundleId);
  const group = findExternalGroup(allGroups, groupName);

  const formatSummary = (targetGroup, actions) => ({
    appId: app.id,
    appName: app.attributes?.name ?? null,
    bundleId: app.attributes?.bundleId ?? null,
    externalGroupId: targetGroup.id,
    externalGroupName: targetGroup.attributes?.name ?? null,
    publicLinkEnabled: targetGroup.attributes?.publicLinkEnabled ?? false,
    publicLinkLimitEnabled: targetGroup.attributes?.publicLinkLimitEnabled ?? false,
    publicLinkLimit: targetGroup.attributes?.publicLinkLimit ?? null,
    publicLink: targetGroup.attributes?.publicLink ?? null,
    actions,
  });

  if (statusOnly || enabled === undefined) {
    return formatSummary(group, []);
  }

  let attributes;
  if (enabled) {
    const useMax = limit === undefined || limit === null || limit === '' || String(limit).trim().toLowerCase() === 'max';
    if (useMax) {
      attributes = { publicLinkEnabled: true, publicLinkLimitEnabled: false };
    } else {
      const parsed = Number(limit);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_PUBLIC_LINK_LIMIT) {
        throw new Error(`Invalid publicLinkLimit "${limit}". Expected an integer between 1 and ${MAX_PUBLIC_LINK_LIMIT}, or "max".`);
      }
      attributes = { publicLinkEnabled: true, publicLinkLimitEnabled: true, publicLinkLimit: parsed };
    }
  } else {
    attributes = { publicLinkEnabled: false };
  }

  const currentEnabled = group.attributes?.publicLinkEnabled === true;
  const currentLimitEnabled = group.attributes?.publicLinkLimitEnabled === true;
  const currentLimit = group.attributes?.publicLinkLimit ?? null;
  const alreadyMatches = enabled
    ? currentEnabled &&
      currentLimitEnabled === attributes.publicLinkLimitEnabled &&
      (!attributes.publicLinkLimitEnabled || currentLimit === attributes.publicLinkLimit)
    : !currentEnabled;

  if (alreadyMatches) {
    return formatSummary(group, []);
  }

  const resp = await client.patch(`/v1/betaGroups/${encodeURIComponent(group.id)}`, {
    data: { type: 'betaGroups', id: group.id, attributes },
  });
  const updatedGroup = resp?.data ?? (await client.get(`/v1/betaGroups/${encodeURIComponent(group.id)}`))?.data ?? group;
  return formatSummary(updatedGroup, [
    !enabled ? 'disabled_public_link' : currentEnabled ? 'updated_public_link' : 'enabled_public_link',
  ]);
}

function extractPlistScalarViaPlutil(plistPath, keyPath) {
  try {
    const out = execFileSync('plutil', ['-extract', keyPath, 'raw', plistPath], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { available: true, value: out.trim() };
  } catch (error) {
    if (error && typeof error === 'object' && error.code === 'ENOENT') {
      return { available: false, value: '' };
    }
    return { available: true, value: '' };
  }
}

function extractXmlDictBlock(xml, keyName) {
  const keyMatch = new RegExp(`<key>\\s*${keyName}\\s*</key>\\s*<dict>`).exec(xml);
  if (!keyMatch) return null;
  let cursor = keyMatch.index + keyMatch[0].length;
  let depth = 1;
  const tagRe = /<\/?dict\b[^>]*>/g;
  tagRe.lastIndex = cursor;
  let match;
  while ((match = tagRe.exec(xml)) !== null) {
    if (match[0].startsWith('</')) {
      depth -= 1;
      if (depth === 0) return xml.slice(cursor, match.index);
    } else if (!match[0].endsWith('/>')) {
      depth += 1;
    }
  }
  return null;
}

function extractXmlString(xmlBlock, keyName) {
  if (!xmlBlock) return '';
  const match = new RegExp(`<key>\\s*${keyName}\\s*</key>\\s*<string>([^<]*)</string>`).exec(xmlBlock);
  return match ? match[1].trim() : '';
}

function extractPlistVersionsViaPython(plistPath) {
  try {
    const out = execFileSync(
      'python3',
      [
        '-c',
        [
          'import json, plistlib, sys',
          'with open(sys.argv[1], "rb") as fh:',
          '    doc = plistlib.load(fh)',
          'app = doc.get("ApplicationProperties") if isinstance(doc, dict) else None',
          'src = app if isinstance(app, dict) else (doc if isinstance(doc, dict) else {})',
          'short = str(src.get("CFBundleShortVersionString") or (doc.get("CFBundleShortVersionString") if isinstance(doc, dict) else "") or "").strip()',
          'build = str(src.get("CFBundleVersion") or (doc.get("CFBundleVersion") if isinstance(doc, dict) else "") or "").strip()',
          'print(json.dumps({"shortVersion": short, "buildNumber": build}))',
        ].join('\n'),
        plistPath,
      ],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    const parsed = JSON.parse(out);
    return {
      available: true,
      shortVersion: String(parsed?.shortVersion ?? '').trim(),
      buildNumber: String(parsed?.buildNumber ?? '').trim(),
    };
  } catch {
    return { available: false, shortVersion: '', buildNumber: '' };
  }
}

/**
 * Read CFBundleShortVersionString and CFBundleVersion from an Xcode .xcarchive Info.plist.
 */
export function readArchiveVersions(archiveInfoPlistPath, options = {}) {
  const usePlutil = options.usePlutil !== false;
  const usePythonPlistlib = options.usePythonPlistlib !== false;
  let shortVersion = '';
  let buildNumber = '';
  let plutilAvailable = usePlutil;

  if (usePlutil) {
    const shortApp = extractPlistScalarViaPlutil(archiveInfoPlistPath, 'ApplicationProperties.CFBundleShortVersionString');
    plutilAvailable = shortApp.available;
    if (plutilAvailable) {
      shortVersion =
        shortApp.value ||
        extractPlistScalarViaPlutil(archiveInfoPlistPath, 'CFBundleShortVersionString').value;
      buildNumber =
        extractPlistScalarViaPlutil(archiveInfoPlistPath, 'ApplicationProperties.CFBundleVersion').value ||
        extractPlistScalarViaPlutil(archiveInfoPlistPath, 'CFBundleVersion').value;
    }
  }

  if (!plutilAvailable && usePythonPlistlib && fs.existsSync(archiveInfoPlistPath)) {
    const pyParsed = extractPlistVersionsViaPython(archiveInfoPlistPath);
    if (pyParsed.available) {
      shortVersion = pyParsed.shortVersion;
      buildNumber = pyParsed.buildNumber;
    }
  }

  if (!plutilAvailable && (!shortVersion || !buildNumber)) {
    const xml = fs.readFileSync(archiveInfoPlistPath, 'utf8');
    const appProps = extractXmlDictBlock(xml, 'ApplicationProperties');
    const block = appProps ?? xml;
    shortVersion = extractXmlString(block, 'CFBundleShortVersionString');
    buildNumber = extractXmlString(block, 'CFBundleVersion');
  }

  if (!shortVersion || !buildNumber) {
    throw new Error(`Unable to read CFBundleShortVersionString / CFBundleVersion from ${archiveInfoPlistPath}.`);
  }
  return { shortVersion, buildNumber };
}

function parseArgs(argv) {
  const positionals = [];
  const flags = {
    noSync: false,
    latest: false,
    enable: false,
    disable: false,
    limit: '',
    whatsNew: '',
    group: '',
    bundleId: '',
    version: '',
    build: '',
    timeoutSec: 900,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      positionals.push(arg);
      continue;
    }
    const eqIndex = arg.indexOf('=');
    const key = eqIndex === -1 ? arg : arg.slice(0, eqIndex);
    const readValue = () => {
      if (eqIndex !== -1) return arg.slice(eqIndex + 1);
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${key}.\n${USAGE}`);
      i += 1;
      return argv[i];
    };

    switch (key) {
      case '--no-sync':
        flags.noSync = true;
        break;
      case '--latest':
        flags.latest = true;
        break;
      case '--enable':
        flags.enable = true;
        break;
      case '--disable':
        flags.disable = true;
        break;
      case '--limit':
        flags.limit = readValue();
        break;
      case '--whats-new':
        flags.whatsNew = readValue();
        break;
      case '--group':
        flags.group = readValue();
        break;
      case '--bundle-id':
        flags.bundleId = readValue();
        break;
      case '--version':
        flags.version = readValue();
        break;
      case '--build':
        flags.build = readValue();
        break;
      case '--timeout-sec': {
        const parsed = Number(readValue());
        if (!Number.isFinite(parsed) || parsed <= 0) {
          throw new Error(`Invalid --timeout-sec value.\n${USAGE}`);
        }
        flags.timeoutSec = parsed;
        break;
      }
      default:
        throw new Error(`Unknown option: ${key}\n${USAGE}`);
    }
  }

  return { mode: positionals[0] ?? '', positionals: positionals.slice(1), flags };
}

function run(command, args, cwd = root) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function resolveTeamID() {
  const teamID = (process.env.OPL_APPLE_TEAM_ID ?? DEFAULT_TEAM_ID).trim();
  if (!/^[A-Z0-9]{10}$/.test(teamID)) {
    throw new Error('OPL_APPLE_TEAM_ID must be a 10-character Apple Developer Team ID.');
  }
  return teamID;
}

function buildXcodeAuthArgs() {
  const ascConfig = loadCockpitAscConfig({ required: false });
  if (!ascConfig?.privateKeyPath || !ascConfig?.keyId || !ascConfig?.issuerId) {
    return [];
  }
  if (!existsSync(ascConfig.privateKeyPath)) {
    return [];
  }
  return [
    '-authenticationKeyPath',
    ascConfig.privateKeyPath,
    '-authenticationKeyID',
    ascConfig.keyId,
    '-authenticationKeyIssuerID',
    ascConfig.issuerId,
  ];
}

export function buildExportOptionsPlist(mode, teamID) {
  const destination = mode === 'upload' ? 'upload' : 'export';
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0"><dict>',
    '<key>method</key><string>app-store-connect</string>',
    `<key>destination</key><string>${destination}</string>`,
    '<key>signingStyle</key><string>manual</string>',
    '<key>signingCertificate</key><string>Apple Distribution</string>',
    `<key>teamID</key><string>${teamID}</string>`,
    '<key>manageAppVersionAndBuildNumber</key><false/>',
    '<key>uploadSymbols</key><true/>',
    '<key>provisioningProfiles</key><dict>',
    '<key>cn.gaofeng.oplfleetcockpit</key><string>OPL Cockpit App Store 2026</string>',
    '<key>cn.gaofeng.oplfleetcockpit.widgets</key><string>OPL Cockpit Widgets App Store 2026</string>',
    '</dict>',
    '</dict></plist>',
  ].join('');
}

async function runSyncAfterUpload({ shortVersion, buildNumber, flags }) {
  const ascConfig = loadCockpitAscConfig({
    required: false,
    bundleId: flags.bundleId || undefined,
    externalGroup: flags.group || undefined,
  });
  if (!ascConfig) {
    console.log(
      'App Store Connect API is not configured (~/.config/opl/asc-testflight.json or OPL_ASC_* env vars); skipping automatic TestFlight group sync.',
    );
    return null;
  }
  const client = createAscClient(ascConfig);
  const summary = await syncBuildToAllGroups({
    client,
    bundleId: ascConfig.bundleId,
    shortVersion,
    buildNumber,
    whatsNew: flags.whatsNew,
    timeoutMs: flags.timeoutSec * 1000,
    onProgress: (line) => console.log(line),
  });
  console.log(JSON.stringify(summary, null, 2));
  return summary;
}

async function main() {
  const { mode, positionals, flags } = parseArgs(process.argv.slice(2));
  if (!['archive', 'export', 'upload', 'sync-groups', 'status', 'public-link'].includes(mode)) {
    throw new Error(USAGE);
  }

  if (mode === 'public-link') {
    if (flags.enable && flags.disable) {
      throw new Error(`--enable and --disable cannot be used together.\n${USAGE}`);
    }
    const ascConfig = loadCockpitAscConfig({
      required: true,
      bundleId: flags.bundleId || undefined,
      externalGroup: flags.group || undefined,
    });
    const client = createAscClient(ascConfig);
    const enabled = flags.enable ? true : flags.disable ? false : undefined;
    const summary = await configureExternalPublicLink({
      client,
      bundleId: ascConfig.bundleId,
      groupName: ascConfig.externalGroup,
      enabled,
      limit: flags.limit || undefined,
      statusOnly: enabled === undefined,
    });
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  if (mode === 'status' || mode === 'sync-groups') {
    const shortVersion = flags.version.trim();
    const buildNumber = flags.build.trim();
    if (!flags.latest && (!shortVersion || !buildNumber)) {
      throw new Error(`Pass --latest or both --version and --build for ${mode}.\n${USAGE}`);
    }
    const ascConfig = loadCockpitAscConfig({
      required: true,
      bundleId: flags.bundleId || undefined,
      externalGroup: flags.group || undefined,
    });
    const client = createAscClient(ascConfig);
    const summary = await syncBuildToAllGroups({
      client,
      bundleId: ascConfig.bundleId,
      shortVersion: flags.latest ? undefined : shortVersion,
      buildNumber: flags.latest ? undefined : buildNumber,
      latest: flags.latest,
      whatsNew: flags.whatsNew,
      timeoutMs: flags.timeoutSec * 1000,
      statusOnly: mode === 'status',
      onProgress: (line) => console.log(line),
    });
    console.log(JSON.stringify(summary, null, 2));
    return;
  }

  const directory = positionals[0] ?? '';
  if (!directory || !path.isAbsolute(directory)) {
    throw new Error(USAGE);
  }
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const archive = path.join(directory, 'OPLFleetCockpit.xcarchive');
  const teamID = resolveTeamID();
  const authArgs = buildXcodeAuthArgs();

  if (mode === 'archive') {
    if (existsSync(archive)) throw new Error('Archive already exists; use a new directory for changed source.');
    run('xcodegen', ['generate'], path.join(root, 'ios-app'));
    run('xcodebuild', [
      'archive',
      '-project',
      'ios-app/OPLFleetCockpit.xcodeproj',
      '-scheme',
      'OPLFleetCockpit',
      '-configuration',
      'Release',
      '-destination',
      'generic/platform=iOS',
      '-archivePath',
      archive,
      `DEVELOPMENT_TEAM=${teamID}`,
      '-allowProvisioningUpdates',
      ...authArgs,
    ]);
    return;
  }

  const archiveInfoPlist = path.join(archive, 'Info.plist');
  if (!existsSync(archiveInfoPlist)) {
    throw new Error('Create and verify the archive before export or upload.');
  }
  const optionsPlist = path.join(directory, mode === 'upload' ? 'UploadOptions.plist' : 'ExportOptions.plist');
  writeFileSync(optionsPlist, buildExportOptionsPlist(mode, teamID), { mode: 0o600 });
  run('xcodebuild', [
    '-exportArchive',
    '-archivePath',
    archive,
    '-exportOptionsPlist',
    optionsPlist,
    '-exportPath',
    path.join(directory, 'export'),
    '-allowProvisioningUpdates',
    ...authArgs,
  ]);

  if (mode === 'upload' && !flags.noSync) {
    const { shortVersion, buildNumber } = readArchiveVersions(archiveInfoPlist);
    await runSyncAfterUpload({ shortVersion, buildNumber, flags });
  }
}

function isDirectCliEntry() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(process.argv[1]);
  } catch {
    return import.meta.url === pathToFileURL(process.argv[1]).href;
  }
}

if (isDirectCliEntry()) {
  await main();
}
