import { transferText as s } from '../shared/transfer-messages.js';
import { bookmarkHtml, parseBookmarks, bookmarkPlan, bookmarkStats, importBookmarks } from '../bookmarks/transfer.js';
import { historyArchive, historyPlan, importHistory } from '../history/transfer.js';

export function setupBrowserTransfer(get, tr, download) {
    for (const bookmarks of [true, false]) {
        const section = get(bookmarks ? 'bookmark-transfer' : 'history-transfer');
        const api = bookmarks ? chrome.bookmarks : chrome.history;
        const [pick, save, apply, cancel] = section.querySelectorAll('button');
        const input = section.querySelector('input[type=file]');
        const preview = section.querySelector('.browser-preview');
        const status = section.querySelector('[role=status]');
        const [locations, conflicts] = section.querySelectorAll('fieldset');
        let plan, stats, written;
        function reset() {
            preview.hidden = true;
            plan = stats = null;
            status.textContent = '';
        }
        function summary(total, skipped, removed = 0) {
            return tr(...s.summary(total, skipped, removed));
        }
        function refresh() {
            if (!plan) return;
            if (!bookmarks) {
                status.textContent = summary(plan.urls.length, plan.skipped);
                apply.disabled = !plan.urls.length;
                return;
            }
            const boxes = locations.querySelectorAll('input');
            const selected = plan.groups.filter((_, i) => boxes[i].checked);
            conflicts.hidden = !selected.some(group => group.dest.children.length);
            const mode = conflicts.querySelector(':checked')?.value;
            const replace = !conflicts.hidden && mode === 'replace';
            stats = bookmarkStats(selected, replace);
            conflicts.querySelector('[value=replace]').disabled = !!plan.skipped;
            conflicts.querySelector('p').textContent = plan.skipped
                ? tr(...s.blocked) : tr(...(replace ? s.overwrite : s.merge));
            status.textContent = summary(stats.added, stats.skipped + plan.skipped, stats.removed);
            apply.disabled = !stats.added || (!conflicts.hidden && !mode) || (replace && !!plan.skipped);
        }
        async function run(action, work) {
            const started = performance.now();
            written = 0;
            pick.disabled = save.disabled = apply.disabled = cancel.disabled = true;
            if (locations) locations.disabled = conflicts.disabled = true;
            status.textContent = tr(...s.working);
            let failed = false;
            try { await work(); }
            catch (error) {
                failed = true;
                written -= error.rolledBack ?? 0;
                reset();
                status.textContent = error.message === 'changed'
                    ? tr(...s.changed) : tr(...s.failed);
                if (written) status.textContent += tr(...s.saved) + written;
            } finally {
                pick.disabled = save.disabled = cancel.disabled = false;
                if (locations) locations.disabled = conflicts.disabled = false;
                if (plan) refresh();
                console.debug(section.id, action, { failed, written, ms: Math.round(performance.now() - started) });
            }
        }
        pick.onclick = () => input.click();
        cancel.onclick = reset;
        preview.onchange = event => {
            if (locations?.contains(event.target)) for (const radio of conflicts.querySelectorAll('input')) radio.checked = false;
            refresh();
        };
        save.onclick = () => run('export', async () => {
            reset();
            if (bookmarks) download(bookmarkHtml(await api.getTree()), 'FavoriteTab-bookmarks.html', 'text/html');
            else download(await historyArchive(api, n => {
                status.textContent = tr(...s.visits) + n;
            }), 'FavoriteTab-history.json', 'application/json');
            status.textContent = tr(...s.ready);
        });
        input.onchange = () => {
            const file = input.files[0];
            input.value = '';
            if (!file) return;
            return run('preview', async () => {
                reset();
                const text = await file.text();
                if (bookmarks) {
                    const archive = parseBookmarks(text);
                    const groups = bookmarkPlan(await api.getTree(), archive);
                    if (!groups.length) throw Error('empty');
                    plan = { groups, skipped: archive.skipped };
                    locations.querySelector('.actions').replaceChildren(...groups.map(({ dest }) => {
                        const label = document.createElement('label');
                        const box = document.createElement('input');
                        box.type = 'checkbox';
                        box.checked = true;
                        label.append(box, dest.title || dest.kind);
                        return label;
                    }));
                    for (const radio of conflicts.querySelectorAll('input')) radio.checked = false;
                } else plan = await historyPlan(api, text);
                preview.querySelector('strong').textContent = file.name;
                preview.hidden = false;
            });
        };
        apply.onclick = () => {
            if (stats?.removed && !confirm(tr(...s.confirm))) return;
            return run('import', async () => {
                const progress = () => {
                    written++;
                    if (!(written % 50)) status.textContent = tr(...s.added) + written;
                };
                if (bookmarks) await importBookmarks(api, stats, progress);
                else await importHistory(api, plan.urls, progress);
                const skipped = bookmarks ? stats.skipped + plan.skipped : plan.skipped + plan.urls.length - written;
                const removed = stats?.removed;
                reset();
                status.textContent = tr(...s.imported) + summary(written, skipped, removed);
            });
        };
    }
}
