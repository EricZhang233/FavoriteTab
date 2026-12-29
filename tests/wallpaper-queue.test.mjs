import test from 'node:test';
import assert from 'node:assert/strict';
import { resetDatabase } from './test-db.mjs';
import { transaction, result } from '../shared/database.js';
import { clearWallpaperQueues, enqueueWallpaper, takeWallpaper, wallpaperCount, wallpaperEntries, wallpaperSnapshot, wallpaperPreview } from '../personalization/wallpaper-queue.js';
import { readWallpaper, saveWallpaper } from '../personalization/wallpapers.js';
import { startWallpaperRefill, wallpaperPlan } from '../personalization/wallpaper-refill.js';

const photo = n => ({ blob: new Blob([String(n)]), width: 2000, height: 1400, faces: [{ y: n }] });
const config = { ...photo('current'), api: 'https://example.org/gallery', zoom: 1.5, x: .4, autoFocus: true };

test('missing, malformed and undecodable entries are discarded before committing a wallpaper', async () => {
    await resetDatabase();
    await saveWallpaper('minimal', config);
    const current = await readWallpaper('minimal');
    for (let n = 1; n <= 4; n++) await enqueueWallpaper('minimal', current, photo(n));
    const [missing, damaged] = await wallpaperEntries('minimal');
    await transaction(['settings'], 'readwrite', async store => {
        store.delete(['wallpaper', 'minimal', missing.hash]);
        store.put({ ...photo(2), width: 0 }, ['wallpaper', 'minimal', damaged.hash]);
    });
    const reject = () => { throw new DOMException('Invalid image', 'EncodingError'); };
    const next = await takeWallpaper('minimal', current.id, 'test', async blob => {
        if (await blob.text() === '3') reject();
    });
    assert.equal(await next.blob.text(), '4');
    assert.equal(await wallpaperCount('minimal'), 0);
    await enqueueWallpaper('minimal', next, photo(5));
    assert.equal(await takeWallpaper('minimal', next.id, 'test', reject), null);
    assert.equal((await readWallpaper('minimal')).id, next.id);
    assert.equal(await wallpaperCount('minimal'), 0);
});

test('a framing revision retires queued analyses and late workers but retains the original photo', async () => {
    await resetDatabase();
    await saveWallpaper('header', config);
    const old = await readWallpaper('header');
    await enqueueWallpaper('header', old, photo(1));
    await transaction(['settings'], 'readwrite', async store => {
        const image = await result(store.get('wallpaper:header'));
        delete image.framingVersion;
        store.put(image, 'wallpaper:header');
    });
    const display = await readWallpaper('header', true);
    assert.equal(display.pendingFraming, true);
    assert.equal(display.id, old.id);
    const fresh = await readWallpaper('header');
    assert.equal(await fresh.blob.text(), 'current');
    assert.equal(fresh.framingVersion, old.framingVersion);
    assert.notEqual(fresh.queueId, old.queueId);
    assert.equal(await wallpaperCount('header'), 0);
    assert.equal(await enqueueWallpaper('header', old, photo(2)), false);
    assert.equal(await enqueueWallpaper('header', fresh, photo(2)), true);
    assert.equal((await readWallpaper('header')).queueId, fresh.queueId);
});

test('wallpaper FIFO retains 20 distinct photos, rejects the current image and takes atomically', async () => {
    await resetDatabase();
    await saveWallpaper('header', config);
    const image = await readWallpaper('header');
    assert.equal(await takeWallpaper('header', image.id), null);
    assert.equal(await enqueueWallpaper('header', image, config), false);
    for (let i = 0; i < 20; i++) assert.equal(await enqueueWallpaper('header', image, photo(i)), true);
    assert.equal(await enqueueWallpaper('header', image, photo(20)), false);
    const pair = await Promise.all([takeWallpaper('header', image.id), takeWallpaper('header', image.id)]);
    assert.equal(pair.filter(Boolean).length, 1);
    assert.equal(await wallpaperCount('header'), 19);
    assert.equal(await enqueueWallpaper('header', image, photo(5)), false);
    const first = await readWallpaper('header');
    assert.equal(await first.blob.text(), '0');
    assert.equal(first.zoom, 1.5);
    assert.equal(first.x, .4);
    const second = await takeWallpaper('header', first.id);
    assert.equal(await second.blob.text(), '1');
    assert.deepEqual(second.faces, [{ y: 1 }]);
});

test('foreground mask travels with its own queued image and stays out of diagnostics', async () => {
    await resetDatabase();
    await saveWallpaper('minimal', config);
    const current = await readWallpaper('minimal');
    const mask = new Uint8Array(4096).fill(77);
    await enqueueWallpaper('minimal', current, { ...photo(1), mask, segmentMs: 1180 });
    await enqueueWallpaper('minimal', current, photo(2));
    const [first] = await wallpaperEntries('minimal');
    assert.equal(first.maskBytes, 4096);
    assert.equal(first.segmentMs, 1180);
    assert.equal('mask' in first, false);
    const image = await takeWallpaper('minimal', current.id);
    assert.deepEqual(image.mask, mask);
    assert.equal((await takeWallpaper('minimal', image.id)).mask, undefined);
});

test('wallpaper diagnostics expose ordered image metadata without reading image blobs', async () => {
    await resetDatabase();
    await saveWallpaper('header', config);
    const image = await readWallpaper('header');
    await enqueueWallpaper('header', image, photo(1));
    await enqueueWallpaper('header', image, photo(2));
    const entries = await wallpaperEntries('header');
    assert.equal(entries.length, 2);
    assert.deepEqual(entries.map(({ width, height, bytes, faces }) => [width, height, bytes, faces]), [
        [2000, 1400, 1, 1], [2000, 1400, 1, 1],
    ]);
    assert.ok(entries.every(entry => /^[a-f0-9]{64}$/.test(entry.hash)));
    assert.ok(entries.every(entry => !Object.hasOwn(entry, 'blob')));
});

test('wallpaper details expose metadata and previews without advancing the queue or returning a replaced photo', async () => {
    await resetDatabase();
    await saveWallpaper('header', config);
    const image = await readWallpaper('header');
    await enqueueWallpaper('header', image, photo(1));
    await enqueueWallpaper('header', image, { ...photo(2), faces: [] });
    const { current, entries } = await wallpaperSnapshot('header');
    assert.equal(current.api, config.api);
    assert.equal('blob' in current, false);
    assert.equal(entries[0].candidates[0].y, 1);
    assert.ok(entries[0].queuedAt > 0);
    assert.deepEqual(entries[1].candidates, []);
    assert.equal(await (await wallpaperPreview('header', current)).text(), 'current');
    assert.equal(await (await wallpaperPreview('header', entries[0])).text(), '1');
    assert.equal(await wallpaperCount('header'), 2);
    await takeWallpaper('header', current.id);
    assert.equal(await wallpaperPreview('header', current), undefined);
    assert.equal(await wallpaperPreview('header', entries[0]), undefined);
    await clearWallpaperQueues(['header']);
    assert.equal(await wallpaperPreview('header', entries[1]), undefined);
});

test('clearing wallpaper queues removes only queued images for the selected slots', async () => {
    await resetDatabase();
    for (const slot of ['header', 'page', 'minimal']) {
        await saveWallpaper(slot, config);
        await enqueueWallpaper(slot, await readWallpaper(slot), photo(slot));
    }
    assert.equal(await clearWallpaperQueues(['header', 'page']), 2);
    assert.equal(await wallpaperCount('header'), 0);
    assert.equal(await wallpaperCount('page'), 0);
    assert.equal(await wallpaperCount('minimal'), 1);
    assert.ok((await readWallpaper('header')).blob);
});

test('changing source invalidates only its own queue and prevents late arrivals', async () => {
    await resetDatabase();
    for (const slot of ['page', 'minimal']) {
        await saveWallpaper(slot, config);
        await enqueueWallpaper(slot, await readWallpaper(slot), photo(1));
    }
    const old = await readWallpaper('page');
    await saveWallpaper('page', { ...old, minutes: 30, zoom: 2 });
    assert.equal(await wallpaperCount('page'), 1);
    await saveWallpaper('page', { ...old, api: 'https://example.org/other' });
    await saveWallpaper('page', config);
    assert.equal(await enqueueWallpaper('page', old, photo(2)), false);
    assert.equal(await wallpaperCount('page'), 0);
    assert.equal(await wallpaperCount('minimal'), 1);
    await saveWallpaper('minimal', null);
    assert.equal(await wallpaperCount('minimal'), 0);
});

test('wallpaper demand follows stock independently of CPU capacity', () => {
    assert.deepEqual(wallpaperPlan(4), { missing: 16, delay: 1500 });
    assert.deepEqual(wallpaperPlan(5), { missing: 15, delay: 5000 });
    assert.deepEqual(wallpaperPlan(14), { missing: 6, delay: 15000 });
    assert.equal(wallpaperPlan(20).missing, 0);
});

test('background fills only active slots, consumes offline and stops without normal windows', async t => {
    await resetDatabase();
    await saveWallpaper('page', { ...config, autoFocus: false });
    await saveWallpaper('minimal', config);
    const event = () => ({ addListener(fn) { this.emit = fn; } });
    let windows = [{}], requests = 0;
    const alarms = new Set();
    globalThis.chrome = {
        runtime: { onInstalled: event(), onStartup: event() },
        windows: { onCreated: event(), onRemoved: event(), getAll: async () => windows },
        alarms: { onAlarm: event(), create: async key => alarms.add(key), clear: async key => alarms.delete(key) },
        storage: { onChanged: event(), session: { set: async () => {} } },
    };
    Object.defineProperty(navigator, 'hardwareConcurrency', { configurable: true, value: 8 });
    globalThis.createImageBitmap = async blob => ({ blob, width: 10, height: 10, close() {} });
    globalThis.OffscreenCanvas = class {
        getContext() { return { drawImage: image => { this.blob = image.blob; } }; }
        async convertToBlob() { return this.blob; }
    };
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    t.after(() => {
        delete globalThis.chrome;
        delete globalThis.createImageBitmap;
        delete globalThis.OffscreenCanvas;
        delete navigator.onLine;
        delete navigator.hardwareConcurrency;
    });
    let active = 0, peak = 0;
    t.mock.method(globalThis, 'fetch', async () => {
        const id = ++requests;
        peak = Math.max(peak, ++active);
        await new Promise(resolve => setTimeout(resolve, id === 1 ? 20 : 1));
        active--;
        return new Response(photo(id).blob);
    });
    const delays = [];
    startWallpaperRefill(async (_, delay) => { delays.push(delay); });
    await chrome.runtime.onStartup.emit();
    for (let i = 0; i < 100 && await wallpaperCount('page') < 20; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(await wallpaperCount('page'), 20);
    assert.equal(await wallpaperCount('minimal'), 0);
    assert.ok(delays.every(delay => [1500, 5000, 15000].includes(delay)));
    Object.defineProperty(navigator, 'onLine', { value: false });
    const next = await takeWallpaper('page', (await readWallpaper('page')).id);
    if (peak > 1) assert.notEqual(await next.blob.text(), '1');
    windows = [];
    await chrome.windows.onRemoved.emit();
    assert.equal(alarms.size, 0);
    assert.equal(requests, 20);
    assert.equal(peak, Math.min(20, (await import('../background/task-pool.js')).backgroundPool.state().limit));
});
