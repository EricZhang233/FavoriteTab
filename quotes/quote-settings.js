import { loadIcon } from '../shared/icons.js';
import { openFilters } from './quote-filters.js';
import { customEndpoint, presets, sourceHome, requestQuote } from './hitokoto.js';
import { saveSetting } from '../shared/settings.js';

const get = id => document.getElementById(id);
const form = get('quote-details');
const editor = get('quote-editor');
const feedback = get('editor-feedback');
const sourceTitle = get('source-title');
const homepage = get('source-home');
const address = get('quote-url');
const text = get('quote-text');
const author = get('quote-author');
let items, zh, draft, newTab, revision;
const tr = (cn, en) => zh ? cn : en;

function edit(item) {
    draft = item;
    get('api-preview').textContent = '';
    const api = item?.type === 'api';
    editor.disabled = editor.hidden = !item;
    get('quote-actions').hidden = Boolean(item);
    get('api-fields').hidden = address.disabled = sourceTitle.disabled = homepage.disabled = !api;
    get('custom-fields').hidden = text.disabled = author.disabled = api;
    sourceTitle.value = item?.title ?? '';
    homepage.value = item?.home ?? '';
    address.value = item?.url ?? '';
    text.value = item?.text ?? '';
    author.value = item?.author ?? '';
    feedback.textContent = '';
    if (item) (api ? sourceTitle : text).focus();
}

async function save(next) {
    try {
        await saveSetting('quoteItems', next, revision);
        return true;
    } catch {
        feedback.textContent = tr('保存失败，请重试。', 'Could not save. Try again.');
        return false;
    }
}

const icons = {
    api: 'M10 14l4-4M8 10l-3 3a4.24 4.24 0 0 0 6 6l3-3m-4-8 3-3a4.24 4.24 0 0 1 6 6l-3 3',
    custom: 'M4 7V4h16v3M12 4v16m-4 0h8',
    settings: 'M3 7h3m6 0h9M3 17h9m6 0h3M12 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0M18 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
    edit: 'M15 5l4 4M3 21l5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L4 16Z',
    remove: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
};

function icon(symbol) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const path = document.createElementNS(svg.namespaceURI, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', icons[symbol]);
    svg.append(path);
    return svg;
}

function action(symbol, label, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.title = label;
    button.setAttribute('aria-label', label);
    button.append(icon(symbol));
    button.onclick = onClick;
    return button;
}

function entry(item) {
    const row = document.createElement('div');
    const builtin = item.type === 'builtin';
    const preset = builtin ? presets[item.id] : null;
    const homeUrl = preset?.home ?? (item.type === 'api' ? sourceHome(item.home)?.href : null);
    const label = document.createElement(homeUrl ? 'div' : 'label');
    label.className = 'entry-name';
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.checked = item.enabled;
    toggle.onchange = async () => {
        toggle.disabled = true;
        const next = items.map(other => other.id === item.id ? { ...item, enabled: toggle.checked } : other);
        if (!await save(next)) toggle.checked = item.enabled;
        toggle.disabled = false;
    };
    const caption = document.createElement('span');
    caption.textContent = item.type === 'builtin' ? (zh ? preset.name : preset.en ?? preset.name) :
        item.type === 'api' ? (item.title || item.url) : item.text;
    caption.title = item.type === 'api' ? item.url : caption.textContent;
    toggle.id = 'enabled-' + item.id;
    toggle.setAttribute('role', 'switch');
    label.append(caption);
    if (homeUrl) {
        const logo = document.createElement('img');
        logo.alt = '';
        row.append(logo);
        const fallback = () => loadIcon(logo, new URL(homeUrl));
        if (preset?.logo) {
            logo.referrerPolicy = 'no-referrer';
            logo.addEventListener('error', fallback, { once: true });
            logo.src = preset.logo;
        } else {
            fallback();
        }
        const home = document.createElement('a');
        home.href = homeUrl;
        home.textContent = homeUrl;
        home.target = newTab ? '_blank' : '_self';
        home.rel = 'noopener noreferrer';
        home.title = homeUrl;
        label.append(home);
        toggle.setAttribute('aria-label', caption.textContent);
    } else {
        row.append(icon(item.type));
        label.htmlFor = toggle.id;
    }
    row.append(label);
    if (item.type === 'builtin' && ['hitokoto', 'jinrishici', 'quotable'].includes(item.id)) {
        const title = caption.textContent;
        row.append(action('settings', title + tr(' 设置', ' settings'), () => {
            openFilters(item, title, zh, filters => save(items.map(other =>
                other.id === item.id ? { ...other, filters } : other)));
        }));
    }
    if (item.type !== 'builtin') {
        row.append(action('edit', tr('编辑', 'Edit'), () => edit(item)));
        row.append(action('remove', tr('删除', 'Remove'), async () => {
            if (!confirm(tr('删除这条一言或接口？', 'Remove this quote or API?'))) return;
            if (await save(items.filter(other => other.id !== item.id)) && draft?.id === item.id) edit(null);
        }));
    }
    row.append(toggle);
    return row;
}

export function renderQuoteSettings(settings) {
    if (items === settings.quoteItems && newTab === settings.openInNewTab && zh === (settings.userLang === 'zh')) return;
    revision = settings.quoteRevision;
    newTab = settings.openInNewTab;
    items = settings.quoteItems;
    zh = settings.userLang === 'zh';
    get('quote-list').replaceChildren(...items.map(entry));
    feedback.textContent = items.some(item => item.enabled) ? '' :
        tr('请至少启用一项。', 'Enable at least one entry.');
}

get('apiOption').onclick = () => edit({ type: 'api' });
get('customOption').onclick = () => edit({ type: 'custom' });
get('cancelQuote').onclick = () => edit(null);

form.onsubmit = async event => {
    event.preventDefault();
    if (!draft) return;
    const item = draft;
    const submit = get('applyQuote');
    submit.disabled = true;
    try {
        let details;
        if (item.type === 'api') {
            const url = customEndpoint(address.value.trim());
            if (!url) {
                feedback.textContent = tr('请填写不含账号密码的 HTTPS 地址。', 'Enter an HTTPS URL without credentials.');
                return;
            }
            const home = homepage.value.trim();
            if (home && !sourceHome(home)) {
                feedback.textContent = tr('请填写不含账号密码的 HTTP 或 HTTPS 主页地址。', 'Enter an HTTP or HTTPS homepage without credentials.');
                return;
            }
            if (items.some(other => other.id !== item.id && other.url === url.href)) {
                feedback.textContent = tr('此接口已添加。', 'This API is already listed.');
                return;
            }
            details = { url: url.href, title: sourceTitle.value.trim(), home: sourceHome(home)?.href ?? '' };
        } else {
            if (!text.value.trim()) {
                feedback.textContent = tr('请输入正文。', 'Enter a quote.');
                return;
            }
            details = { text: text.value.trim(), author: author.value.trim() };
        }
        if (draft !== item) return;
        const next = item.id ? items.map(other => other.id === item.id ? { ...other, ...details } : other)
            : [...items, { ...details, type: item.type, id: crypto.randomUUID(), enabled: true }];
        if (await save(next)) edit(null);
    } catch {
        feedback.textContent = tr('保存失败，请重试。', 'Failed to save. Please try again.');
    } finally {
        submit.disabled = false;
    }
};

get('test-api').onclick = async event => {
    const output = get('api-preview');
    const button = event.currentTarget;
    const endpoint = customEndpoint(address.value.trim());
    if (!endpoint) {
        output.textContent = tr('请输入有效的 HTTPS 地址。', 'Enter a valid HTTPS address.');
        return;
    }
    const item = draft;
    button.disabled = true;
    output.textContent = tr('正在测试…', 'Testing…');
    try {
        const start = performance.now();
        const result = await requestQuote(new AbortController().signal, { type: 'api', url: endpoint.href });
        if (item !== draft || endpoint.href !== customEndpoint(address.value.trim())?.href) return;
        output.textContent = result ? [result.text, result.source, Math.round(performance.now() - start) + ' ms'].filter(Boolean).join('\n') :
            tr('请求失败或未识别到句子。', 'Request failed or no quote found.');
    } finally { button.disabled = false; }
};
address.oninput = () => { get('api-preview').textContent = ''; };
