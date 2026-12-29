import { readSettings, pulse } from '../shared/database.js';
import { backgroundPool } from '../background/task-pool.js';
import { analyzeInWorker } from './analysis-client.js';
import { fetchWallpaper, prepareWallpaper, readWallpaper, slots } from './wallpapers.js';
import { clearWallpaperQueues, enqueueWallpaper, wallpaperLimit, wallpaperCount } from './wallpaper-queue.js';

export function wallpaperPlan(count) {
    return { missing: Math.max(0, wallpaperLimit - count), delay: count < 5 ? 1500 : count < 14 ? 5000 : 15000 };
}

async function prepare(slot, image, signal) {
    const started = Date.now(), timing = {};
    let phase = 'fetch';
    try {
        const blob = await fetchWallpaper(image.api, AbortSignal.any([signal, AbortSignal.timeout(20000)]));
        timing.fetch = Date.now() - started;
        signal.throwIfAborted();
        phase = 'prepare';
        const fresh = await prepareWallpaper(blob);
        timing.prepare = Date.now() - started - timing.fetch;
        signal.throwIfAborted();
        if (slot !== 'page' && image.autoFocus !== false) {
            phase = 'detect';
            const start = Date.now();
            Object.assign(fresh, await analyzeInWorker(fresh.blob, signal));
            timing.detect = Date.now() - start;
        }
        return { fresh, timing, started, phase: 'enqueue' };
    } catch (error) {
        return { timing, started, phase, errorName: error.name };
    }
}

export function startWallpaperRefill(pause) {
    const jobs = new Map();
    const alarm = 'wallpaper-refill';
    let revision = 0, suspended = false;
    async function fill(slot, image, controller) {
        const { signal } = controller;
        let misses = 0;
        const pending = new Set();
        async function produce() {
            const concurrency = backgroundPool.state().lanes.find(lane => lane.name === 'wallpapers').running;
            const { fresh, started, timing, phase, errorName } = await prepare(slot, image, signal);
            if (signal.aborted) return;
            const state = !fresh ? 'error' : await enqueueWallpaper(slot, image, fresh) ? 'added' : 'duplicate';
            if (signal.aborted) return;
            misses = state === 'added' ? 0 : misses + 1;
            if (misses >= 3) controller.abort();
            await pulse('wallpaperStats:' + slot, { state, duration: Date.now() - started, time: Date.now(),
                queueId: image.queueId, phase, errorName, timing, misses, concurrency });
            return state;
        }
        try {
            while (!signal.aborted && navigator.onLine !== false) {
                const reserved = pending.size;
                const { missing, delay } = wallpaperPlan(await wallpaperCount(slot));
                if (signal.aborted || !missing) break;
                const demand = backgroundPool.demand(missing - reserved);
                for (let i = 0; i < demand; i++) {
                    const job = backgroundPool.submit('wallpapers', produce, { signal, failed: state => state === 'error' }).promise
                        .catch(error => {
                            if (!signal.aborted) {
                                console.warn('Wallpaper enqueue failed', error.name);
                                controller.abort();
                            }
                        })
                        .finally(() => pending.delete(job));
                    pending.add(job);
                }
                if (pending.size) await Promise.race(pending);
                if (!signal.aborted && await wallpaperCount(slot) < wallpaperLimit) await pause(signal, delay);
            }
        } finally {
            controller.abort();
            await Promise.allSettled(pending);
        }
    }
    async function sync() {
        if (suspended) return;
        const turn = ++revision;
        const windows = await chrome.windows.getAll({ windowTypes: ['normal'] });
        const targets = new Map();
        if (windows.length) {
            const { minimalMode } = await readSettings();
            const slot = minimalMode ? 'minimal' : 'header';
            const image = await readWallpaper(slot);
            if (image?.api) targets.set(slot, image);
            if (!minimalMode && !image?.hydrogen) {
                const page = await readWallpaper('page');
                if (page?.api) targets.set('page', page);
            }
        }
        for (const slot of targets.keys()) if (await wallpaperCount(slot) >= wallpaperLimit) targets.delete(slot);
        if (turn !== revision) return;
        for (const [slot, job] of jobs) {
            if (targets.has(slot) && job.id === targets.get(slot).queueId) continue;
            job.controller.abort();
            jobs.delete(slot);
        }
        if (!targets.size) return chrome.alarms.clear(alarm);
        await chrome.alarms.create(alarm, { delayInMinutes: 1 });
        if (turn !== revision) return;
        for (const [slot, image] of targets) {
            if (jobs.has(slot)) continue;
            const job = { id: image.queueId, controller: new AbortController(), done: null };
            jobs.set(slot, job);
            job.done = fill(slot, image, job.controller).catch(() => console.warn('Wallpaper refill failed', slot))
                .finally(() => { if (jobs.get(slot) === job) jobs.delete(slot); });
        }
    }
    const wake = () => sync().catch(() => console.warn('Wallpaper scheduling failed'));
    async function clearCache() {
        suspended = true;
        revision++;
        const running = [...jobs.values()];
        for (const job of running) job.controller.abort();
        jobs.clear();
        await Promise.all(running.map(job => job.done));
        return clearWallpaperQueues(slots);
    }
    function resume() {
        suspended = false;
        wake();
    }
    for (const event of [chrome.runtime.onInstalled, chrome.runtime.onStartup, chrome.windows.onCreated, chrome.windows.onRemoved]) event.addListener(wake);
    chrome.alarms.onAlarm.addListener(event => { if (event.name === alarm) wake(); });
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'session') return;
        if (changes.wallpaperChanged || changes.wallpaperDemand || changes.settingsChanged?.newValue?.keys?.includes('minimalMode')) wake();
    });
    return { clearCache, resume };
}
