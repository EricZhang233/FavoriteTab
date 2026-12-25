const versionTag = /^v\d+(?:\.\d+){2,3}$/;
const age = 48 * 3600000;

function latestVersion(releases) {
    return releases.filter(r => !r.draft && r.published_at && versionTag.test(r.tag_name))
        .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at) || b.id - a.id)[0];
}

function candidate(release, promote, now = Date.now()) {
    if (!release || release.draft || release.prerelease !== promote || !versionTag.test(release.tag_name)) return false;
    const elapsed = now - Date.parse(release.published_at);
    if (!Number.isFinite(elapsed) || elapsed < (promote ? age : 0)) return false;
    if (/\[(no-release|build-in-progress)\]/i.test([release.name, release.body].join('\n'))) return false;
    const name = 'FavoriteTab_' + release.tag_name.slice(1) + '.zip';
    return release.assets.find(a => a.name === name && a.state === 'uploaded' && a.size > 0);
}

function latestRun(runs, release, sha) {
    const title = 'Package release ' + release.tag_name;
    return runs.filter(r => r.event === 'release' && r.head_sha === sha && r.display_title === title &&
        Date.parse(r.created_at) >= Date.parse(release.published_at))
        .sort((a, b) => b.run_number - a.run_number || b.run_attempt - a.run_attempt || b.id - a.id)[0];
}

function same(a, b) {
    return !!a && !!b && ['id', 'published', 'tag', 'sha', 'asset', 'digest', 'run', 'attempt'].every(k => a[k] === b[k]);
}

async function check(github, repo, promote, expectedTag, expectedRun) {
    const { repos, actions, issues } = github.rest;
    const list = (fn, more = {}) => github.paginate(fn, { ...repo, per_page: 100, ...more });
    const latest = latestVersion(await list(repos.listReleases));
    const asset = candidate(latest, promote);
    if (!asset || (expectedTag && latest.tag_name !== expectedTag)) return;
    const tag = latest.tag_name;
    const { data: { sha } } = await repos.getCommit({ ...repo, ref: 'refs/tags/' + tag });
    const runs = await list(actions.listWorkflowRuns, { workflow_id: 'post_release.yml', head_sha: sha, event: 'release' });
    const run = latestRun(runs, latest, sha);
    if (!run || run.status !== 'completed' || run.conclusion !== 'success' || (expectedRun && run.id !== expectedRun)) return;
    const jobs = await list(actions.listJobsForWorkflowRun, { run_id: run.id, filter: 'latest' });
    const verified = jobs.find(j => j.conclusion === 'success' && /^Verified ZIP [a-f0-9]{64}$/.test(j.name));
    if (!verified) return;
    const digest = verified.name.slice(-64);
    if (asset.digest && asset.digest !== 'sha256:' + digest) return;
    if ((await list(issues.listForRepo, { state: 'open', labels: 'block-release' })).some(i => !i.pull_request)) return;
    const { data: current } = await repos.getRelease({ ...repo, release_id: latest.id });
    const fresh = candidate(current, promote);
    if (!fresh || current.id !== latest.id || current.tag_name !== tag || current.published_at !== latest.published_at ||
        asset.id !== fresh.id || asset.size !== fresh.size || asset.digest !== fresh.digest) return;
    return { id: latest.id, published: latest.published_at, tag, sha, asset: asset.id, digest, run: run.id, attempt: run.run_attempt };
}

async function promote(github, repo) {
    const first = await check(github, repo, true);
    if (!first || !same(first, await check(github, repo, true))) return;
    const { data } = await github.rest.repos.updateRelease({ ...repo, release_id: first.id, prerelease: false, make_latest: 'true' });
    if (data.prerelease || data.draft || data.tag_name !== first.tag) throw Error('Promotion failed');
    return first.tag;
}

module.exports = { latestVersion, latestRun, candidate, check, same, promote };
