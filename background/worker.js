import { eligibleSources, updateHealth, refillDelay } from '../quotes/source-health.js';
import { recentTexts } from '../quotes/quote-recent.js';
import { readSettings, pulse } from '../shared/database.js';
import { clearIconCache } from '../icons/icon-cache.js';
import { backgroundPool, connectTasks } from './task-pool.js';
import { handleIconRequest, warmBookmarks } from '../icons/icon-jobs.js';
import { fitsBackground } from '../quotes/quote-layout.js';
import { localDefaults, withPresets } from '../shared/settings.js';
import { produceQuote } from '../quotes/hitokoto.js';
import { clearQuoteQueue, quoteQueue } from '../quotes/quote-queue.js';
import { startWallpaperRefill } from '../personalization/wallpaper-refill.js';

const alarm = 'quote-refill';
const startedAt = Date.now();
let active, demand = 0;
let writes = Promise.resolve();

function record(state, id, started) {
    if (!chrome.storage.session) return;
    const time = Date.now();
    const event = { state, id: id ?? '', time, duration: started ? time - started : null };
    writes = writes.then(async () => {
        const { quoteEvents = [] } = await chrome.storage.session.get('quoteEvents');
        await chrome.storage.session.set({ quoteEvents: [event, ...quoteEvents.slice(0, 19)] });
    }).catch(() => {});
}

function pause(signal, delay) {
    return new Promise(resolve => {
        function finish() {
            clearTimeout(timer);
            signal.removeEventListener('abort', finish);
            resolve();
        }
        const timer = setTimeout(finish, delay);
        signal.addEventListener('abort', finish, { once: true });
    });
}

async function fill(signal) {
    const config = { ...localDefaults, ...await readSettings(), ...await chrome.storage.session.get({ quoteLayout: null }) };
    if (signal.aborted) return;
    const items = withPresets(config.quoteItems).filter(item => item.enabled);
    if (config.hitokotoSource === 'off' || !items.length) {
        record(config.hitokotoSource === 'off' ? 'off' : 'empty');
        await chrome.alarms.clear(alarm);
        return;
    }
    config.quoteItems = items.filter(item => item.type !== 'custom' ||
        fitsBackground(item.text, config.quoteLayout));
    const queue = quoteQueue(items, signal, config.quoteRevision);
    const onlineSources = items.some(item => item.type !== 'custom');
    if (onlineSources) await chrome.alarms.create(alarm, { delayInMinutes: 1 });
    else await chrome.alarms.clear(alarm);
    const { quoteStats } = await chrome.storage.session.get('quoteStats');
    const stats = quoteStats?.revision === config.quoteRevision ? quoteStats.sources : {};
    const persist = () => chrome.storage.session.set({ quoteStats: { revision: config.quoteRevision, sources: stats } });
    const candidates = config.quoteItems;
    let duplicates = 0;
    while (!signal.aborted) {
        if (await queue.full()) {
            if (!signal.aborted) {
                record('full');
                await chrome.alarms.clear(alarm);
            }
            return;
        }
        if (signal.aborted) return;
        const started = Date.now();
        const recent = await recentTexts();
        const available = eligibleSources(candidates, stats, recent, navigator.onLine);
        const entry = await backgroundPool.submit('quotes', () => produceQuote(signal, {
            ...config, quoteItems: available,
            onAttempt: (id, ok, ms) => updateHealth(stats, id, ok, ms),
        }), { signal, failed: entry => !entry }).promise;
        if (signal.aborted) return;
        if (!entry) {
            await persist();
            record(navigator.onLine ? 'unavailable' : 'offline', null, started);
            return;
        }
        const fits = fitsBackground(entry.quote.text, config.quoteLayout);
        const repeat = recent.has(entry.quote.text);
        const allowRepeat = !onlineSources || !navigator.onLine || duplicates >= 2;
        const added = fits && (!repeat || allowRepeat) && await queue.append(entry.item, entry.quote);
        if (signal.aborted) return;
        const outcome = added ? 'added' : fits ? 'duplicate' : 'overflow';
        if (stats[entry.item.id]) stats[entry.item.id][outcome]++;
        await persist();
        record(outcome, entry.item.id, started);
        if (signal.aborted || !onlineSources || !navigator.onLine) return;
        if (added) duplicates = 0;
        else if (++duplicates >= 3) return;
        const count = await queue.count();
        await pause(signal, refillDelay(count));
    }
}

let windowCheck = 0;
const resets = new Map();
const deadlines = {};
async function resetCache(key) {
    async function sleep(removed) {
        const resumeAt = deadlines[key] = Date.now() + 10000;
        await chrome.storage.session.set({ ['cacheReset:' + key]: { key, removed, resumeAt } });
        await new Promise(resolve => setTimeout(resolve, Math.max(0, resumeAt - Date.now())));
        return removed;
    }
    if (key === 'wallpapers') {
        try { return await sleep(await wallpaperRefill.clearCache()); }
        finally { wallpaperRefill.resume(); }
    }
    if (key === 'icons') {
        const removed = await clearIconCache(sleep);
        await pulse('iconCacheResume');
        return removed;
    }
    windowCheck++;
    active?.abort();
    active = null;
    await chrome.alarms.clear(alarm);
    return sleep(await clearQuoteQueue());
}
async function refill(reset = false, renew = false) {
    if (resets.has('queue')) return;
    if (reset) {
        active?.abort();
        active = null;
    }
    const check = ++windowCheck;
    const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
    if (check !== windowCheck) return;
    if (!windows.length) {
        record('paused');
        active?.abort();
        active = null;
        await chrome.alarms.clear(alarm);
        return;
    }
    if (active) {
        if (renew) await chrome.alarms.create(alarm, { delayInMinutes: 1 });
        return;
    }
    const job = active = new AbortController();
    const initialDemand = demand;
    fill(job.signal).catch(error => {
        record('error');
        console.error('Quote refill failed', error);
    }).finally(() => {
        if (active !== job) return;
        active = null;
        if (initialDemand !== demand) refill();
    });
}

const wallpaperRefill = startWallpaperRefill(pause);
chrome.runtime.onConnect?.addListener(connectTasks);
chrome.action.onClicked.addListener(tab => {
    const path = chrome.runtime.getManifest().chrome_url_overrides.newtab;
    chrome.tabs.create({ windowId: tab.windowId, url: chrome.runtime.getURL(path), active: true })
        .catch(() => console.warn('Could not open FavoriteTab'));
});
chrome.runtime.onInstalled.addListener(() => refill());
chrome.windows.onCreated.addListener(() => refill());
chrome.windows.onRemoved.addListener(() => refill());
chrome.runtime.onStartup.addListener(() => refill());
chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type === 'workerState') {
        respond({ startedAt, now: Date.now(), active: !!active, demand, windowCheck, alarm, online: navigator.onLine, deadlines: { ...deadlines }, pool: backgroundPool.state() });
        return;
    }
    if (message?.type === 'siteIcon' || message?.type === 'warmIcons') {
        handleIconRequest(message).then(respond, error => {
            console.warn('Icon task failed', error.name);
            respond(null);
        });
        return true;
    }
    if (message?.type === 'resetCache' && ['queue', 'icons', 'wallpapers'].includes(message.key)) {
        const { key } = message;
        if (!resets.has(key)) {
            resets.set(key, resetCache(key).finally(async () => {
                await pulse('cacheReset:' + key, null);
                delete deadlines[key];
                resets.delete(key);
                if (key === 'queue') await refill(true);
            }));
        }
        resets.get(key).then(removed => respond({ removed }), error => respond({ error: error.message }));
        return true;
    }
    if (message?.type === 'refillQuotes') {
        demand++;
        refill();
    }
});
chrome.alarms.onAlarm.addListener(event => {
    if (event.name === 'icon-refresh') void warmBookmarks().catch(error => console.warn('Icon refresh', error.name));
    if (event.name !== alarm) return;
    refill(false, true);
});
chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'session') return;
    const keys = changes.settingsChanged?.newValue?.keys ?? [];
    if (keys.includes('quoteItems') || keys.includes('hitokotoSource') || changes.quoteLayout) refill(true);
    else if (changes.quoteQueueChanged?.newValue?.event === 'take') {
        demand++;
        refill();
    }
});
