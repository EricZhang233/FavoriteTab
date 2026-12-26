import './test-db.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { snapshot, writeSettings } from '../shared/database.js';
import { cachedIcon, iconStats } from '../icons/icon-cache.js';
import { recordShown } from '../quotes/quote-recent.js';
import { quoteQueue } from '../quotes/quote-queue.js';
import { defaultQuotes } from '../quotes/hitokoto.js';
import { enqueueWallpaper, wallpaperCount } from '../personalization/wallpaper-queue.js';
import { readWallpaper, saveWallpaper } from '../personalization/wallpapers.js';

test('cache resets delete only the target store and restart after ten seconds', async t => {
    const event = () => {
        const listeners = new Set();
        return {
            addListener(fn) { listeners.add(fn); },
            emit(...args) { for (const fn of listeners) fn(...args); },
        };
    };
    const onMessage = event(), onChanged = event(), onAlarm = event();
    const values = {};
    globalThis.chrome = {
        action: { onClicked: event() },
        storage: { onChanged, session: {
            async get() { return { ...values }; },
            async set(patch) {
                Object.assign(values, patch);
                onChanged.emit(Object.fromEntries(Object.entries(patch).map(([k, newValue]) => [k, { newValue }])), 'session');
            },
        } },
        windows: { onCreated: event(), onRemoved: event(), getAll: async () => [{}] },
        runtime: { onMessage, onStartup: event(), onInstalled: event() },
        alarms: { onAlarm, clear: async () => {}, create: async () => {} },
    };
    t.after(() => { delete globalThis.chrome; delete navigator.onLine; });
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ hitokoto: 'new' }));
    await writeSettings({ userLang: 'en' });
    await recordShown({ text: 'seen' }, 'hitokoto');
    await quoteQueue(defaultQuotes, new AbortController().signal).append(defaultQuotes[0], { text: 'old' });
    await cachedIcon('32:a.example', async () => ({ src: 'abc', provider: 'www.google.com' }));
    await cachedIcon('64:b.example', async () => null);
    const image = { blob: new Blob(['current']), width: 10, height: 10, api: 'https://example.org/wallpaper' };
    await saveWallpaper('page', image);
    await enqueueWallpaper('page', await readWallpaper('page'), { blob: new Blob(['queued']), width: 10, height: 10 });
    assert.equal(await wallpaperCount('page'), 1);
    const stats = await iconStats();
    assert.deepEqual([stats.valid, stats.negative, stats.bytes], [1, 1, 3]);
    assert.equal(stats.entries[1].provider, 'www.google.com');
    assert.equal((await iconStats(Date.now() + 301000)).expired, 1);
    await import('../background/worker.js');
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: Date.now() });
    const reset = key => new Promise(resolve => onMessage.emit({ type: 'resetCache', key }, {}, resolve));
    const start = Date.now();
    const quotes = reset('queue');
    for (let i = 0; !values['cacheReset:queue'] && i < 100; i++) await wait(5);
    assert.equal(values['cacheReset:queue'].resumeAt, start + 10000);
    assert.equal(values['cacheReset:icons'], undefined);
    assert.equal((await iconStats()).count, 2);
    t.mock.timers.tick(3000);
    const icons = reset('icons');
    for (let i = 0; !values['cacheReset:icons'] && i < 100; i++) await wait(5);
    const wallpapers = reset('wallpapers');
    for (let i = 0; !values['cacheReset:wallpapers'] && i < 100; i++) await wait(5);
    assert.equal(values['cacheReset:icons'].resumeAt, start + 13000);
    assert.equal(values['cacheReset:wallpapers'].resumeAt, start + 13000);
    assert.equal(values['cacheReset:queue'].resumeAt, start + 10000);
    onAlarm.emit({ name: 'quote-refill' });
    onMessage.emit({ type: 'refillQuotes' });
    t.mock.timers.tick(6999);
    const state = await snapshot();
    assert.equal(state.userLang, 'en');
    assert.equal(state.quoteRecent[0].text, 'seen');
    assert.equal(state.quoteQueue.length, 0);
    assert.equal((await iconStats()).count, 0);
    assert.equal(await wallpaperCount('page'), 0);
    assert.ok((await readWallpaper('page')).blob);
    assert.equal(fetch.mock.callCount(), 0);
    t.mock.timers.tick(1);
    assert.deepEqual(await quotes, { removed: 1 });
    assert.equal(values['cacheReset:queue'], null);
    assert.equal(values['cacheReset:icons'].resumeAt - Date.now(), 3000);
    for (let i = 0; !(await snapshot()).quoteQueue.length && i < 100; i++) await wait(5);
    assert.equal((await snapshot()).quoteQueue[0].quote.text, 'new');
    const windows = chrome.windows.getAll;
    chrome.windows.getAll = async () => [];
    t.mock.timers.tick(2999);
    assert.equal(values.iconCacheResume, undefined);
    t.mock.timers.tick(1);
    assert.deepEqual(await icons, { removed: 2 });
    assert.deepEqual(await wallpapers, { removed: 1 });
    assert.equal(values['cacheReset:icons'], null);
    assert.equal(values['cacheReset:wallpapers'], null);
    assert.ok(values.iconCacheResume);
    chrome.windows.getAll = windows;
    await writeSettings({ hitokotoSource: 'off' });
    await wait(20);
});
