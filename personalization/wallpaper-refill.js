import { readSettings, pulse } from '../shared/database.js';
import { analyzePortraits } from './anime-faces.js';
import { fetchWallpaper, prepareWallpaper, readWallpaper, slots } from './wallpapers.js';
import { clearWallpaperQueues, enqueueWallpaper, wallpaperLimit, wallpaperCount } from './wallpaper-queue.js';
import { refillDelay } from '../quotes/source-health.js';

export function startWallpaperRefill(pause) {
    const jobs = new Map();
    const alarm = 'wallpaper-refill';
    let revision = 0, suspended = false;
    async function fill(slot, image, signal) {
        let misses = 0;
        while (!signal.aborted && navigator.onLine !== false) {
            const count = await wallpaperCount(slot);
            if (signal.aborted || count >= wallpaperLimit) return;
            const started = Date.now();
            let state, errorName, phase = 'fetch';
            const timing = {};
            try {
                const blob = await fetchWallpaper(image.api, AbortSignal.any([signal, AbortSignal.timeout(20000)]));
                timing.fetch = Date.now() - started;
                phase = 'prepare';
                const fresh = await prepareWallpaper(blob);
                timing.prepare = Date.now() - started - timing.fetch;
                if (signal.aborted) return;
                if (slot !== 'page' && image.autoFocus !== false) {
                    phase = 'detect';
                    const start = Date.now();
                    Object.assign(fresh, await analyzePortraits(fresh.blob));
                    timing.detect = Date.now() - start;
                }
                if (signal.aborted) return;
                phase = 'enqueue';
                state = await enqueueWallpaper(slot, image, fresh) ? 'added' : 'duplicate';
            } catch (error) {
                if (signal.aborted) return;
                state = 'error';
                errorName = error.name;
            }
            const size = await wallpaperCount(slot);
            misses = state === 'added' ? 0 : misses + 1;
            await pulse('wallpaperStats:' + slot, { state, duration: Date.now() - started, time: Date.now(),
                queueId: image.queueId, phase, errorName, timing, misses });
            if (signal.aborted || size >= wallpaperLimit) return;
            if (misses >= 3) return;
            await pause(signal, refillDelay(size * 100 / wallpaperLimit));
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
            job.done = fill(slot, image, job.controller.signal).catch(() => console.warn('Wallpaper refill failed', slot))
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
