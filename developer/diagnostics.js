import { setupInspector } from './inspector.js';
import { storageUsage, formatUsage } from './storage-usage.js';
import { snapshot, databaseName, schema } from '../shared/database.js';
import { iconStats } from '../icons/icon-cache.js';
import { slots, framingVersion } from '../personalization/wallpapers.js';
import { wallpaperSnapshot, wallpaperPreview, wallpaperLimit } from '../personalization/wallpaper-queue.js';
import { cacheMessages } from '../shared/messages.js';
import { diagnosticText as d } from '../shared/diagnostic-messages.js';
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
const date = ms => ms ? new Date(ms).toLocaleString() : '—';
const size = bytes => bytes.toLocaleString() + ' B';
const toggle = on => d(on ? 'on' : 'off');
const wallpaperNames = () => ({
    header: d('header'),
    page: d('page'),
    minimal: d('minimal'),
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
    if (item.type === 'custom') return d('local');
    if (item.type === 'api') return item.title || item.url;
    const preset = presets[item.id];
    return document.documentElement.lang.startsWith('zh') ? preset.name : preset.en ?? preset.name;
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
            [d('share'), hits + ' / ' + recent.length + ' · ' + percent(hits, recent.length)],
            [d('type'), preset ? d('preset') : local ? title(item) : d('custom')],
            [d('weight'), on && item.enabled ? (local ? 3 : 100) : 0],
            [d('queued'), counts.get(signature(item)) ?? 0],
        ];
        if (local) {
            data.push([d('text'), item.text], [d('author'), item.author || '—']);
        } else {
            const home = preset?.home ?? item.home;
            data.push([d('home'), home || '—'],
                [d('endpoints'), (preset?.urls ?? [item.url]).join('\n')],
                [d('timeout'), preset ? '2.5 s' : '6 s']);
            if (preset) data.push([d('filters'), JSON.stringify(item.filters ?? {}, null, 2)]);
        }
        const stat = stats[item.id];
        if (stat) {
            data.push(
                [d('requests'), stat.requests + ' / ' + stat.successes],
                [d('success'), percent(stat.successes, stat.requests)],
                [d('latency'), Math.round(stat.duration / stat.requests) + ' ms'],
                [d('enqueue'), percent(stat.added, stat.requests)],
                [d('duplicateRate'), percent(stat.duplicate, stat.successes)],
                [d('overflow'), percent(stat.overflow, stat.successes)],
                [d('streak'), stat.failures],
                [d('cooldown'), stat.retryAt > Date.now() ? date(stat.retryAt) : '—'],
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
        off: d('disabled'), empty: d('empty'), paused: d('paused'),
        full: d('full'), error: d('error'), unavailable: d('unavailable'), offline: d('offline'),
        added: d('added'), duplicate: d('duplicate'),
        overflow: cacheCopy().overflow(quoteLineLimit),
    };
    get('events').replaceChildren(...events.map(event => {
        const parts = [date(event.time), labels[event.state] ?? event.state];
        if (event.id) parts.push(title(items.get(event.id)));
        if (event.duration != null) parts.push(event.duration + ' ms');
        return node('li', parts.join(' · '));
    }));
    if (!events.length) get('events').textContent = d('noEvents');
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
        [d('candidates'), 'AnimeFace ' + counts('anime') + ' · Pico ' + counts('pico')],
        [d('masks'), segmented.length + ' × 64 × 64 · ' + size(segmented.length * 4096)],
        [d('segmentation'), d('ready') + segmented.length + d('failures') + failures +
            d('unknown') + (analyzed.length - segmented.length - failures)],
        ['AnimeFace · avg', timing('animeMs')],
        ['Pico · avg', timing('picoMs')],
        ['U²-NetP · avg', timing('inferenceMs')],
        ['scene · avg', timing('sceneMs')],
        [d('cold'), analyzed.filter(entry => entry.analysis?.cold === true).length +
            d('reuse') + analyzed.filter(entry => entry.analysis?.cold === false).length],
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
    const bytes = entry.bytes == null ? d('missing') : size(entry.bytes);
    const faces = entry.candidates === undefined ? d('unscanned') :
        entry.candidates === null ? d('detectionError') : d('faces') + ' ' + entry.faces;
    const segmentation = entry.maskBytes === 4096 ? 'U²-NetP' + (entry.segmentMs != null ? ' ' + entry.segmentMs + ' ms' : '') :
        entry.segmentError ? d('segmentError') : entry.candidates ? d('noMask') : null;
    summary.textContent = [entry.id ? d('current') : date(entry.queuedAt), dimensions, bytes, faces, segmentation].filter(Boolean).join(' · ');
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
            img.onerror = () => { if (row.token === token) preview.textContent = d('decodeError'); };
            img.src = row.url = URL.createObjectURL(blob);
            preview.replaceChildren(img);
            const maps = node('div');
            maps.className = 'framing-maps';
            if (mask?.length === 4096) maps.append(mapPreview(mask, 64, 'U²-NetP', entry));
            if (scene?.length === 3072) maps.append(mapPreview(scene, 48, d('scene'), entry));
            if (maps.childElementCount) preview.append(maps);
        } catch {
            if (row.token === token) preview.textContent = d('preview');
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
        group.append(entries.length ? queue : node('small', d('noQueue')));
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
        added: d('added'),
        duplicate: d('duplicate'),
        error: d('refillError'),
    };
    const data = [
        [d('totalImages'), size(queues.flat().reduce((n, entry) => n + (entry.bytes ?? 0), 0))],
    ];
    for (const [index, slot] of slots.entries()) {
        const entries = queues[index];
        const bytes = entries.reduce((sum, entry) => sum + (entry.bytes ?? 0), 0);
        const { current } = snapshots[index];
        const stats = session['wallpaperStats:' + slot];
        const latest = current?.api && stats?.queueId === current.queueId ? stats : null;
        const paused = (slot === 'minimal') !== settings.minimalMode || (slot === 'page' && snapshots[0].current?.hydrogen);
        const status = !current ? d('unset') : !current.api ? d('image') :
            paused || !windows.length ? d('pause') : session['cacheReset:wallpapers']?.resumeAt > Date.now() ? d('resetting') :
            entries.length >= wallpaperLimit ? d('filled') : d(navigator.onLine ? 'enabled' : 'offline');
        data.push(
            [names[slot], [status, entries.length + ' / ' + wallpaperLimit, size(bytes)].join(' · ')],
        );
        if (current) data.push([d('current'), [date(current.updated), current.width + ' × ' + current.height,
            size(current.bytes ?? 0), current.api ? current.minutes ? current.minutes + ' min' : d('onOpen') : null].filter(Boolean).join(' · ')]);
        if (latest) {
            data.push([d('refill'), [states[latest.state] ?? latest.state, date(latest.time), latest.duration + ' ms',
                latest.errorName && latest.phase + ' · ' + latest.errorName].filter(Boolean).join(' · ')]);
            if (latest.timing) data.push([d('timing'), [...Object.entries(latest.timing).map(([k, v]) => k + ' ' + v + ' ms'),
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

function renderRuntime(settings, items, session, windows, alarm, wallpaperAlarm, iconAlarm, pool) {
    const { bookmarkMetrics: bm, historyMetrics: hm, quoteLayout: layout } = session;
    const ms = value => Number.isFinite(value) ? value + ' ms' : '—';
    const enabled = settings.hitokotoSource !== 'off';
    const history = settings.historyEnabled && settings.showHistory;
    const scheduled = task => task ? date(task.scheduledTime) : d('unscheduled');
    const now = new Date();
    get('updated').textContent = d('updated') + now.toLocaleTimeString();
    get('updated').title = now.toLocaleString();
    rows(get('overview'), [
        [d('mode'), d(settings.minimalMode ? 'immersive' : 'efficient')],
        [d('quotes'), toggle(enabled)],
        [d('sources'), items.filter(item => item.enabled).length + ' / ' + items.length],
        [d('history'), !settings.historyEnabled ? toggle(false) : d(settings.showHistory ? 'visible' : 'hidden')],
    ]);
    rows(get('timings'), [
        [d('quoteLoad'), ms(enabled ? session.quoteReadyMs : null)],
        [d('imageLoad'), ms(session.wallpaperReadyMs)],
        [d('startup'), ms(bm?.ready)],
        [d('render'), ms(bm?.ms)],
        [d('batch'), ms(history ? hm?.ms : null)],
    ]);
    rows(get('render'), [
        [d('width'), enabled && layout ? layout.width + ' px' : '—'],
        [d('font'), enabled && layout ? layout.font : '—'],
        [d('roots'), bm?.count ?? '—'],
        [d('visits'), history && hm ? hm.visits + ' / ' + hm.groups : '—'],
        [d('columns'), history && hm ? hm.columns + ' / ' + hm.rows : '—'],
    ]);
    const counts = key => pool.lanes.reduce((total, lane) => total + lane[key], 0);
    rows(get('tasks'), [
        [d('network'), d(navigator.onLine ? 'online' : 'offline')],
        [d('windows'), windows.length],
        [d('quoteAlarm'), scheduled(alarm)],
        [d('wallpaperAlarm'), scheduled(wallpaperAlarm)],
        [d('iconAlarm'), scheduled(iconAlarm)],
        ...pool ? [
            [d('pool'), [pool.active, pool.limit, pool.peak].join(' / ')],
            [d('queue'), (counts('waiting') + counts('urgent')) + ' / ' + ms(pool.averageWaitMs)],
            [d('results'), ['completed', 'cancelled', 'failed'].map(counts).join(' / ')],
        ] : [],
    ]);
}

async function refresh() {
    if (!visible || document.hidden) return;
    const current = ++revision;
    try {
        const wallpaperSession = Object.fromEntries(slots.map(slot => ['wallpaperStats:' + slot, null]));
        wallpaperSession.wallpaperReadyMs = null;
        const [local, session, icons, alarm, windows, wallpapers, wallpaperAlarm, usage, iconAlarm, worker] = await Promise.all([
            snapshot(), chrome.storage.session.get({ quoteEvents: [], quoteLayout: null, quoteStats: null, iconMetrics: {}, 'cacheReset:queue': null, 'cacheReset:icons': null, 'cacheReset:wallpapers': null, bookmarkMetrics: null, historyMetrics: null, quoteReadyMs: null, ...wallpaperSession }),
            iconSnapshot ??= iconStats(), chrome.alarms.get('quote-refill'), chrome.windows.getAll({ windowTypes: ['normal'] }),
            pictures ?? Promise.all(slots.map(wallpaperSnapshot)), chrome.alarms.get('wallpaper-refill'),
            storageUsage(), chrome.alarms.get('icon-refresh'),
            chrome.runtime.sendMessage({ type: 'workerState' }).catch(() => null),
        ]);
        const state = { ...localDefaults, ...local, quoteLayout: session.quoteLayout };
        const bytes = new Blob([JSON.stringify(state.quoteQueue)]).size;
        const configBytes = new Blob([JSON.stringify(state.quoteItems)]).size;
        if (current !== revision || !visible) return;
        get('usage-total').textContent = usage.total === null ? '—' : '≈ ' + formatUsage(usage.total);
        rows(get('usage'), [
            [d('total'), usage.total === null ? '—' : size(usage.total)],
            [d('origin'), formatUsage(usage.origin)],
            ['chrome.storage.local', formatUsage(usage.local)],
            ['chrome.storage.sync', formatUsage(usage.sync)],
            [d('session'), formatUsage(usage.session)],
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
        renderRuntime(settings, items, session, windows, alarm, wallpaperAlarm, iconAlarm, worker?.pool);
        renderWallpapers(wallpapers, session, settings, windows);
        get('count').textContent = queue.length + ' / ' + limit;
        get('capacity').max = limit;
        get('capacity').value = queue.length;
        rows(get('storage'), [
            [d('storage'), 'IndexedDB · ' + databaseName + ' v' + schema + ' · queue'],
            [d('bytes'), size(bytes)],
            [d('oldest'), date(queue[0]?.queuedAt)],
            [d('newest'), date(queue.at(-1)?.queuedAt)],
        ]);
        get('entries').replaceChildren(...queue.map(entry => {
            const li = node('li');
            li.append(node('span', entry.quote.text), node('small',
                [title(byKey.get(entry.sourceKey)), entry.quote.source, entry.queuedAt ? date(entry.queuedAt) : d('noTime')].filter(Boolean).join(' · ')));
            return li;
        }));
        if (!queue.length) get('entries').textContent = d('noQueue');
        get('recent-count').textContent = state.quoteRecent.length + ' / ' + recentLimit;
        get('recent').replaceChildren(...state.quoteRecent.map(entry => {
            const li = node('li');
            const name = !entry.provider ? d('local') :
                Object.hasOwn(presets, entry.provider) ? title({ type: 'builtin', id: entry.provider }) : entry.provider;
            li.append(node('span', entry.text), node('small',
                [name, entry.source, date(entry.shownAt)].filter(Boolean).join(' · ')));
            return li;
        }));
        if (!state.quoteRecent.length) get('recent').textContent = d('noRecent');
        renderSources(items, queue, enabled, session.quoteStats?.revision === state.quoteRevision ? session.quoteStats.sources : {}, state.quoteRecent);
        renderEvents(session.quoteEvents, new Map(items.map(item => [item.id, item])));
        rows(get('tech'), [
            ['FavoriteTab', manifest.version + ' · Manifest V' + manifest.manifest_version],
            ['Service Worker', manifest.background.service_worker + ' · ' + manifest.background.type],
            [d('language'), settings.languageMode === 'auto' ? d('auto') + ' · ' + settings.userLang : settings.userLang],
            [d('revision'), state.quoteRevision || d('initial')],
            [d('config'), 'quoteItems · ' + size(configBytes)],
            ['runtime.id', chrome.runtime.id],
            ['runtime.origin', globalThis.location?.origin],
            ['IndexedDB', databaseName + ' · v' + schema],
            ['queue.limit / recent.limit', limit + ' / ' + recentLimit],
        ]);
        get('notice').textContent = '';
    } catch {
        if (current === revision) get('notice').textContent = d('failed');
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
