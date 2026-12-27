import './scrollbars.js';
import { setupAbout } from './about.js';
import { setupBrowserTransfer } from './browser-transfer.js';
import { setupArchive } from './archive-page.js';
import { setupPersonalization } from '../personalization/editor.js';
import { bookmarkMessages, quoteMessages } from '../shared/messages.js';
import { setupBookmarkTools } from '../bookmarks/bookmark-tools.js';
import { backupSettings, readBackup, restoreSettings } from './settings-backup.js';
import { renderPreferences } from './options.js';
import { showDiagnostics } from '../developer/diagnostics.js';
import { presets } from '../quotes/hitokoto.js';
import { renderQuoteSettings } from '../quotes/quote-settings.js';
import { applyColorMode } from '../personalization/color-mode.js';
import { observeSettings, saveSetting } from '../shared/settings.js';
import { report } from '../shared/actions.js';
import { exportQuotes, prepareImport, quoteHeader } from '../quotes/quote-yaml.js';

const get = id => document.getElementById(id);
const feedback = get('quote-feedback');
const fileInput = get('quote-file');
let items, zh, pending, archive, currentSettings;
const sections = get('sections');
const conflicts = get('conflicts');
const confirmImport = get('confirmImport');

function updatePreview(resetMode) {
    pending = null;
    confirmImport.disabled = true;
    feedback.textContent = get('quote-summary').textContent = get('mode-note').textContent = '';
    if (resetMode) for (const radio of conflicts.querySelectorAll('input')) radio.checked = false;
    const selected = [...sections.querySelectorAll(':checked')].map(input => input.value);
    conflicts.hidden = true;
    if (!archive || !selected.length) return;
    const mode = conflicts.querySelector(':checked')?.value;
    const plan = archive.preview(selected, mode);
    conflicts.hidden = !plan.conflicts;
    if (plan.conflicts && !mode) return;
    if (mode === 'replace') {
        get('mode-note').textContent = tr('按文件更新列出的预置源。所选自定义列表将被替换，文件中没有的项目会被删除。',
            'Update listed presets and replace selected custom lists. Entries missing from the file will be removed.');
    } else if (mode === 'merge') {
        get('mode-note').textContent = tr('保留本地开关和筛选条件，补齐缺失设置，跳过重复项目。',
            'Keep local switches and filters, fill missing settings and skip duplicates.');
    }
    const { added, updated, removed, skipped, origins } = plan;
    const summary = tr(
        '新增 ' + added + ' 项，更新 ' + updated + ' 项，删除 ' + removed + ' 项，跳过 ' + skipped + ' 项。',
        'Add ' + added + ', update ' + updated + ', remove ' + removed + ', skip ' + skipped + '.'
    );
    const names = plan.changedPresets.map(id => zh ? presets[id].name : presets[id].en ?? presets[id].name);
    const details = names.length ? [tr('预置源 · ', 'Presets · ') + names.join(tr('、', ', '))] : [];
    get('quote-summary').textContent = [summary, ...details, ...origins.map(origin => new URL(origin).hostname)].join('\n');
    if (!added && !updated && !removed) return;
    pending = plan;
    confirmImport.disabled = false;
}

sections.onchange = () => updatePreview(true);
conflicts.onchange = () => updatePreview(false);

function showImport(file, yaml) {
    archive = prepareImport(yaml, items);
    get('import-name').textContent = file.name;
    const labels = {
        presets: tr('预置源', 'Presets'),
        sources: tr('自定义源', 'Custom sources'),
        quotes: tr('自定义一言', 'Custom quotes'),
    };
    const choices = sections.querySelector('.actions');
    choices.replaceChildren();
    for (const [key, count] of Object.entries(archive.counts)) {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.checked = count > 0;
        input.value = key;
        label.append(input, labels[key] + ' (' + count + ')');
        choices.append(label);
    }
    get('quote-preview').hidden = false;
    updatePreview(true);
    choices.querySelector('input').focus();
}
const tr = (cn, en) => zh ? cn : en;

function cancelImport() {
    archive = null;
    pending = null;
    get('quote-preview').hidden = true;
}

get('importQuotes').onclick = () => {
    fileInput.click();
};
get('cancelImport').onclick = cancelImport;
fileInput.onchange = async () => {
    const file = fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    feedback.textContent = '';
    try {
        cancelImport();
        const yaml = await file.text();

        showImport(file, yaml);
    } catch (error) {
        if (error.message === 'presets') {
            feedback.textContent = tr('请检查预置源名称、开关和筛选条件。', 'Check preset names, switches and filters.');
            return;
        }
        if (error.message === 'header') {
            feedback.textContent = tr('无法导入，文件首行必须为 ', 'The first line must be ') + quoteHeader;
            return;
        }
        const entry = /^(sources|quotes)\[(\d+)\]$/.exec(error.message);
        const detail = error.mark ? tr('第 ' + (error.mark.line + 1) + ' 行', 'Line ' + (error.mark.line + 1)) :
            entry ? tr('第 ' + entry[2] + (entry[1] === 'sources' ? ' 个自定义源' : ' 条自定义一言'),
                (entry[1] === 'sources' ? 'Source ' : 'Quote ') + entry[2]) : '';
        feedback.textContent = detail ? tr('无法导入，请检查', 'Import failed. Check ') + detail + tr('。', '.') :
            tr('无法导入，请选择有效的一言文件。', 'Choose a valid quote file.');
    }
};

get('confirmImport').onclick = async event => {
    const plan = pending;
    const submit = event.currentTarget;
    if (!plan || submit.disabled) return;
    const controls = [submit, sections, conflicts, get('cancelImport'), get('importQuotes'), get('exportQuotes')];
    for (const control of controls) control.disabled = true;
    try {
        if (pending !== plan) return;
        await saveSetting('quoteItems', plan.next, currentSettings.quoteRevision);
        cancelImport();
        feedback.textContent = tr('导入完成。', 'Import complete.');
    } catch {
        feedback.textContent = tr('保存失败，请重试。', 'Could not save. Try again.');
    } finally {
        for (const control of controls) control.disabled = false;
    }
};


function download(content, name, mime = 'application/yaml') {
    const file = new Blob([content], { type: mime + ';charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

get('exportQuotes').onclick = () => {
    cancelImport();
    try {
        download(exportQuotes(items), 'FavoriteTab-quotes.yaml');
    } catch {
        feedback.textContent = tr('导出失败，请重试。', 'Export failed. Try again.');
    }
};

const sample = get('sample');
function expandTemplate(open) {
    sample.hidden = !open;
    get('template-toggle').setAttribute('aria-expanded', String(open));
}
get('template-title').onclick = get('template-toggle').onclick = () => expandTemplate(sample.hidden);
get('download').onclick = () => download(sample.textContent, 'FavoriteTab-template.yaml');
get('copy').onclick = async () => {
    try {
        await navigator.clipboard.writeText(sample.textContent);
        get('copy-status').textContent = tr('模板已复制。', 'Template copied.');
    } catch {
        expandTemplate(true);
        const selection = window.getSelection();
        selection.selectAllChildren(sample);
        get('copy-status').textContent = tr('已选中模板，请按 Ctrl+C 复制。', 'Press Ctrl+C to copy the selected template.');
    }
};

const links = [...document.querySelectorAll('nav a')];
const compact = matchMedia('(max-width: 700px)');
const toggle = get('nav-toggle');
const dismiss = get('nav-dismiss');
const main = document.querySelector('main');
function setDrawer(open) {
    toggle.setAttribute('aria-expanded', String(open));
    dismiss.hidden = !open;
    main.inert = open;
    if (open) document.querySelector('nav [aria-current]')?.focus();
    else if (compact.matches) toggle.focus();
}
toggle.onclick = () => setDrawer(dismiss.hidden);
dismiss.onclick = () => setDrawer(false);
compact.addEventListener('change', () => setDrawer(false));
document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !dismiss.hidden) setDrawer(false);
});
for (const link of links) link.addEventListener('click', () => {
    if (!dismiss.hidden) setDrawer(false);
});
const version = chrome.runtime.getManifest().version;
get('version').textContent = version;
get('about-version').textContent = 'v' + version;
const renderAbout = setupAbout(get, version, tr);
const showPersonalization = setupPersonalization();

function renderPage() {
    const active = links.find(link => link.hash === location.hash) ?? links[0];
    document.querySelector('h1').textContent = active.textContent;
    for (const link of links) {
        get('page-' + link.hash.slice(1)).hidden = link !== active;
        if (link === active) link.setAttribute('aria-current', 'page');
        else link.removeAttribute('aria-current');
    }
    if (active.hash !== '#transfer') {
        expandTemplate(false);
        get('copy-status').textContent = '';
    }
    if (active.hash === '#sources' && currentSettings) renderQuoteSettings(currentSettings);
    showDiagnostics(active.hash === '#developer');
    if (active.hash === '#personalization' && currentSettings) showPersonalization(currentSettings);
}
window.addEventListener('hashchange', () => {
    renderPage();
    document.querySelector('main').scrollTop = 0;
});

const labels = [...document.querySelectorAll('[data-en]')].map(node => [node, node.textContent]);
observeSettings(settings => {
    currentSettings = settings;
    applyColorMode(settings.colorMode);
    const changed = items !== settings.quoteItems;
    items = settings.quoteItems;
    zh = settings.userLang === 'zh';
    document.documentElement.lang = settings.userLang;
    for (const [node, cn] of labels) node.textContent = tr(cn, node.dataset.en);
    for (const [id, label] of Object.entries(quoteMessages[settings.userLang])) get(id).textContent = label;
    for (const id of ['copy', 'download']) get(id).title = get(id).textContent.trim();
    renderAbout();
    for (const link of document.querySelectorAll('#page-about a')) link.target = settings.openInNewTab ? '_blank' : '_self';
    renderPreferences(settings);
    get('duplicate-description').textContent = bookmarkMessages[settings.userLang].compare;
    document.title = get('settings-caption').textContent;
    document.querySelector('header a').setAttribute('aria-label', tr('返回新标签页', 'Back to new tab'));
    renderPage();
    if (archive && changed) {
        cancelImport();
        feedback.textContent = tr('一言已更改，请重新选择文件。', 'Quotes changed. Select the file again.');
    }
    const quotes = items.filter(item => item.type === 'custom').length;
    const sources = items.filter(item => item.type === 'api').length;
    const builtins = items.filter(item => item.type === 'builtin');
    get('count').textContent = tr(builtins.length + ' 个预置源 · ' + quotes + ' 条一言 · ' + sources + ' 个自定义源',
        'Presets · ' + builtins.length + ' / Quotes · ' + quotes + '    /    Custom sources · ' + sources);
    const hint = tr('请保留首行标记，否则无法导入。\n# presets:（预置源）、sources:（自定义源）、quotes:（自定义一言）至少保留一项。\n# 预置源沿用当前配置。省略 filters 保留原筛选，filters: {} 恢复默认。\n# 不需要的部分，请删除标题行及其下方所有缩进内容。\n# author（出处）可留空。源的 title（标题）和 home（主页）可留空。示例源默认关闭，请替换网址后再启用。',
        'Keep the first line unchanged or the import will fail.\n# Keep at least one section: presets, sources or quotes.\n# Presets reflect current settings. Omit filters to keep them or use filters: {} to reset.\n# To omit a section, delete its heading and all indented lines below it.\n# The author is optional. Source title and home are optional. Replace the sample URL before enabling the source.');
    sample.textContent = exportQuotes([
        ...builtins,
        { type: 'api', url: 'https://example.com/quote', title: tr('示例源', 'Example'), home: 'https://example.com/', enabled: false },
        { type: 'custom', text: tr('行到水穷处，坐看云起时。', 'Every path begins with a step.'),
            author: tr('王维', 'Example'), enabled: true },
        { type: 'custom', text: tr('今天也留一点时间给自己。', 'Make time for yourself today.'), enabled: true },
    ], hint);
    get('importQuotes').disabled = get('exportQuotes').disabled = false;
}).catch(error => {
    console.error(error);
    get('status').textContent = '无法读取设置 / Could not read settings';
});

setupBookmarkTools(() => currentSettings);
const backupStatus = get('backup-status');
setupBrowserTransfer(get, tr, download);
setupArchive(get, tr, download, () => currentSettings);
get('backup').onclick = () => {
    try {
        download(backupSettings(currentSettings), 'FavoriteTab-settings.yaml');
        backupStatus.textContent = tr('请妥善保管备份，文件包含完整接口地址。', 'Keep this backup private. It contains full API URLs.');
    } catch { backupStatus.textContent = tr('备份失败', 'Backup failed'); }
};
get('restore').onclick = () => get('backup-file').click();
get('backup-file').onchange = async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    backupStatus.textContent = '';
    try {
        const plan = readBackup(await file.text());
        const revision = currentSettings.quoteRevision;
        if (!confirm([file.name, tr('替换常规设置和全部一言配置？这会清空待显示队列。', 'Replace general settings and all quotes? The pending queue will be cleared.'),
            tr('一言项目数 ', 'Entries ') + plan.local.quoteItems.length, ...plan.origins].join('\n'))) return;
        await restoreSettings(plan, revision);
        backupStatus.textContent = tr('已恢复扩展配置', 'Extension settings restored');
    } catch { backupStatus.textContent = tr('恢复失败，请检查备份文件或重新选择。', 'Restore failed. Check the backup or select it again.'); }
};
