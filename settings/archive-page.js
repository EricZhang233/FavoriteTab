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
            ? tr('书签含不支持的网址，已禁用覆盖。', 'Unsupported bookmark URLs prevent replacement.')
            : replace ? tr('替换所选配置和壁纸，移除所选收藏位置的原有内容。', 'Replace selected settings and wallpapers and remove previous contents of selected bookmark locations.')
            : tr('保留已有配置和壁纸，补齐缺少的项目。按文件夹和网址去重。', 'Keep existing settings and wallpapers. Add missing items and skip matching URLs in each folder.');
        const stats = bookmarkStats(groups, replace);
        const lines = [];
        if (groups.length) lines.push(tr('收藏夹与书签', 'Folders and bookmarks') + ' · ' +
            tr('新增 ', 'Add ') + stats.added + tr(' · 跳过 ', ' · Skip ') + (stats.skipped + plan.skipped) + tr(' · 移除 ', ' · Remove ') + stats.removed);
        if (selected.has('history')) lines.push(tr('历史记录 · 新增 ', 'History · Add ') + plan.history.urls.length +
            tr(' · 跳过 ', ' · Skip ') + plan.history.skipped);
        const origins = new Set(selected.has('quotes') ? plan.data.settings.origins : []);
        if (selected.has('images')) {
            for (const slot of Object.values(plan.data.images)) {
                for (const source of [slot.image, slot.pending]) {
                    if (source?.api) for (const url of wallpaperApis(source.api)) origins.add(new URL(url).origin);
                }
            }
        }
        if (origins.size) lines.push(tr('接口来源 · ', 'API origins · ') + [...origins].join(', '));
        details.textContent = lines.join('\n');
        selection = { selected, stats, replace };
        apply.disabled = !selected.size || (!conflicts.hidden && !mode) || (blocked && replace);
    }
    async function run(action, work) {
        const start = performance.now();
        let failed = false;
        pick.disabled = save.disabled = apply.disabled = cancel.disabled = choices.disabled = conflicts.disabled = true;
        status.textContent = tr('处理中…', 'Working…');
        try { await work(); }
        catch (error) {
            failed = true;
            clear();
            status.textContent = action === 'import'
                ? tr('导入中断，部分内容可能已写入。请检查现有数据并重新选择文件。', 'Import stopped. Some changes may have been saved. Check current data and select the file again.')
                : error.message === 'size' ? tr('数据过大，请分别导出。', 'Data too large. Export each section separately.')
                : tr('无法处理压缩包，请检查文件格式、完整性和浏览器权限。', 'Check the archive format, integrity and browser permissions.');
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
                status.textContent = tr('已读取历史记录 ', 'Visits read: ') + n;
            });
            download(zip, 'FavoriteTab-' + new Date().toISOString().slice(0, 10) + '.zip', 'application/zip');
            status.textContent = tr('已生成配置压缩包，请妥善保管。', 'Archive ready. Keep it private.');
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
                label.append(box, tr('收藏夹 · ', 'Bookmarks · ') + (dest.title || dest.kind));
                roots.append(label);
            }
            for (const box of choices.querySelectorAll('input')) box.checked = true;
            for (const radio of conflicts.querySelectorAll('input')) radio.checked = false;
            preview.hidden = false;
        });
    };
    apply.onclick = () => {
        const { selected, stats, replace } = selection;
        if (replace && !confirm(tr('覆盖所选内容，原有数据无法撤销。历史记录只会新增。继续吗？',
            'Replace selected data? This cannot be undone. History is only added.'))) return;
        if (plan.before !== JSON.stringify(settings())) {
            clear();
            status.textContent = tr('配置已更改，请重新选择文件。', 'Settings changed. Select the file again.');
            return;
        }
        return run('import', async () => {
            let count = 0;
            const progress = () => {
                if (++count % 50 === 0) status.textContent = tr('已写入 ', 'Added: ') + count;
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
            status.textContent = tr('所选内容已导入。收藏及历史新增 ', 'Selection imported. Bookmark and history additions: ') +
                count + tr(' · 跳过 ', ' · Skipped ') + skipped;
        });
    };
}
