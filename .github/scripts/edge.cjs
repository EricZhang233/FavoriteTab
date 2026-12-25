const { createHash } = require('node:crypto');
const { setTimeout: wait } = require('node:timers/promises');
const { check, same } = require('./gate.cjs');

const extension = 'dnakamdnleebbfhkollabgcgkkfgbklb';

class DraftValidationError extends Error {
    constructor(data) {
        super(data.errorCode);
        this.details = [data.message, ...[data.errors].flat()].map(item =>
            typeof item === 'string' ? item : item?.message).filter(Boolean).join('\n').slice(0, 3000);
    }
}

function checkValidation(endpoint, data) {
    if (endpoint.endsWith('/submissions') &&
        ['ModuleStateUnPublishable', 'SubmissionValidationError'].includes(data?.errorCode)) {
        throw new DraftValidationError(data);
    }
}

async function operation(endpoint, headers, body, contentType, request = fetch, pause = wait) {
    const options = { redirect: 'error', method: 'POST', headers: { ...headers, 'Content-Type': contentType }, body };
    const response = await request(endpoint, { ...options, signal: AbortSignal.timeout(90000) });
    if ([400, 422].includes(response.status)) checkValidation(endpoint, await response.json().catch(() => null));
    const id = response.headers.get('location')?.split('/').pop();
    if (response.status !== 202 || !id || !/^[a-z0-9-]+$/i.test(id)) throw Error('Edge did not accept operation: HTTP ' + response.status);
    for (let attempt = 0; attempt < 60; attempt++) {
        await pause(10000);
        const result = await request(endpoint + '/operations/' + id, { headers, redirect: 'error', signal: AbortSignal.timeout(30000) });
        if (!result.ok) throw Error('Edge status check failed: HTTP ' + result.status);
        const data = await result.json();
        if (data.status === 'Succeeded') return id;
        if (data.status === 'Failed') checkValidation(endpoint, data);
        if (data.status !== 'InProgress') throw Error('Edge operation failed: ' + (data.errorCode ?? data.status));
    }
    throw Error('Edge status timeout. Check Partner Center before retrying.');
}

async function submit(github, repo, approved, env = process.env, request = fetch, pause = wait, review = null) {
    const { compareVersions } = await import('../../settings/about.js');
    const listing = await request('https://microsoftedge.microsoft.com/addons/getproductdetailsbycrxid/' + extension,
        { redirect: 'error', signal: AbortSignal.timeout(30000) });
    if (!listing.ok) throw Error('Edge listing unavailable');
    const { crxId, version } = await listing.json();
    if (crxId !== extension || typeof version !== 'string') throw Error('Unexpected Edge listing');
    if (compareVersions(approved.tag.slice(1), version) <= 0) return 'Skipped: store version ' + version;
    const { EDGE_PRODUCT_ID: product, EDGE_CLIENT_ID: client, EDGE_API_KEY: key } = env;
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(product) || !client || !key) throw Error('Missing Edge credentials or invalid product GUID');
    const base = 'https://api.addons.microsoftedge.microsoft.com/v1/products/' + product + '/submissions';
    const headers = { Authorization: 'ApiKey ' + key, 'X-ClientID': client };
    const guard = async () => {
        const current = await check(github, repo, false, approved.tag, approved.run);
        if (!same(approved, current)) throw Error('Release no longer eligible');
    };
    const { data } = await github.rest.repos.getReleaseAsset({ ...repo, asset_id: approved.asset, headers: { accept: 'application/octet-stream' } });
    const zip = Buffer.from(data);
    if (createHash('sha256').update(zip).digest('hex') !== approved.digest) throw Error('Unverified ZIP');
    if (!review) {
        await guard();
        await operation(base + '/draft/package', headers, zip, 'application/zip', request, pause);
    }
    await guard();
    const notes = JSON.stringify({ notes: review?.notes || 'FavoriteTab ' + approved.tag + '. No sign-in required. Open a new tab to test.' });
    const id = await operation(base, headers, notes, 'application/json', request, pause);
    return 'Submitted to Partner Center: ' + id;
}

async function readReview(github, repo, runId, attempt) {
    const { data } = await github.request('GET /repos/{owner}/{repo}/actions/runs/{run_id}/approvals', {
        ...repo, run_id: runId,
    });
    const approvals = data.filter(entry => entry.state === 'approved' &&
        entry.user?.login === repo.owner &&
        entry.environments?.some(env => env.name === 'edge-store-review'));
    const prefix = '确认 ' + attempt;
    const matches = approvals.map(entry => entry.comment?.trim() || '')
        .filter(text => text === prefix || text.startsWith(prefix + '\n') || text.startsWith(prefix + '\r\n'));
    if (matches.length !== 1) throw Error('请由仓库所有者审核，第一行填写「' + prefix + '」，并确认商店草稿版本。');
    return { notes: matches[0].slice(prefix.length).trim() };
}

async function runStore({ github, context, core }, resume = false) {
    const approved = JSON.parse(process.env.APPROVED);
    const attempt = process.env.GITHUB_RUN_ATTEMPT;
    const review = resume ? await readReview(github, context.repo, context.runId, attempt) : null;
    try {
        core.info(await submit(github, context.repo, approved, process.env, fetch, wait, review));
    } catch (error) {
        if (!(error instanceof DraftValidationError)) throw error;
        const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
        await core.summary.addHeading('Edge 商店需要补充资料 · ' + approved.tag)
            .addRaw('<pre>' + escape(error.message + '\n' + error.details) + '</pre>', true)
            .addRaw('ZIP 已上传。请核对 Partner Center 草稿版本，补齐必要字段并保存，不要更换包或手动送审。', true)
            .addRaw('在 Review deployments 的评论首行填写「确认 ' + attempt + '」，后续行可填写给审核员的完整说明。评论公开，请勿填写凭据。', true)
            .write();
        if (resume) throw Error('草稿仍未通过校验。补齐资料后手动运行 EdgeStore 并勾选 existing_draft。');
        core.setOutput('review', 'true');
    }
}

module.exports = { operation, submit, readReview, runStore, DraftValidationError };
