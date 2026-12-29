import { backgroundPool } from '../background/task-pool.js';
import { workerHost } from '../personalization/analysis-client.js';
import { cachedIcon, freshKeys, iconSchedule } from './icon-cache.js';
import { readSettings } from '../shared/database.js';
import { presets } from '../quotes/hitokoto.js';
import { fetchSiteIcon } from './icons.js';

const jobs = new Map();
const scans = new Map();

export function bookmarkIconKeys(tree, size) {
    const keys = new Set();
    const nodes = [...tree];
    for (const node of nodes) {
        if (node.children) for (const child of node.children) nodes.push(child);
        if (!node.url || !URL.canParse(node.url)) continue;
        const url = new URL(node.url);
        if (['http:', 'https:'].includes(url.protocol)) keys.add(size + ':' + url.hostname);
    }
    return keys;
}

async function fetchInWorker(key) {
    try {
        const host = await workerHost();
        if (host) {
            const result = await new Promise(resolve => {
                const { port1, port2 } = new MessageChannel();
                const timer = setTimeout(() => finish(null), 21000);
                function finish(value) {
                    clearTimeout(timer);
                    port1.close();
                    resolve(value);
                }
                port1.onmessage = event => finish(event.data);
                try { host.postMessage({ type: 'siteIcon', key }, [port2]); }
                catch { finish(null); }
            });
            if (result) return result.icon;
        }
    } catch (error) { console.warn('Icon worker unavailable', error.name); }
    return fetchSiteIcon(key);
}

function schedule(key, urgent = false) {
    const existing = jobs.get(key);
    if (existing) {
        if (urgent) existing.promote();
        return existing.promise;
    }
    const job = backgroundPool.submit('icons', () =>
        cachedIcon(key, () => fetchInWorker(key), undefined, undefined, { waitForRefresh: true }), { urgent, failed: src => !src });
    job.promise = job.promise.finally(() => jobs.delete(key));
    jobs.set(key, job);
    return job.promise;
}

async function scan(size, maintenance) {
    const [tree, fresh] = await Promise.all([chrome.bookmarks.getTree(), freshKeys()]);
    const keys = bookmarkIconKeys(tree, size);
    const hosts = new Set([...keys].map(key => key.slice(key.indexOf(':') + 1)));
    for (const key of fresh) keys.delete(key);
    const tasks = [...keys].map(key => schedule(key).then(() => undefined));
    if (!maintenance) return tasks;
    await chrome.alarms.create('icon-refresh', { delayInMinutes: 5 });
    const { quoteItems = [] } = await readSettings();
    const protectedHosts = new Set();
    for (const item of [...Object.values(presets), ...quoteItems]) {
        if (item.home && URL.canParse(item.home)) protectedHosts.add(new URL(item.home).hostname);
    }
    await Promise.allSettled(tasks);
    const next = await iconSchedule(hosts, size, Date.now(), protectedHosts);
    await chrome.alarms.create('icon-refresh', { when: Math.max(Date.now() + 60000, next) });
    return tasks;
}

export async function warmBookmarks(size) {
    const maintenance = !size;
    if (!size) {
        if (!(await chrome.windows.getAll({ windowTypes: ['normal'] })).length) return;
        size = (await chrome.storage.session.get('bookmarkIconSize')).bookmarkIconSize;
    }
    if (![32, 64, 128, 256].includes(size)) return;
    const id = size + ':' + maintenance;
    if (!scans.has(id)) {
        scans.set(id, scan(size, maintenance).finally(() => scans.delete(id)));
    }
    await Promise.all(await scans.get(id));
}

export async function handleIconRequest({ type, size, key, refresh }) {
    if (type === 'warmIcons') {
        if (![32, 64, 128, 256].includes(size)) return;
        await chrome.storage.session.set({ bookmarkIconSize: size });
        if (!await chrome.alarms.get('icon-refresh')) await chrome.alarms.create('icon-refresh', { delayInMinutes: 5 });
        await warmBookmarks(size);
        return;
    }
    if (typeof key !== 'string' || !/^(32|64|128|256):[a-z0-9._:\[\]-]+$/i.test(key)) return null;
    const src = await schedule(key, !refresh);
    return refresh ? null : src;
}
