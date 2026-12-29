import './scrollbars.js';
import { setupAbout } from './about.js';
import { setupBrowserTransfer } from './browser-transfer.js';
import { setupArchive } from './archive-page.js';
import { setupPersonalization } from '../personalization/editor.js';
import { bookmarkMessages, quoteMessages, sourceText } from '../shared/messages.js';
import { settingsText as s } from '../shared/transfer-messages.js';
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
        get('mode-note').textContent = tr(...s.overwrite);
    } else if (mode === 'merge') {
        get('mode-note').textContent = tr(...s.merge);
    }
    const { added, updated, removed, skipped, origins } = plan;
    const summary = tr(...s.summary(plan));
    const names = plan.changedPresets.map(id => zh ? presets[id].name : presets[id].en ?? presets[id].name);
    const details = names.length ? [tr(...s.presets) + ' · ' + names.join(tr(...s.separator))] : [];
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
        presets: tr(...s.presets),
        sources: tr(...s.sources),
        quotes: tr(...s.quotes),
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
            feedback.textContent = tr(...s.badPreset);
            return;
        }
        if (error.message === 'header') {
            feedback.textContent = tr(...s.header) + quoteHeader;
            return;
        }
        const entry = /^(sources|quotes)\[(\d+)\]$/.exec(error.message);
        const detail = error.mark ? tr(...s.line(error.mark.line + 1)) : entry ? tr(...s.entry(entry)) : '';
        feedback.textContent = tr(...(detail ? s.invalid(detail) : s.file));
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
        feedback.textContent = tr(...s.imported);
    } catch {
        feedback.textContent = tr(...sourceText.save);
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
        feedback.textContent = tr(...s.exportError);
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
        get('copy-status').textContent = tr(...s.copied);
    } catch {
        expandTemplate(true);
        const selection = window.getSelection();
        selection.selectAllChildren(sample);
        get('copy-status').textContent = tr(...s.selected);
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
    document.querySelector('header a').setAttribute('aria-label', tr(...s.back));
    renderPage();
    if (archive && changed) {
        cancelImport();
        feedback.textContent = tr(...s.changed);
    }
    const quotes = items.filter(item => item.type === 'custom').length;
    const sources = items.filter(item => item.type === 'api').length;
    const builtins = items.filter(item => item.type === 'builtin');
    get('count').textContent = tr(...s.counts(builtins.length, quotes, sources));
    const hint = tr(...s.hint);
    sample.textContent = exportQuotes([
        ...builtins,
        { type: 'api', url: 'https://example.com/quote', title: tr(...s.example), home: 'https://example.com/', enabled: false },
        { type: 'custom', text: tr(...s.quote), author: tr(...s.author), enabled: true },
        { type: 'custom', text: tr(...s.second), enabled: true },
    ], hint);
    get('importQuotes').disabled = get('exportQuotes').disabled = false;
}).catch(error => {
    console.error(error);
    get('status').textContent = s.readError.join(' / ');
});

setupBookmarkTools(() => currentSettings);
const backupStatus = get('backup-status');
setupBrowserTransfer(get, tr, download);
setupArchive(get, tr, download, () => currentSettings);
get('backup').onclick = () => {
    try {
        download(backupSettings(currentSettings), 'FavoriteTab-settings.yaml');
        backupStatus.textContent = tr(...s.private);
    } catch { backupStatus.textContent = tr(...s.failed); }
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
        if (!confirm([file.name, tr(...s.confirm), tr(...s.entries) + plan.local.quoteItems.length, ...plan.origins].join('\n'))) return;
        await restoreSettings(plan, revision);
        backupStatus.textContent = tr(...s.restored);
    } catch { backupStatus.textContent = tr(...s.restoreError); }
};
