import { setupInspector } from './inspector.js';
import { snapshot, databaseName, schema } from '../shared/database.js';
import { iconStats } from '../shared/icon-cache.js';
import { cacheMessages } from './optionlang.js';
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

for (const key of ['queue', 'icons']) {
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
            await refresh();
        }
    };
}

async function refresh() {
    if (!visible || document.hidden) return;
    const current = ++revision;
    try {
        const [local, session, icons, alarm, windows] = await Promise.all([
            snapshot(), chrome.storage.session.get({ quoteEvents: [], quoteLayout: null, quoteStats: null, iconMetrics: {}, 'cacheReset:queue': null, 'cacheReset:icons': null, bookmarkMetrics: null, historyMetrics: null, quoteReadyMs: null }),
            iconSnapshot ??= iconStats(), chrome.alarms.get('quote-refill'), chrome.windows.getAll({ windowTypes: ['normal'] }),
        ]);
        const state = { ...localDefaults, ...local, quoteLayout: session.quoteLayout };
        const bytes = new Blob([JSON.stringify(state.quoteQueue)]).size;
        const configBytes = new Blob([JSON.stringify(state.quoteItems)]).size;
        if (current !== revision || !visible) return;
        const items = withPresets(state.quoteItems);
        const queue = state.quoteQueue;
        for (const [key, count] of [['queue', queue.length], ['icons', icons.count]]) {
            const reset = session['cacheReset:' + key];
            showReset(key, reset);
            const button = get('clear-' + key);
            button.textContent = cacheCopy().clear;
            button.disabled = !count || clearing.has(key) || reset?.resumeAt > Date.now();
        }
        renderIcons(icons, session.iconMetrics);
        const layout = state.quoteLayout;
        const enabled = state.hitokotoSource !== 'off';
        const byKey = new Map(items.map(item => [signature(item), item]));
        const manifest = chrome.runtime.getManifest();
        const settings = normalize(state);
        const bm = session.bookmarkMetrics, hm = session.historyMetrics;
        rows(get('runtime'), [
            [tr('收藏首层项目 / 渲染', 'Top-level bookmarks / render'), bm ? bm.count + ' · ' + bm.ms + ' ms' : '—'],
            [tr('页面启动至收藏渲染完成', 'Navigation to bookmark render'), bm ? bm.ready + ' ms' : '—'],
            [tr('最近一言加载耗时', 'Last quote load'), session.quoteReadyMs == null ? '—' : session.quoteReadyMs + ' ms'],
            [tr('历史访问 / 分组 / 列数', 'Visits / groups / columns'), hm ? [hm.visits, hm.groups, hm.columns].join(' / ') : '—'],
            [tr('历史最近批次 / 已渲染行', 'Last history batch / rendered rows'), hm ? hm.ms + ' ms · ' + hm.rows : '—'],
            [tr('一言总开关', 'Show quotes'), toggle(enabled)],
            [tr('启用项目', 'Enabled entries'), items.filter(i => i.enabled).length + ' / ' + items.length],
            [tr('浏览器网络状态', 'Browser network'), navigator.onLine ? tr('在线', 'Online') : tr('离线', 'Offline')],
            [tr('普通窗口数', 'Normal windows'), windows.length],
            [tr('后台定时唤醒', 'Scheduled wakeup'), alarm ? date(alarm.scheduledTime) : tr('未安排', 'Not scheduled')],
            [tr('最近上报的排版', 'Last reported layout'), layout ? layout.width + ' px · ' + layout.font : '—'],
            [tr('数据更新时间', 'Snapshot'), date(Date.now())],
        ]);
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
        get('icon-list').replaceChildren();
        for (const key of ['queue', 'icons']) get(key + '-status').textContent = '';
    }
    visible = show;
    if (show) refresh();
}

function schedule() {
    if (!visible) return;
    clearTimeout(timer);
    timer = setTimeout(refresh, 120);
}

get('refresh').onclick = () => { iconSnapshot = null; inspector?.refresh(); refresh(); };
chrome.storage.onChanged.addListener(changes => {
    for (const key of ['queue', 'icons']) {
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
    if (Object.keys(changes).some(key => key.startsWith('quote') || key === 'settingsChanged' || key.endsWith('Metrics'))) schedule();
});
for (const event of ['online', 'offline', 'focus']) window.addEventListener(event, schedule);
document.addEventListener('visibilitychange', schedule);
