import { transferText as s } from '../shared/transfer-messages.js';
import { exportConfiguration, readConfiguration, restorePreferences, restoreImages } from './archive.js';
import { parseBookmarks, bookmarkPlan, bookmarkStats, importBookmarks } from '../bookmarks/transfer.js';
import { historyPlan, importHistory } from '../history/transfer.js';
import { wallpaperApis } from '../personalization/wallpapers.js';

export function setupArchive(get, tr, download, settings) {
    const host = get('archive-transfer');
    const [pick, save, apply, cancel] = host.querySelectorAll('button');
    const input = host.querySelector('input[type=file]');
    const preview = host.querySelector('.browser-preview');
    const status = host.querySelector('[role=status]');
    const [choices, conflicts] = preview.querySelectorAll('fieldset');
    const roots = choices.querySelector('.archive-roots');
    const details = preview.querySelector('.archive-details');
    let plan, selection;
    function clear() {
        plan = selection = null;
        preview.hidden = true;
        roots.replaceChildren();
        status.textContent = details.textContent = '';
    }
    function refresh() {
        const selected = new Set([...choices.querySelectorAll(':checked')].map(box => box.value));
        const groups = plan.groups.filter(group => selected.has('root-' + group.dest.id));
        const mode = conflicts.querySelector(':checked')?.value;
        conflicts.hidden = ![...selected].some(key => key !== 'history');
        const replace = !conflicts.hidden && mode === 'replace';
        const blocked = !!(groups.length && plan.skipped);
        conflicts.querySelector('[value=replace]').disabled = blocked;
        conflicts.querySelector('p').textContent = blocked
            ? tr(...s.unsupported) : tr(...(replace ? s.replaceAll : s.mergeAll));
        const stats = bookmarkStats(groups, replace);
        const lines = [];
        if (groups.length) lines.push(tr(...s.folders) + ' · ' + tr(...s.summary(stats.added, stats.skipped + plan.skipped, stats.removed)));
        if (selected.has('history')) lines.push(tr(...s.history) + plan.history.urls.length + tr(...s.skip) + plan.history.skipped);
        const origins = new Set(selected.has('quotes') ? plan.data.settings.origins : []);
        if (selected.has('images')) {
            for (const slot of Object.values(plan.data.images)) {
                for (const source of [slot.image, slot.pending]) {
                    if (source?.api) for (const url of wallpaperApis(source.api)) origins.add(new URL(url).origin);
                }
            }
        }
        if (origins.size) lines.push(tr(...s.origins) + [...origins].join(', '));
        details.textContent = lines.join('\n');
        selection = { selected, stats, replace };
        apply.disabled = !selected.size || (!conflicts.hidden && !mode) || (blocked && replace);
    }
    async function run(action, work) {
        const start = performance.now();
        let failed = false;
        pick.disabled = save.disabled = apply.disabled = cancel.disabled = choices.disabled = conflicts.disabled = true;
        status.textContent = tr(...s.working);
        try { await work(); }
        catch (error) {
            failed = true;
            clear();
            status.textContent = action === 'import'
                ? tr(...s.interrupted) : tr(...(error.message === 'size' ? s.large : s.invalid));
        } finally {
            pick.disabled = save.disabled = cancel.disabled = choices.disabled = conflicts.disabled = false;
            if (plan) refresh();
            console.debug('archive', action, { failed, ms: Math.round(performance.now() - start) });
        }
    }
    pick.onclick = () => input.click();
    cancel.onclick = clear;
    choices.onchange = () => {
        for (const radio of conflicts.querySelectorAll('input')) radio.checked = false;
        refresh();
    };
    conflicts.onchange = refresh;
    save.onclick = () => {
        clear();
        return run('export', async () => {
            const zip = await exportConfiguration(settings(), n => {
                status.textContent = tr(...s.visits) + n;
            });
            download(zip, 'FavoriteTab-' + new Date().toISOString().slice(0, 10) + '.zip', 'application/zip');
            status.textContent = tr(...s.zip);
        });
    };
    input.onchange = () => {
        const file = input.files[0];
        input.value = '';
        if (!file) return;
        clear();
        return run('preview', async () => {
            const data = await readConfiguration(file);
            const archive = parseBookmarks(data.bookmarks);
            const groups = bookmarkPlan(await chrome.bookmarks.getTree(), archive);
            const history = await historyPlan(chrome.history, data.history);
            plan = { data, groups, history, skipped: archive.skipped, before: JSON.stringify(settings()) };
            preview.querySelector('strong').textContent = [file.name, 'v' + data.meta.appVersion,
                new Date(data.meta.exportedAt).toLocaleString()].join(' · ');
            for (const { dest } of groups) {
                const label = document.createElement('label');
                const box = document.createElement('input');
                box.type = 'checkbox';
                box.value = 'root-' + dest.id;
                label.append(box, tr(...s.bookmarks) + (dest.title || dest.kind));
                roots.append(label);
            }
            for (const box of choices.querySelectorAll('input')) box.checked = true;
            for (const radio of conflicts.querySelectorAll('input')) radio.checked = false;
            preview.hidden = false;
        });
    };
    apply.onclick = () => {
        const { selected, stats, replace } = selection;
        if (replace && !confirm(tr(...s.confirmAll))) return;
        if (plan.before !== JSON.stringify(settings())) {
            clear();
            status.textContent = tr(...s.stale);
            return;
        }
        return run('import', async () => {
            let count = 0;
            const progress = () => {
                if (++count % 50 === 0) status.textContent = tr(...s.added) + count;
            };
            if (stats.tasks.length) await importBookmarks(chrome.bookmarks, stats, progress);
            if (selected.has('images')) await restoreImages(plan.data.images, !replace);
            if (selected.has('settings') || selected.has('quotes')) {
                await restorePreferences(plan.data.settings, selected, !replace, JSON.parse(plan.before));
            }
            const bookmarks = count;
            if (selected.has('history')) await importHistory(chrome.history, plan.history.urls, progress);
            const skipped = stats.skipped + (stats.tasks.length ? plan.skipped : 0) +
                (selected.has('history') ? plan.history.skipped + plan.history.urls.length - (count - bookmarks) : 0);
            clear();
            status.textContent = tr(...s.complete) + count + tr(...s.skipped) + skipped;
        });
    };
}
