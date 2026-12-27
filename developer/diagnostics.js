import { setupInspector } from './inspector.js';
import { storageUsage, formatUsage } from './storage-usage.js';
import { snapshot, databaseName, schema } from '../shared/database.js';
import { iconStats } from '../icons/icon-cache.js';
import { slots, framingVersion } from '../personalization/wallpapers.js';
import { wallpaperSnapshot, wallpaperPreview, wallpaperLimit } from '../personalization/wallpaper-queue.js';
import { cacheMessages } from '../shared/messages.js';
import { recentLimit } from '../quotes/quote-recent.js';
import { quoteLineLimit } from '../quotes/quote-layout.js';
import { presets } from '../quotes/hitokoto.js';
import { limit, signature } from '../quotes/quote-queue.js';
import { localDefaults, normalize, withPresets } from '../shared/settings.js';

const get = name => document.getElementById('dev-' + name);
let visible = false, revision = 0, timer;
let iconSnapshot, iconEntries;
const cacheCopy = () => cacheMessages[document.documentElement.lang] ?? cacheMessages.en;
const clearing = new Set();
const countdowns = new Map();

function showReset(key, reset) {
    if (countdowns.has(key)) {
        clearInterval(countdowns.get(key));
        countdowns.delete(key);
        get(key + '-status').textContent = '';
    }
    if (!reset || reset.resumeAt <= Date.now() || !visible) return;
    const status = get(reset.key + '-status');
    const tick = () => {
        const left = Math.ceil((reset.resumeAt - Date.now()) / 1000);
        if (left <= 0) {
            clearInterval(countdowns.get(key));
            countdowns.delete(key);
            status.textContent = '';
            schedule();
            return;
        }
        status.textContent = cacheCopy().clearing + ' ' + left + ' s';
    };
    tick();
    countdowns.set(key, setInterval(tick, 250));
}
const tr = (cn, en) => document.documentElement.lang === 'zh' ? cn : en;
const date = ms => ms ? new Date(ms).toLocaleString() : '—';
const size = bytes => bytes.toLocaleString() + ' B';
const toggle = on => on ? tr('开启', 'On') : tr('关闭', 'Off');
const wallpaperNames = () => ({
    header: tr('头图', 'Quote header'),
    page: tr('首页背景', 'Page background'),
    minimal: tr('沉浸模式壁纸', 'Immersive wallpaper'),
});

function node(tag, text) {
    const el = document.createElement(tag);
    if (text != null) el.textContent = text;
    return el;
}

function rows(target, entries) {
    target.replaceChildren(...entries.map(([key, value]) => {
        const row = node('div');
        row.append(node('dt', key), node('dd', value));
        return row;
    }));
}

function title(item) {
    if (!item) return '—';
    if (item.type === 'custom') return tr('本地句子', 'Local quote');
    if (item.type === 'api') return item.title || item.url;
    const preset = presets[item.id];
    return tr(preset.name, preset.en ?? preset.name);
}

function renderSources(items, queue, on, stats, recent) {
    const shown = new Map();
    for (const { sourceId } of recent) shown.set(sourceId, (shown.get(sourceId) ?? 0) + 1);
    const percent = (n, d) => d ? (100 * n / d).toFixed(1) + '%' : '—';
    const container = get('items');
    const open = new Set([...container.querySelectorAll('details[open]')].map(el => el.dataset.id));
    const counts = new Map();
    for (const entry of queue) counts.set(entry.sourceKey, (counts.get(entry.sourceKey) ?? 0) + 1);
    container.replaceChildren(...items.map(item => {
        const details = node('details');
        details.dataset.id = item.id;
        details.open = open.has(item.id);
        const local = item.type === 'custom';
        const preset = item.type === 'builtin' ? presets[item.id] : null;
        const summary = node('summary');
        summary.append(node('span', local ? item.text : title(item)), node('small', toggle(item.enabled)));
        const hits = shown.get(item.id) ?? 0;
        const data = [
            ['ID', item.id],
            [tr('最近展示次数 / 占比', 'Recent displays / share'), hits + ' / ' + recent.length + ' · ' + percent(hits, recent.length)],
            [tr('类型', 'Type'), preset ? tr('预置源', 'Preset') : local ? title(item) : tr('自定义源', 'Custom source')],
            [tr('抽取权重', 'Weight'), on && item.enabled ? (local ? 3 : 100) : 0],
            [tr('缓存条数', 'Queued'), counts.get(signature(item)) ?? 0],
        ];
        if (local) {
            data.push([tr('正文', 'Text'), item.text], [tr('出处', 'Author'), item.author || '—']);
        } else {
            const home = preset?.home ?? item.home;
            data.push([tr('主页', 'Homepage'), home || '—'],
                [tr('接口', 'Endpoints'), (preset?.urls ?? [item.url]).join('\n')],
                [tr('单次超时', 'Request timeout'), preset ? '2.5 s' : '6 s']);
            if (preset) data.push([tr('筛选参数', 'Filters'), JSON.stringify(item.filters ?? {}, null, 2)]);
        }
        const stat = stats[item.id];
        if (stat) {
            data.push(
                [tr('会话请求 / 成功', 'Requests / successes'), stat.requests + ' / ' + stat.successes],
                [tr('成功率', 'Success rate'), percent(stat.successes, stat.requests)],
                [tr('平均耗时', 'Mean latency'), Math.round(stat.duration / stat.requests) + ' ms'],
                [tr('入队率', 'Enqueued per request'), percent(stat.added, stat.requests)],
                [tr('重复率', 'Duplicate rate'), percent(stat.duplicate, stat.successes)],
                [tr('超长丢弃率', 'Overflow rate'), percent(stat.overflow, stat.successes)],
                [tr('连续失败', 'Consecutive failures'), stat.failures],
                [tr('冷却至', 'Cooldown until'), stat.retryAt > Date.now() ? date(stat.retryAt) : '—'],
            );
        }
        const list = node('dl');
        rows(list, data);
        details.append(summary, list);
        return details;
    }));
}

function renderEvents(events, items) {
    const labels = {
        off: tr('总开关已关闭', 'Disabled'), empty: tr('未启用来源', 'No enabled sources'),
        paused: tr('无浏览器窗口，暂停补充', 'Paused without a browser window'),
        full: tr('队列已满', 'Queue full'), error: tr('补充异常', 'Refill error'),
        unavailable: tr('没有可用结果', 'No usable result'), offline: tr('离线', 'Offline'),
        added: tr('已入队', 'Queued'), duplicate: tr('重复或队列已满', 'Duplicate or full'),
        overflow: cacheCopy().overflow(quoteLineLimit),
    };
    get('events').replaceChildren(...events.map(event => {
        const parts = [date(event.time), labels[event.state] ?? event.state];
        if (event.id) parts.push(title(items.get(event.id)));
        if (event.duration != null) parts.push(event.duration + ' ms');
        return node('li', parts.join(' · '));
    }));
    if (!events.length) get('events').textContent = tr('暂无记录', 'No events yet');
}

function renderIconList() {
    const list = get('icon-list');
    if (!get('icon-details').open || !iconEntries) return list.replaceChildren();
    const copy = cacheCopy();
    list.replaceChildren(...iconEntries.map(entry => {
        const li = node('li');
        const [px, host] = entry.key.split(/:(.*)/);
        li.append(node('span', [host, px + ' px', copy[entry.state], entry.provider, size(entry.bytes)].filter(Boolean).join(' · ')),
            node('small', date(entry.created) + ' → ' + date(entry.expires)));
        return li;
    }));
}
get('icon-details').ontoggle = renderIconList;

function renderIcons(stats, { hits = 0, negativeHits = 0, misses = 0 } = {}) {
    const copy = cacheCopy();
    get('icon-title').textContent = copy.title;
    get('icon-summary').textContent = copy.details;
    get('icon-count').textContent = String(stats.count);
    const total = hits + negativeHits + misses;
    const hosts = new Set(), sizes = new Map(), providers = new Map();
    const add = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);
    const summary = map => [...map].map(([key, n]) => key + ' × ' + n).join(' · ') || '—';
    for (const entry of stats.entries) {
        const [px, host] = entry.key.split(/:(.*)/);
        hosts.add(host);
        add(sizes, px + ' px');
        if (entry.bytes) add(providers, entry.provider ?? copy.unknown);
    }
    const next = stats.entries.find(entry => entry.state !== 'expired');
    rows(get('icon-stats'), [
        [copy.states, [stats.valid, stats.negative, stats.expired].join(' / ')],
        [copy.usage, hosts.size + ' / ' + size(stats.bytes)],
        [copy.hits, [hits, negativeHits, misses].join(' / ')],
        [copy.rate, total ? (100 * (hits + negativeHits) / total).toFixed(1) + '%' : '—'],
        [copy.sizes, summary(sizes)], [copy.providers, summary(providers)],
        [copy.ttl, stats.lifetime / 3600000 + ' h / ' + stats.retry / 60000 + ' min'],
        [copy.expiry, date(next?.expires)],
    ]);
    if (iconEntries !== stats.entries || get('icon-list').lang !== document.documentElement.lang) {
        iconEntries = stats.entries;
        get('icon-list').lang = document.documentElement.lang;
        renderIconList();
    }
}

const pictureRows = new Map();
let pictures;
function releasePicture(row) {
    row.token = null;
    if (row.url) URL.revokeObjectURL(row.url);
    row.url = null;
    row.preview.replaceChildren();
}

function renderModels(snapshots) {
    const all = snapshots.flatMap(({ current, entries }) => current ? [current, ...entries] : entries);
    const segmented = all.filter(entry => entry.maskBytes === 4096);
    const analyzed = all.filter(entry => entry.candidates != null || entry.segmentError || entry.maskBytes);
    const timing = key => {
        const samples = analyzed.map(entry => entry.analysis?.[key]).filter(Number.isFinite);
        return samples.length ? Math.round(samples.reduce((a, b) => a + b, 0) / samples.length) + ' ms · n=' + samples.length : '—';
    };
    const values = key => [...new Set(analyzed.map(entry => entry.analysis?.[key]).filter(v => v != null))];
    const model = (file, key) => [file, ...values(key).map(size)].join(' · ');
    const counts = name => analyzed.reduce((sum, entry) => sum + (entry.candidates ?? []).filter(f => f.model === name).length, 0);
    const failures = analyzed.filter(entry => entry.segmentError).length;
    rows(get('models'), [
        ['framingVersion', framingVersion],
        ['AnimeFace', model('lbpcascade_animeface.xml', 'animeBytes')],
        ['Pico', model('facefinder.bin', 'picoBytes')],
        ['U²-NetP', model('u2netp.onnx', 'modelBytes')],
        ['ONNX Runtime Web', [...values('runtime'), 'WASM', ...values('threads').map(n => 'numThreads=' + n)].join(' · ')],
        [tr('候选人脸', 'Face candidates'), 'AnimeFace ' + counts('anime') + ' · Pico ' + counts('pico')],
        [tr('主体热力图', 'Foreground masks'), segmented.length + ' × 64 × 64 · ' + size(segmented.length * 4096)],
        [tr('分割状态', 'Segmentation'), tr('完成 ', 'Ready ') + segmented.length + tr(' · 失败 ', ' · Failed ') + failures +
            tr(' · 未记录 ', ' · Unrecorded ') + (analyzed.length - segmented.length - failures)],
        ['AnimeFace · avg', timing('animeMs')],
        ['Pico · avg', timing('picoMs')],
        ['U²-NetP · avg', timing('inferenceMs')],
        ['scene · avg', timing('sceneMs')],
        [tr('会话初始化', 'Cold starts'), analyzed.filter(entry => entry.analysis?.cold === true).length +
            tr(' · 复用 ', ' · Reused ') + analyzed.filter(entry => entry.analysis?.cold === false).length],
    ]);
}

function mapPreview(values, width, label, entry) {
    const canvas = node('canvas');
    canvas.width = width;
    canvas.height = 64;
    canvas.style.aspectRatio = entry.width + ' / ' + entry.height;
    const ctx = canvas.getContext('2d');
    const pixels = ctx.createImageData(width, 64);
    for (let i = 0; i < values.length; i++) {
        pixels.data.fill(values[i], i * 4, i * 4 + 3);
        pixels.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(pixels, 0, 0);
    const figure = node('figure');
    figure.append(canvas, node('figcaption', label + ' · ' + width + ' × 64'));
    return figure;
}

function pictureRow(slot, entry) {
    const item = node(entry.id ? 'div' : 'li'), details = node('details'), summary = node('summary');
    const preview = node('div'), fields = node('dl');
    const row = { item, preview, details };
    const dimensions = entry.width && entry.height ? entry.width + ' × ' + entry.height : '—';
    const bytes = entry.bytes == null ? tr('图片数据缺失', 'Image data missing') : size(entry.bytes);
    const faces = entry.candidates === undefined ? tr('未检测', 'Not scanned') :
        entry.candidates === null ? tr('检测失败', 'Detection failed') : tr('人脸', 'Faces') + ' ' + entry.faces;
    const segmentation = entry.maskBytes === 4096 ? 'U²-NetP' + (entry.segmentMs != null ? ' ' + entry.segmentMs + ' ms' : '') :
        entry.segmentError ? tr('分割失败', 'Segmentation failed') : entry.candidates ? tr('无主体热力图', 'No mask') : null;
    summary.textContent = [entry.id ? tr('当前图片', 'Current image') : date(entry.queuedAt), dimensions, bytes, faces, segmentation].filter(Boolean).join(' · ');
    rows(fields, [
        ['SHA-256', entry.hash ?? '—'], ['MIME', entry.mime || '—'],
        ...Object.entries(entry).filter(([key]) => !['hash', 'mime', 'bytes', 'faces', 'candidates', 'analysis'].includes(key))
            .map(([key, value]) => [key, String(value)]),
        ...Object.entries(entry.analysis ?? {}).map(([key, value]) => ['analysis.' + key, JSON.stringify(value)]),
        ...(entry.candidates ?? []).map((face, i) => ['faces[' + i + ']', JSON.stringify(face)]),
    ]);
    details.append(summary, preview, fields);
    item.append(details);
    details.ontoggle = async () => {
        releasePicture(row);
        if (!details.open || !details.isConnected) return;
        const token = row.token = Symbol();
        try {
            const { blob, mask, scene } = await wallpaperPreview(slot, entry, true) ?? {};
            if (token !== row.token || !details.isConnected) return;
            if (!blob) throw Error('missing');
            const img = node('img');
            img.alt = summary.textContent;
            img.onerror = () => { if (row.token === token) preview.textContent = tr('图片解码失败', 'Image decoding failed'); };
            img.src = row.url = URL.createObjectURL(blob);
            preview.replaceChildren(img);
            const maps = node('div');
            maps.className = 'framing-maps';
            if (mask?.length === 4096) maps.append(mapPreview(mask, 64, 'U²-NetP', entry));
            if (scene?.length === 3072) maps.append(mapPreview(scene, 48, tr('场景细节', 'Scene detail'), entry));
            if (maps.childElementCount) preview.append(maps);
        } catch {
            if (row.token === token) preview.textContent = tr('预览不可用', 'Preview unavailable');
        }
    };
    return row;
}

function renderPictures() {
    const list = get('wallpaper-list');
    const open = pictures && get('wallpaper-details').open;
    const used = new Set();
    const names = wallpaperNames();
    const groups = open ? slots.map((slot, index) => {
        const { current, entries } = pictures[index];
        const group = node('div'), queue = node('ol');
        group.append(node('h3', names[slot] + ' · ' + entries.length + ' / ' + wallpaperLimit));
        for (const entry of current ? [current, ...entries] : entries) {
            const key = [slot, document.documentElement.lang, entry.id ?? entry.hash, entry.queuedAt].join(':');
            used.add(key);
            if (!pictureRows.has(key)) pictureRows.set(key, pictureRow(slot, entry));
            (entry.id ? group : queue).append(pictureRows.get(key).item);
        }
        group.append(entries.length ? queue : node('small', tr('队列为空', 'Queue empty')));
        return group;
    }) : [];
    for (const [key, row] of pictureRows) if (!used.has(key)) {
        releasePicture(row);
        pictureRows.delete(key);
    }
    list.replaceChildren(...groups);
}
get('wallpaper-details').ontoggle = renderPictures;

function renderWallpapers(snapshots, session, settings, windows) {
    renderModels(snapshots);
    const queues = snapshots.map(snapshot => snapshot.entries);
    const names = wallpaperNames();
    const total = queues.reduce((sum, entries) => sum + entries.length, 0);
    get('wallpaper-count').textContent = total + ' / ' + wallpaperLimit * slots.length;
    get('wallpaper-capacity').max = wallpaperLimit * slots.length;
    get('wallpaper-capacity').value = total;
    const states = {
        added: tr('已入队', 'Queued'),
        duplicate: tr('重复或队列已满', 'Duplicate or full'),
        error: tr('补充失败', 'Refill failed'),
    };
    const data = [
        [tr('队列图片总量', 'Queued image data'), size(queues.flat().reduce((n, entry) => n + (entry.bytes ?? 0), 0))],
    ];
    for (const [index, slot] of slots.entries()) {
        const entries = queues[index];
        const bytes = entries.reduce((sum, entry) => sum + (entry.bytes ?? 0), 0);
        const { current } = snapshots[index];
        const stats = session['wallpaperStats:' + slot];
        const latest = current?.api && stats?.queueId === current.queueId ? stats : null;
        const paused = (slot === 'minimal') !== settings.minimalMode || (slot === 'page' && snapshots[0].current?.hydrogen);
        const status = !current ? tr('未设置', 'Unset') : !current.api ? tr('本地图片', 'Local image') :
            paused || !windows.length ? tr('已暂停', 'Paused') : session['cacheReset:wallpapers']?.resumeAt > Date.now() ? tr('重置中', 'Resetting') :
            entries.length >= wallpaperLimit ? tr('已满', 'Full') : !navigator.onLine ? tr('离线', 'Offline') : tr('已启用', 'Enabled');
        data.push(
            [names[slot], [status, entries.length + ' / ' + wallpaperLimit, size(bytes)].join(' · ')],
        );
        if (current) data.push([tr('当前图片', 'Current image'), [date(current.updated), current.width + ' × ' + current.height,
            size(current.bytes ?? 0), current.api ? current.minutes ? current.minutes + ' min' : tr('每次打开', 'On open') : null].filter(Boolean).join(' · ')]);
        if (latest) {
            data.push([tr('最近补充', 'Latest refill'), [states[latest.state] ?? latest.state, date(latest.time), latest.duration + ' ms',
                latest.errorName && latest.phase + ' · ' + latest.errorName].filter(Boolean).join(' · ')]);
            if (latest.timing) data.push([tr('阶段耗时', 'Stage timing'), [...Object.entries(latest.timing).map(([k, v]) => k + ' ' + v + ' ms'),
                'misses ' + latest.misses, 'concurrency ' + (latest.concurrency ?? '—')].join(' · ')]);
        }
    }
    rows(get('wallpaper-stats'), data);
    if (pictures !== snapshots) {
        pictures = snapshots;
        renderPictures();
    }
}

for (const key of ['queue', 'icons', 'wallpapers']) {
    const button = get('clear-' + key);
    button.onclick = async () => {
        const status = get(key + '-status');
        if (clearing.has(key)) return;
        clearing.add(key);
        button.disabled = true;
        status.textContent = cacheCopy().clearing;
        try {
            const { removed } = await chrome.runtime.sendMessage({ type: 'resetCache', key });
            if (!Number.isInteger(removed)) throw Error('cache.clear');
            status.textContent = cacheCopy().removed + ' · ' + removed;
            inspector?.refresh();
        } catch (error) {
            console.error(error);
            status.textContent = cacheCopy().failed;
        } finally {
            clearing.delete(key);
            if (key === 'icons') iconSnapshot = null;
            if (key === 'wallpapers') pictures = null;
            await refresh();
        }
    };
}

function renderRuntime(settings, items, session, windows, alarm, wallpaperAlarm) {
    const { bookmarkMetrics: bm, historyMetrics: hm, quoteLayout: layout } = session;
    const ms = value => Number.isFinite(value) ? value + ' ms' : '—';
    const enabled = settings.hitokotoSource !== 'off';
    const history = settings.historyEnabled && settings.showHistory;
    const scheduled = task => task ? date(task.scheduledTime) : tr('未安排', 'Not scheduled');
    const now = new Date();
    get('updated').textContent = tr('更新于 ', 'Updated ') + now.toLocaleTimeString();
    get('updated').title = now.toLocaleString();
    rows(get('overview'), [
        [tr('主页模式', 'Home mode'), settings.minimalMode ? tr('沉浸模式', 'Immersive') : tr('效率模式', 'Efficient')],
        [tr('一言', 'Quotes'), toggle(enabled)],
        [tr('启用的一言项目', 'Enabled entries'), items.filter(item => item.enabled).length + ' / ' + items.length],
        [tr('历史记录', 'History'), !settings.historyEnabled ? toggle(false) :
            settings.showHistory ? tr('显示', 'Visible') : tr('隐藏', 'Hidden')],
    ]);
    rows(get('timings'), [
        [tr('一言加载', 'Quote load'), ms(enabled ? session.quoteReadyMs : null)],
        [tr('壁纸读取与解码', 'Wallpaper load and decode'), ms(session.wallpaperReadyMs)],
        [tr('启动至收藏就绪', 'Navigation to bookmarks'), ms(bm?.ready)],
        [tr('收藏渲染', 'Bookmark render'), ms(bm?.ms)],
        [tr('历史最近批次', 'Last history batch'), ms(history ? hm?.ms : null)],
    ]);
    rows(get('render'), [
        [tr('一言排版宽度', 'Quote width'), enabled && layout ? layout.width + ' px' : '—'],
        [tr('一言字体', 'Quote font'), enabled && layout ? layout.font : '—'],
        [tr('收藏首层项目', 'Top-level bookmarks'), bm?.count ?? '—'],
        [tr('历史访问 / 分组', 'Visits / groups'), history && hm ? hm.visits + ' / ' + hm.groups : '—'],
        [tr('历史列数 / 已渲染行', 'Columns / rendered rows'), history && hm ? hm.columns + ' / ' + hm.rows : '—'],
    ]);
    rows(get('tasks'), [
        [tr('浏览器网络', 'Browser network'), navigator.onLine ? tr('在线', 'Online') : tr('离线', 'Offline')],
        [tr('普通窗口', 'Normal windows'), windows.length],
        [tr('一言唤醒', 'Quote wakeup'), scheduled(alarm)],
        [tr('壁纸唤醒', 'Wallpaper wakeup'), scheduled(wallpaperAlarm)],
    ]);
}

async function refresh() {
    if (!visible || document.hidden) return;
    const current = ++revision;
    try {
        const wallpaperSession = Object.fromEntries(slots.map(slot => ['wallpaperStats:' + slot, null]));
        wallpaperSession.wallpaperReadyMs = null;
        const [local, session, icons, alarm, windows, wallpapers, wallpaperAlarm, usage] = await Promise.all([
            snapshot(), chrome.storage.session.get({ quoteEvents: [], quoteLayout: null, quoteStats: null, iconMetrics: {}, 'cacheReset:queue': null, 'cacheReset:icons': null, 'cacheReset:wallpapers': null, bookmarkMetrics: null, historyMetrics: null, quoteReadyMs: null, ...wallpaperSession }),
            iconSnapshot ??= iconStats(), chrome.alarms.get('quote-refill'), chrome.windows.getAll({ windowTypes: ['normal'] }),
            pictures ?? Promise.all(slots.map(wallpaperSnapshot)), chrome.alarms.get('wallpaper-refill'),
            storageUsage(),
        ]);
        const state = { ...localDefaults, ...local, quoteLayout: session.quoteLayout };
        const bytes = new Blob([JSON.stringify(state.quoteQueue)]).size;
        const configBytes = new Blob([JSON.stringify(state.quoteItems)]).size;
        if (current !== revision || !visible) return;
        get('usage-total').textContent = usage.total === null ? '—' : '≈ ' + formatUsage(usage.total);
        rows(get('usage'), [
            [tr('持久存储合计（估算）', 'Persistent total (estimated)'), usage.total === null ? '—' : size(usage.total)],
            [tr('扩展源（含 IndexedDB）', 'Extension origin (incl. IndexedDB)'), formatUsage(usage.origin)],
            ['chrome.storage.local', formatUsage(usage.local)],
            ['chrome.storage.sync', formatUsage(usage.sync)],
            [tr('会话内存（另计）', 'Session memory (separate)'), formatUsage(usage.session)],
        ]);
        const items = withPresets(state.quoteItems);
        const queue = state.quoteQueue;
        const wallpaperCount = wallpapers.reduce((sum, snapshot) => sum + snapshot.entries.length, 0);
        for (const [key, count] of [['queue', queue.length], ['icons', icons.count], ['wallpapers', wallpaperCount]]) {
            const reset = session['cacheReset:' + key];
            showReset(key, reset);
            const button = get('clear-' + key);
            button.textContent = cacheCopy().clear;
            button.disabled = !count || clearing.has(key) || reset?.resumeAt > Date.now();
        }
        renderIcons(icons, session.iconMetrics);
        const enabled = state.hitokotoSource !== 'off';
        const byKey = new Map(items.map(item => [signature(item), item]));
        const manifest = chrome.runtime.getManifest();
        const settings = normalize(state);
        renderRuntime(settings, items, session, windows, alarm, wallpaperAlarm);
        renderWallpapers(wallpapers, session, settings, windows);
        get('count').textContent = queue.length + ' / ' + limit;
        get('capacity').max = limit;
        get('capacity').value = queue.length;
        rows(get('storage'), [
            [tr('存储位置', 'Storage'), 'IndexedDB · ' + databaseName + ' v' + schema + ' · queue'],
            [tr('队列大小（JSON）', 'Queue size (JSON)'), size(bytes)],
            [tr('最早入队', 'Oldest entry'), date(queue[0]?.queuedAt)],
            [tr('最新入队', 'Newest entry'), date(queue.at(-1)?.queuedAt)],
        ]);
        get('entries').replaceChildren(...queue.map(entry => {
            const li = node('li');
            li.append(node('span', entry.quote.text), node('small',
                [title(byKey.get(entry.sourceKey)), entry.quote.source, entry.queuedAt ? date(entry.queuedAt) : tr('未记录入队时间', 'Time not recorded')].filter(Boolean).join(' · ')));
            return li;
        }));
        if (!queue.length) get('entries').textContent = tr('队列为空', 'Queue empty');
        get('recent-count').textContent = state.quoteRecent.length + ' / ' + recentLimit;
        get('recent').replaceChildren(...state.quoteRecent.map(entry => {
            const li = node('li');
            const name = !entry.provider ? tr('本地句子', 'Local quote') :
                Object.hasOwn(presets, entry.provider) ? title({ type: 'builtin', id: entry.provider }) : entry.provider;
            li.append(node('span', entry.text), node('small',
                [name, entry.source, date(entry.shownAt)].filter(Boolean).join(' · ')));
            return li;
        }));
        if (!state.quoteRecent.length) get('recent').textContent = tr('暂无显示记录', 'No quotes displayed yet');
        renderSources(items, queue, enabled, session.quoteStats?.revision === state.quoteRevision ? session.quoteStats.sources : {}, state.quoteRecent);
        renderEvents(session.quoteEvents, new Map(items.map(item => [item.id, item])));
        rows(get('tech'), [
            ['FavoriteTab', manifest.version + ' · Manifest V' + manifest.manifest_version],
            ['Service Worker', manifest.background.service_worker + ' · ' + manifest.background.type],
            [tr('界面语言', 'Language'), settings.languageMode === 'auto' ? tr('跟随浏览器', 'Follow browser') + ' · ' + settings.userLang : settings.userLang],
            [tr('配置版本', 'Configuration revision'), state.quoteRevision || tr('初始配置', 'Initial')],
            [tr('配置大小（JSON）', 'Configuration size (JSON)'), 'quoteItems · ' + size(configBytes)],
            ['runtime.id', chrome.runtime.id],
            ['runtime.origin', globalThis.location?.origin],
            ['IndexedDB', databaseName + ' · v' + schema],
            ['queue.limit / recent.limit', limit + ' / ' + recentLimit],
        ]);
        get('notice').textContent = '';
    } catch {
        if (current === revision) get('notice').textContent = tr('读取失败，请刷新重试。', 'Read failed. Try refreshing.');
    }
}

let inspector;
export function showDiagnostics(show) {
    if (show && !inspector && get('raw')?.querySelector) inspector = setupInspector(get('raw'));
    if (!show) {
        for (const id of countdowns.values()) clearInterval(id);
        countdowns.clear();
        inspector?.close();
        iconSnapshot = iconEntries = null;
        pictures = null;
        renderPictures();
        get('icon-list').replaceChildren();
        for (const key of ['queue', 'icons', 'wallpapers']) get(key + '-status').textContent = '';
    }
    visible = show;
    if (show) refresh();
}

function schedule() {
    if (!visible) return;
    clearTimeout(timer);
    timer = setTimeout(refresh, 120);
}

get('refresh').onclick = () => { pictures = iconSnapshot = null; inspector?.refresh(); refresh(); };
chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' || area === 'sync') schedule();
    if (changes.wallpaperReady || changes.wallpaperChanged || changes['cacheReset:wallpapers'] || changes.settingsChanged) {
        pictures = null;
        revision++;
    }
    for (const key of ['queue', 'icons', 'wallpapers']) {
        const change = changes['cacheReset:' + key];
        if (!change) continue;
        showReset(key, change.newValue);
        inspector?.refresh();
        schedule();
    }
    if (changes.iconMetrics || changes.iconCacheChanged) {
        iconSnapshot = null;
        schedule();
    }
    if (Object.keys(changes).some(key => key.startsWith('quote') || key.startsWith('wallpaper') || key === 'settingsChanged' || key.endsWith('Metrics'))) schedule();
});
for (const event of ['online', 'offline', 'focus']) window.addEventListener(event, schedule);
document.addEventListener('visibilitychange', schedule);
