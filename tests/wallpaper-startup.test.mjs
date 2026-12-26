import test from 'node:test';
import assert from 'node:assert/strict';
import { resetDatabase } from './test-db.mjs';
import { saveWallpaper, readWallpaper } from '../personalization/wallpapers.js';
import { enqueueWallpaper, wallpaperCount, takeWallpaper } from '../personalization/wallpaper-queue.js';

test('startup decodes header and page concurrently, waits for both and ignores its own dequeue notification', async t => {
    await resetDatabase();
    const photo = text => ({ blob: new Blob([text]), width: 800, height: 600, x: .5, y: .5, zoom: 1 });
    await saveWallpaper('header', { ...photo('old'), api: 'https://example.org/gallery', autoFocus: true });
    await saveWallpaper('page', photo('page'));
    const source = await readWallpaper('header');
    for (const name of ['first', 'second']) await enqueueWallpaper('header', source, {
        ...photo(name), scene: new Uint8Array(3072), faces: [{ x: .5, y: .3, angle: 90, votes: 8, h: .12 }],
    });
    const listeners = [], decoders = [], images = [];
    const host = () => ({
        classList: { add() {}, remove() {}, toggle() {} },
        clientWidth: 800, clientHeight: 120,
        setAttribute() {}, prepend() {}, replaceChildren() {}, remove() {},
    });
    const card = host();
    const mocks = {
        innerWidth: 800, innerHeight: 600,
        document: { body: host(), getElementById: () => card, createElement: host, addEventListener() {} },
        ResizeObserver: class { observe() {} },
        Image: class {
            style = {};
            constructor() { images.push(this); }
            decode() { return new Promise(resolve => decoders.push(resolve)); }
        },
        chrome: { storage: {
            onChanged: { addListener: fn => listeners.push(fn) },
            session: { set: async changes => {
                for (const [key, newValue] of Object.entries(changes)) {
                    for (const listener of listeners) listener({ [key]: { newValue } }, 'session');
                }
            } },
        } },
    };
    Object.assign(globalThis, mocks);
    t.after(() => { for (const key of Object.keys(mocks)) delete globalThis[key]; });
    const { displayWallpapers } = await import('../personalization/wallpaper-view.js');
    let done = false;
    const layout = Promise.withResolvers();
    const ready = displayWallpapers(false, layout.promise).then(() => { done = true; });
    for (let n = 0; n < 100 && decoders.length < 2; n++) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(decoders.length, 2);
    decoders[0]();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(done, false);
    decoders[1]();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(done, false);
    assert.equal(images.filter(img => img.style.objectPosition).length, 1);
    card.clientHeight = 220;
    layout.resolve();
    await ready;
    assert.equal(await wallpaperCount('header'), 1);
    assert.equal(await (await readWallpaper('header')).blob.text(), 'first');
    const positions = images.map(img => img.style.objectPosition);
    assert.ok(positions.some(point => Math.abs(parseFloat(point.split(' ')[1]) - 100 * (180 - 110) / (600 - 220)) < .001));
    await takeWallpaper('header', (await readWallpaper('header')).id, 'another-tab');
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(images.map(img => img.style.objectPosition), positions);
});
