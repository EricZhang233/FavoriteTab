import { transaction, result, pulse } from '../shared/database.js';
const lifetime = 24 * 60 * 60 * 1000;
const retry = 5 * 60 * 1000;
const pending = new Map();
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

async function prune() {
    return transaction(['icons'], 'readwrite', async icons => {
        const keys = await result(icons.index('expires').getAllKeys(IDBKeyRange.upperBound(Date.now())));
        for (const key of keys) icons.delete(key);
    });
}

if (globalThis.indexedDB) prune().catch(error => console.warn('Icon cleanup failed', error));

const disk = {
    read: key => transaction(['icons'], 'readonly', icons => result(icons.get(key))),
    write: entry => transaction(['icons'], 'readwrite', icons => result(icons.put(entry))),
};

async function lookup(key, fetchIcon, storage, now) {
    let available = true;
    const hit = await storage.read(key).catch(() => { available = false; });
    if (hit?.expires > now()) {
        track(hit.src ? 'hits' : 'negativeHits');
        return hit.src;
    }
    track('misses');
    const fetched = await fetchIcon();
    const src = fetched?.src ?? fetched;
    const created = now();
    if (src || available) await storage.write({
        key, src, provider: fetched?.provider, created, expires: created + (src ? lifetime : retry),
    }).catch(() => track('writeErrors'));
    return src;
}

export function cachedIcon(key, fetchIcon, storage = disk, now = Date.now) {
    if (!pending.has(key)) {
        const run = () => lookup(key, fetchIcon, storage, now);
        const result = (globalThis.navigator?.locks && storage === disk
            ? navigator.locks.request('icons:cache', { mode: 'shared' }, () => navigator.locks.request('icon:' + key, run))
            : run()).finally(() => pending.delete(key));
        pending.set(key, result);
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
