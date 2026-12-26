import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { load } from '../vendor/js-yaml.mjs';
import gate from '../.github/scripts/gate.cjs';
import edge from '../.github/scripts/edge.cjs';

const zip = Buffer.from('release fixture');
const digest = createHash('sha256').update(zip).digest('hex');
const tag = 'v2.0.0';
const age = 48 * 3600000;
const env = { EDGE_PRODUCT_ID: '12345678-1234-1234-1234-123456789abc', EDGE_API_KEY: 'test', EDGE_CLIENT_ID: 'fixture' };
const date = ms => new Date(ms).toISOString();

function fixture() {
    const release = {
        id: 7, tag_name: tag, draft: false, prerelease: false, published_at: date(Date.now() - 5000),
        assets: [{ name: 'FavoriteTab_2.0.0.zip', id: 5, size: zip.length, state: 'uploaded', digest: 'sha256:' + digest }],
    };
    const run = {
        id: 20, run_number: 4, run_attempt: 1, display_title: 'Package release ' + tag, created_at: date(Date.now()),
        event: 'release', head_sha: 'abc', conclusion: 'success', status: 'completed',
    };
    const runs = [run], issues = [], releases = [release], changes = [];
    const repos = {
        listReleases: () => releases,
        getCommit: async () => ({ data: { sha: 'abc' } }),
        getRelease: async () => ({ data: release }),
        getReleaseAsset: async () => ({ data: zip }),
        updateRelease: async patch => {
            changes.push(patch);
            return { data: { ...release, ...patch } };
        },
    };
    const github = {
        paginate: fn => fn(),
        rest: { repos, issues: { listForRepo: () => issues }, actions: {
            listWorkflowRuns: () => runs,
            listJobsForWorkflowRun: () => [{ name: 'Verified ZIP ' + digest, conclusion: 'success' }],
        } },
    };
    return { github, release, releases, issues, runs, run, changes };
}

test('48 hours applies only to promotion and never permits a prerelease to reach Edge', async () => {
    const { release, github, changes } = fixture();
    assert.ok(await gate.check(github, {}, false, tag, 20));
    release.prerelease = true;
    const at = Date.parse(release.published_at);
    assert.equal(gate.candidate(release, true, at + age - 1), false);
    assert.ok(gate.candidate(release, true, at + age));
    assert.equal(await gate.promote(github, {}), undefined);
    release.published_at = date(at - age);
    assert.equal(await gate.check(github, {}, false, tag), undefined);
    assert.equal(await gate.promote(github, {}), tag);
    assert.deepEqual(changes, [{ release_id: 7, prerelease: false, make_latest: 'true' }]);
});

test('holds, missing assets, moved tags, newer releases and failing reruns block both gates', async () => {
    for (const mutate of [
        f => f.release.name = '[NO-RELEASE]',
        f => f.release.body = '[build-in-progress]',
        f => f.release.draft = true,
        f => f.release.assets[0].size = 0,
        f => f.release.assets[0].digest = 'changed',
        f => f.release.assets = [],
        f => f.run.head_sha = 'def',
        f => f.run.event = 'workflow_dispatch',
        f => f.run.created_at = date(0),
        f => f.runs.push({ ...f.run, run_number: 5, conclusion: 'failure' }),
        f => f.issues.push({ number: 1 }),
        f => f.releases.push({ ...f.release, id: 9, tag_name: 'v3.0.0', published_at: date(Date.now()) }),
        f => f.github.rest.repos.getRelease = async () => ({ data: { ...f.release, id: 8 } }),
    ]) {
        for (const pre of [true, false]) {
            const f = fixture();
            f.release.prerelease = pre;
            f.release.published_at = date(Date.now() - age * 2);
            mutate(f);
            assert.equal(await gate.check(f.github, {}, pre, tag), undefined, String(mutate));
        }
    }
});

test('failed publish returns only the triggering release to draft', async () => {
    const { release, github, changes } = fixture();
    const flow = load(readFileSync(new URL('../.github/workflows/post_release.yml', import.meta.url), 'utf8'));
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
    const rollback = new AsyncFunction('github', 'context', flow.jobs.rollback.steps[0].with.script);
    const context = { repo: {}, payload: { release: { ...release } } };
    await rollback(github, context);
    assert.deepEqual(changes, [{ release_id: 7, draft: true }]);
    release.published_at = date(Date.now());
    await rollback(github, context);
    assert.equal(changes.length, 1);
});

test('Edge pauses only on actionable submission failures, never on package failures', async () => {
    const endpoint = 'https://api.addons.microsoftedge.microsoft.com/v1/products/test/submissions';
    for (const errorCode of ['ModuleStateUnPublishable', 'SubmissionValidationError', 'InProgressSubmission']) {
        const request = async (_, options) => options.method === 'POST'
            ? new Response(null, { status: 202, headers: { location: '/operations/op1' } })
            : Response.json({ status: 'Failed', errorCode, errors: [{ message: 'Missing field' }] });
        for (const url of [endpoint, endpoint + '/draft/package']) {
            await assert.rejects(edge.operation(url, {}, '', '', request, async () => {}), error => {
                const actionable = url === endpoint && errorCode !== 'InProgressSubmission';
                assert.equal(error instanceof edge.DraftValidationError, actionable);
                if (actionable) assert.equal(error.details, 'Missing field');
                return true;
            });
        }
    }
});

test('Edge approval requires the matching owner, environment and current attempt', async () => {
    const entry = { user: { login: 'owner' }, state: 'approved', environments: [{ name: 'edge-store-review' }], comment: '确认 2\r\nReview notes' };
    const read = changes => edge.readReview({ request: async (_, params) => {
        assert.equal(params.run_id, 99);
        return { data: [{ ...entry, ...changes }] };
    } }, { owner: 'owner', repo: 'repo' }, 99, '2');
    assert.deepEqual(await read({}), { notes: 'Review notes' });
    assert.deepEqual(await read({ comment: '确认 2' }), { notes: '' });
    for (const change of [{ comment: '' }, { comment: '确认 1' }, { state: 'rejected' },
        { user: { login: 'other' } }, { environments: [{ name: 'edge-store' }] }]) {
        await assert.rejects(read(change));
    }
});

test('resuming a verified draft posts only notes and respects new release holds', async () => {
    const f = fixture();
    const approved = await gate.check(f.github, {}, false);
    const posts = [];
    const request = async (url, options) => {
        if (url.includes('getproductdetailsbycrxid')) return Response.json({ crxId: url.split('/').pop(), version: '1.9.9' });
        if (options.method === 'POST') {
            assert.ok(url.endsWith('/submissions'));
            posts.push(JSON.parse(options.body));
            return new Response(null, { status: 202, headers: { location: '/operations/abc' } });
        }
        return Response.json({ status: 'Succeeded' });
    };
    const resume = () => edge.submit(f.github, {}, approved, env, request, async () => {}, { notes: 'Review notes' });
    await resume();
    f.issues.push({ number: 2 });
    await assert.rejects(resume(), /eligible/);
    assert.deepEqual(posts, [{ notes: 'Review notes' }]);
});

test('Edge uploads verified bytes before submission and rechecks holds after upload', async () => {
    for (const condition of ['success', 'hold', 'same', 'tampered', 'failed']) {
        const f = fixture();
        const approved = await gate.check(f.github, {}, false);
        const posts = [];
        if (condition === 'tampered') f.github.rest.repos.getReleaseAsset = async () => ({ data: Buffer.from('wrong') });
        const request = async (url, options) => {
            if (url.includes('getproductdetailsbycrxid')) {
                assert.equal(options.headers, undefined);
                return Response.json({ crxId: url.split('/').pop(), version: condition === 'same' ? '2.0.0' : '1.9.9' });
            }
            assert.equal(new URL(url).origin, 'https://api.addons.microsoftedge.microsoft.com');
            assert.equal(options.headers.Authorization, 'ApiKey test');
            if (options.method === 'POST') {
                posts.push(url);
                if (posts.length === 1) assert.deepEqual(options.body, zip);
                return new Response(null, { status: 202, headers: { location: '/operations/operation-1' } });
            }
            if (condition === 'hold') f.issues.push({ number: 2 });
            return Response.json({ status: condition === 'failed' ? 'Failed' : 'Succeeded' });
        };
        const result = edge.submit(f.github, {}, approved, env, request, async () => {});
        if (['hold', 'tampered', 'failed'].includes(condition)) await assert.rejects(result);
        else await result;
        assert.equal(posts.length, { success: 2, hold: 1, same: 0, tampered: 0, failed: 1 }[condition]);
        if (posts.length) assert.ok(posts[0].endsWith('/submissions/draft/package'));
        if (posts.length === 2) assert.ok(posts[1].endsWith('/submissions'));
    }
});
