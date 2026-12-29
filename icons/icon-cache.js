import { transaction, result, pulse } from '../shared/database.js';
const lifetime = 24 * 60 * 60 * 1000;
const retry = 5 * 60 * 1000;
const pending = new Map();
const refreshing = new Map();
let counters = {}, timer;

function track(key) {
    const session = globalThis.chrome?.storage?.session;
    if (!session || !navigator.locks) return;
    counters[key] = (counters[key] ?? 0) + 1;
    timer ??= setTimeout(() => {
        timer = undefined;
        const batch = counters;
        counters = {};
        navigator.locks.request('iconMetrics', async () => {
            const { iconMetrics = {} } = await session.get('iconMetrics');
            for (const [name, count] of Object.entries(batch)) iconMetrics[name] = (iconMetrics[name] ?? 0) + count;
            await session.set({ iconMetrics });
        }).catch(error => console.warn('iconMetrics', error));
    }, 250);
}

export async function iconSchedule(hosts, size, now = Date.now(), protectedHosts = new Set()) {
    return transaction(['icons'], 'readwrite', icons => new Promise((resolve, reject) => {
        const request = icons.index('expires').openKeyCursor();
        let next = now + lifetime;
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) return resolve(next);
            const key = cursor.primaryKey;
            const host = key.slice(key.indexOf(':') + 1);
            if (!hosts.has(host)) {
                if (!protectedHosts.has(host) && cursor.key <= now) icons.delete(key);
            } else if (key.startsWith(size + ':')) next = Math.min(next, cursor.key);
            cursor.continue();
        };
    }));
}

const disk = {
    read: key => transaction(['icons'], 'readonly', icons => result(icons.get(key))),
    write: entry => transaction(['icons'], 'readwrite', icons => result(icons.put(entry))),
};

export async function readIcon(key) {
    const hit = await disk.read(key).catch(() => null);
    if (hit?.src || hit?.expires > Date.now()) track(hit.src ? 'hits' : 'negativeHits');
    return hit;
}

export function freshKeys() {
    return transaction(['icons'], 'readonly', store =>
        result(store.index('expires').getAllKeys(IDBKeyRange.lowerBound(Date.now(), true))));
}

function locked(key, storage, run) {
    return globalThis.navigator?.locks && storage === disk
        ? navigator.locks.request('icons:cache', { mode: 'shared' }, () => navigator.locks.request('icon:' + key, run))
        : run();
}

export function refreshIcon(key, fetchIcon, storage = disk, now = Date.now) {
    if (!refreshing.has(key)) {
        const task = locked(key, storage, async () => {
            const hit = await storage.read(key);
            if (!hit?.src || hit.expires > now()) return;
            let fetched;
            try { fetched = await fetchIcon(); } catch { fetched = null; }
            const src = typeof fetched === 'string' ? fetched : fetched?.src;
            const time = now();
            await storage.write(src
                ? { key, src, provider: fetched.provider, created: time, expires: time + lifetime }
                : { ...hit, expires: time + retry, retrying: true });
            track(src ? 'refreshes' : 'refreshErrors');
            if (storage === disk) await pulse('iconCacheChanged');
        }).finally(() => refreshing.delete(key));
        refreshing.set(key, task);
    }
    return refreshing.get(key);
}

async function lookup(key, fetchIcon, storage, now, waitForRefresh) {
    let available = true;
    const hit = await storage.read(key).catch(() => { available = false; });
    if (hit?.src || hit?.expires > now()) {
        track(hit.src ? 'hits' : 'negativeHits');
        if (hit.src && hit.expires <= now()) {
            const task = refreshIcon(key, fetchIcon, storage, now);
            if (waitForRefresh) await task;
            else task.catch(() => track('writeErrors'));
        }
        return hit.src;
    }
    return locked(key, storage, async () => {
        if (storage === disk && available) {
            const current = await storage.read(key).catch(() => null);
            if (current?.src || current?.expires > now()) return current.src;
        }
        track('misses');
        const fetched = await fetchIcon();
        const src = typeof fetched === 'string' ? fetched : fetched?.src || null;
        const created = now();
        if (src || available) await storage.write({
            key, src, provider: fetched?.provider, created, expires: created + (src ? lifetime : retry),
        }).catch(() => track('writeErrors'));
        return src;
    });
}

export function cachedIcon(key, fetchIcon, storage = disk, now = Date.now, { waitForRefresh = false } = {}) {
    if (!pending.has(key)) {
        pending.set(key, lookup(key, fetchIcon, storage, now, waitForRefresh).finally(() => pending.delete(key)));
    }
    return pending.get(key);
}

export async function clearIconCache(afterClear) {
    const clear = async () => {
        const removed = await transaction(['icons'], 'readwrite', async store => {
            const count = await result(store.count());
            await result(store.clear());
            if (await result(store.count())) throw Error('icons.clear');
            return count;
        });
        await pulse('iconCacheChanged');
        await afterClear?.(removed);
        return removed;
    };
    return globalThis.navigator?.locks ? navigator.locks.request('icons:cache', clear) : clear();
}

export async function iconStats(now = Date.now()) {
    const stats = { count: 0, expired: 0, valid: 0, negative: 0, bytes: 0, entries: [], lifetime, retry };
    await transaction(['icons'], 'readonly', store => new Promise((resolve, reject) => {
        const request = store.index('expires').openCursor();
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) return resolve();
            const { key, src, provider, created, expires } = cursor.value;
            const bytes = src?.length ?? 0;
            const state = expires <= now ? 'expired' : src ? 'valid' : 'negative';
            stats.count++;
            stats[state]++;
            stats.bytes += bytes;
            stats.entries.push({ key, provider, created: created ?? expires - (src ? lifetime : retry), expires, state, bytes });
            cursor.continue();
        };
    }));
    return stats;
}
