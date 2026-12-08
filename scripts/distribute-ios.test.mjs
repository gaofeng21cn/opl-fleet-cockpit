import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  DEFAULT_BUNDLE_ID,
  DEFAULT_EXTERNAL_GROUP,
  buildExportOptionsPlist,
  createAscClient,
  loadCockpitAscConfig,
  syncBuildToAllGroups,
} from './distribute-ios.mjs';

function makeTempP8Key() {
  const { privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  return privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
}

function jsonResponse(status, body) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('loadCockpitAscConfig defaults to Cockpit bundleId and externalGroup even when shared file targets another app', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cockpit-asc-cfg-'));
  try {
    const keyPath = path.join(tmpDir, 'AuthKey.p8');
    fs.writeFileSync(keyPath, makeTempP8Key(), 'utf8');
    const configPath = path.join(tmpDir, 'asc.json');
    fs.writeFileSync(
      configPath,
      JSON.stringify({
        issuerId: 'issuer-123',
        keyId: 'KEY12345',
        privateKeyPath: keyPath,
        bundleId: 'com.onepersonlab.link',
        externalGroup: 'OPL Link External',
      }),
      'utf8',
    );

    const cfg = loadCockpitAscConfig({ configPath, env: {}, required: true });
    assert.equal(cfg.bundleId, DEFAULT_BUNDLE_ID);
    assert.equal(cfg.externalGroup, DEFAULT_EXTERNAL_GROUP);
    assert.equal(cfg.issuerId, 'issuer-123');
    assert.equal(cfg.keyId, 'KEY12345');

    const overridden = loadCockpitAscConfig({
      configPath,
      env: { OPL_COCKPIT_BUNDLE_ID: 'cn.gaofeng.custom', OPL_COCKPIT_EXTERNAL_GROUP: 'Custom External' },
      required: true,
    });
    assert.equal(overridden.bundleId, 'cn.gaofeng.custom');
    assert.equal(overridden.externalGroup, 'Custom External');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('syncBuildToAllGroups attaches manual internal groups, skips auto internal groups, attaches all external groups, and submits Beta review', async () => {
  const privateKeyPem = makeTempP8Key();
  const attachedPosts = [];
  let betaDetailPatched = null;
  let reviewSubmitted = null;
  let whatsNewPosted = null;

  const client = createAscClient({
    issuerId: 'issuer-1',
    keyId: 'key-1',
    privateKeyPem,
    fetchImpl: async (url, init = {}) => {
      const { pathname, search } = new URL(url);
      const method = init.method ?? 'GET';
      const body = init.body ? JSON.parse(init.body) : undefined;

      if (method === 'GET' && pathname === '/v1/apps') {
        return jsonResponse(200, {
          data: [{ id: 'app-cockpit', attributes: { name: 'OPL Cockpit', bundleId: DEFAULT_BUNDLE_ID } }],
        });
      }
      if (method === 'GET' && pathname === '/v1/apps/app-cockpit/betaGroups') {
        return jsonResponse(200, {
          data: [
            { id: 'grp-int-manual', attributes: { name: 'Automatic Testers', isInternalGroup: true, hasAccessToAllBuilds: false } },
            { id: 'grp-int-auto', attributes: { name: 'OPL Cockpit Internal Auto', isInternalGroup: true, hasAccessToAllBuilds: true } },
            { id: 'grp-ext-1', attributes: { name: 'OPL Cockpit External', isInternalGroup: false, publicLinkEnabled: true, publicLink: 'https://testflight.apple.com/join/abc' } },
            { id: 'grp-ext-2', attributes: { name: 'VIP Testers', isInternalGroup: false, publicLinkEnabled: false, publicLink: null } },
          ],
        });
      }
      if (method === 'GET' && pathname === '/v1/builds' && search.includes('filter%5Bversion%5D=7')) {
        return jsonResponse(200, {
          data: [
            {
              id: 'build-7',
              attributes: { version: '7', processingState: 'VALID', usesNonExemptEncryption: false },
              relationships: {
                preReleaseVersion: { data: { type: 'preReleaseVersions', id: 'prv-2' } },
                buildBetaDetail: { data: { type: 'buildBetaDetails', id: 'bbd-7' } },
                betaGroups: { data: [] },
              },
            },
          ],
          included: [
            { type: 'preReleaseVersions', id: 'prv-2', attributes: { version: '2.0.0' } },
            {
              type: 'buildBetaDetails',
              id: 'bbd-7',
              attributes: {
                autoNotifyEnabled: false,
                internalBuildState: 'READY_FOR_BETA_TESTING',
                externalBuildState: 'READY_FOR_BETA_SUBMISSION',
              },
            },
          ],
        });
      }
      if (method === 'GET' && pathname === '/v1/builds/build-7/betaBuildLocalizations') {
        return jsonResponse(200, { data: [] });
      }
      if (method === 'POST' && pathname === '/v1/betaBuildLocalizations') {
        whatsNewPosted = body;
        return jsonResponse(201, { data: { id: 'bbl-1', attributes: body.data.attributes } });
      }
      if (method === 'POST' && /\/relationships\/builds$/.test(pathname)) {
        attachedPosts.push({ pathname, buildIds: body.data.map((d) => d.id) });
        return jsonResponse(204);
      }
      if (method === 'PATCH' && pathname === '/v1/buildBetaDetails/bbd-7') {
        betaDetailPatched = body.data.attributes;
        return jsonResponse(200, { data: { id: 'bbd-7', attributes: { autoNotifyEnabled: true } } });
      }
      if (method === 'POST' && pathname === '/v1/betaAppReviewSubmissions') {
        reviewSubmitted = body.data.relationships.build.data.id;
        return jsonResponse(201, {
          data: { id: 'rev-1', attributes: { betaReviewState: 'WAITING_FOR_REVIEW' } },
        });
      }
      if (method === 'GET' && pathname === '/v1/builds/build-7') {
        const finalGroupRefs = attachedPosts.map((p) => {
          const m = /\/v1\/betaGroups\/([^/]+)\/relationships\/builds/.exec(p.pathname);
          return { type: 'betaGroups', id: m[1] };
        });
        return jsonResponse(200, {
          data: {
            id: 'build-7',
            attributes: { version: '7', processingState: 'VALID', usesNonExemptEncryption: false },
            relationships: {
              preReleaseVersion: { data: { type: 'preReleaseVersions', id: 'prv-2' } },
              buildBetaDetail: { data: { type: 'buildBetaDetails', id: 'bbd-7' } },
              betaAppReviewSubmission: reviewSubmitted ? { data: { type: 'betaAppReviewSubmissions', id: 'rev-1' } } : undefined,
              betaGroups: { data: finalGroupRefs },
            },
          },
          included: [
            { type: 'preReleaseVersions', id: 'prv-2', attributes: { version: '2.0.0' } },
            {
              type: 'buildBetaDetails',
              id: 'bbd-7',
              attributes: {
                autoNotifyEnabled: Boolean(betaDetailPatched?.autoNotifyEnabled),
                internalBuildState: 'IN_BETA_TESTING',
                externalBuildState: reviewSubmitted ? 'WAITING_FOR_BETA_REVIEW' : 'READY_FOR_BETA_SUBMISSION',
              },
            },
            ...(reviewSubmitted
              ? [{ type: 'betaAppReviewSubmissions', id: 'rev-1', attributes: { betaReviewState: 'WAITING_FOR_REVIEW' } }]
              : []),
          ],
        });
      }
      throw new Error(`Unexpected request: ${method} ${pathname}${search}`);
    },
  });

  const summary = await syncBuildToAllGroups({
    client,
    shortVersion: '2.0.0',
    buildNumber: '7',
    whatsNew: 'Sync all TestFlight groups',
  });

  assert.deepEqual(
    attachedPosts.map((p) => p.pathname),
    [
      '/v1/betaGroups/grp-int-manual/relationships/builds',
      '/v1/betaGroups/grp-ext-1/relationships/builds',
      '/v1/betaGroups/grp-ext-2/relationships/builds',
    ],
  );
  assert.equal(whatsNewPosted?.data?.attributes?.whatsNew, 'Sync all TestFlight groups');
  assert.deepEqual(betaDetailPatched, { autoNotifyEnabled: true });
  assert.equal(reviewSubmitted, 'build-7');
  assert.equal(summary.betaReviewState, 'WAITING_FOR_REVIEW');
  assert.equal(summary.internalGroups.every((g) => g.attached === true), true);
  assert.equal(summary.externalGroups.length, 2);
  assert.equal(summary.externalGroups.every((g) => g.attached === true), true);
  assert.deepEqual(summary.actions, [
    'updated_whats_new',
    'attached_internal_groups',
    'attached_external_groups',
    'enabled_auto_notify',
    'submitted_beta_review',
  ]);
});

test('syncBuildToAllGroups statusOnly performs zero mutations and tolerates 409 beta review conflict', async () => {
  const privateKeyPem = makeTempP8Key();
  const mutations = [];
  let postReviewAttempted = false;
  const client = createAscClient({
    issuerId: 'issuer-1',
    keyId: 'key-1',
    privateKeyPem,
    fetchImpl: async (url, init = {}) => {
      const { pathname } = new URL(url);
      const method = init.method ?? 'GET';
      if (method !== 'GET') mutations.push(`${method} ${pathname}`);

      if (method === 'GET' && pathname === '/v1/apps') {
        return jsonResponse(200, {
          data: [{ id: 'app-cockpit', attributes: { name: 'OPL Cockpit', bundleId: DEFAULT_BUNDLE_ID } }],
        });
      }
      if (method === 'GET' && pathname === '/v1/apps/app-cockpit/betaGroups') {
        return jsonResponse(200, {
          data: [
            { id: 'grp-int-auto', attributes: { name: 'OPL Cockpit Internal Auto', isInternalGroup: true, hasAccessToAllBuilds: true } },
            { id: 'grp-ext-1', attributes: { name: 'OPL Cockpit External', isInternalGroup: false, publicLinkEnabled: true } },
          ],
        });
      }
      if (method === 'GET' && pathname === '/v1/builds') {
        return jsonResponse(200, {
          data: [
            {
              id: 'build-8',
              attributes: { version: '8', processingState: 'VALID', usesNonExemptEncryption: false },
              relationships: {
                preReleaseVersion: { data: { type: 'preReleaseVersions', id: 'prv-2' } },
                buildBetaDetail: { data: { type: 'buildBetaDetails', id: 'bbd-8' } },
                betaGroups: { data: [{ type: 'betaGroups', id: 'grp-ext-1' }] },
              },
            },
          ],
          included: [
            { type: 'preReleaseVersions', id: 'prv-2', attributes: { version: '2.0.0' } },
            {
              type: 'buildBetaDetails',
              id: 'bbd-8',
              attributes: {
                autoNotifyEnabled: true,
                internalBuildState: 'IN_BETA_TESTING',
                externalBuildState: 'READY_FOR_BETA_SUBMISSION',
              },
            },
          ],
        });
      }
      if (method === 'POST' && pathname === '/v1/betaAppReviewSubmissions') {
        postReviewAttempted = true;
        return jsonResponse(409, { errors: [{ code: 'STATE_ERROR', title: 'Already submitted' }] });
      }
      if (method === 'GET' && pathname === '/v1/builds/build-8') {
        return jsonResponse(200, {
          data: {
            id: 'build-8',
            attributes: { version: '8', processingState: 'VALID', usesNonExemptEncryption: false },
            relationships: {
              preReleaseVersion: { data: { type: 'preReleaseVersions', id: 'prv-2' } },
              buildBetaDetail: { data: { type: 'buildBetaDetails', id: 'bbd-8' } },
              betaAppReviewSubmission: postReviewAttempted
                ? { data: { type: 'betaAppReviewSubmissions', id: 'rev-8' } }
                : undefined,
              betaGroups: { data: [{ type: 'betaGroups', id: 'grp-ext-1' }] },
            },
          },
          included: [
            { type: 'preReleaseVersions', id: 'prv-2', attributes: { version: '2.0.0' } },
            {
              type: 'buildBetaDetails',
              id: 'bbd-8',
              attributes: {
                autoNotifyEnabled: true,
                internalBuildState: 'IN_BETA_TESTING',
                externalBuildState: postReviewAttempted ? 'IN_BETA_REVIEW' : 'READY_FOR_BETA_SUBMISSION',
              },
            },
            ...(postReviewAttempted
              ? [{ type: 'betaAppReviewSubmissions', id: 'rev-8', attributes: { betaReviewState: 'IN_REVIEW' } }]
              : []),
          ],
        });
      }
      throw new Error(`Unexpected request: ${method} ${pathname}`);
    },
  });

  const statusResult = await syncBuildToAllGroups({ client, latest: true, statusOnly: true });
  assert.deepEqual(mutations, []);
  assert.deepEqual(statusResult.actions, []);
  assert.equal(statusResult.internalGroups[0].attached, true);
  assert.equal(statusResult.externalGroups[0].attached, true);

  const conflictHandled = await syncBuildToAllGroups({ client, latest: true });
  assert.deepEqual(conflictHandled.actions, ['already_submitted_beta_review']);
  assert.equal(conflictHandled.betaReviewState, 'IN_REVIEW');

  const plist = buildExportOptionsPlist('upload', 'SVVC4TA784');
  assert.ok(plist.includes('<key>signingStyle</key><string>manual</string>'));
  assert.ok(plist.includes('<key>cn.gaofeng.oplfleetcockpit</key><string>OPL Cockpit App Store 2026</string>'));
  assert.ok(plist.includes('<key>cn.gaofeng.oplfleetcockpit.widgets</key><string>OPL Cockpit Widgets App Store 2026</string>'));
});
