import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseCascade, detectFaces, selectFaces, selectConfirmedFaces } from '../personalization/anime-faces.js';
import { coverFrame, coverPath, focusY, position } from '../personalization/wallpapers.js';
import { photoFaces, sceneMap, scatteredDetections, lightFocus } from '../personalization/scene.js';
import { resetDatabase } from './test-db.mjs';
import { readWallpaper, readWallpaperApiDismissed, dismissWallpaperApi, restoreWallpaperApiDefault, saveWallpaper, removeWallpaper, nextRefresh, centered, frameSize, pan, fetchWallpaper } from '../personalization/wallpapers.js';
import { normalize } from '../shared/settings.js';
import { textColor } from '../personalization/header-contrast.js';

test('moving wallpaper retains ink near the threshold and switches on clear contrast', () => {
    for (const ink of ['black', 'white']) {
        assert.equal(textColor([117, 117, 117, 255], 0, 255, ink), ink);
        assert.equal(textColor([90, 90, 90, 255], 0, 255, ink), 'white');
        assert.equal(textColor([150, 150, 150, 255], 0, 255, ink), 'black');
    }
});
import { backupSettings, readBackup } from '../settings/settings-backup.js';

test('cascade retains the highest ranked window even when every window fails', () => {
    const model = parseCascade(readFileSync(new URL('../personalization/models/lbpcascade_animeface.xml', import.meta.url), 'utf8'));
    const pixels = new Uint8ClampedArray(32 * 32 * 4);
    assert.deepEqual(detectFaces(model, pixels, 32, 32), []);
    for (let i = 0; i < pixels.length; i += 4) pixels[i] = i % 128;
    const [candidate] = detectFaces(model, pixels, 32, 32);
    assert.equal(candidate.votes, 0);
    assert.ok(candidate.rank > 0 && candidate.rank < model.length);
    const better = { ...candidate, rank: candidate.rank + .01 };
    assert.deepEqual(selectFaces([candidate, better]), [better]);
    const weak = { ...candidate, votes: 2, rank: model.length };
    assert.deepEqual(selectFaces([weak, better, { ...weak, votes: 1 }]), [weak]);
});

test('cover to header keeps the image covering every intermediate crop across aspect changes', () => {
    const image = { width: 1920, height: 1080, x: .25, y: .7, zoom: 1 };
    const start = coverFrame(image, 960, 900);
    const end = coverFrame(image, 920, 120);
    assert.equal(start.left, -160);
    assert.equal(end.top, (120 - 517.5) * .7);
    for (let i = 0; i <= 100; i++) {
        const p = i / 100;
        const at = key => start[key] + (end[key] - start[key]) * p;
        assert.ok(at('left') <= 0 && at('top') <= 0);
        assert.ok(at('left') + at('width') >= 960 - 40 * p);
        assert.ok(at('top') + at('height') >= 900 - 780 * p);
    }
});

test('cover path follows the visible face through intermediate crops and respects manual framing', () => {
    const image = { width: 1000, height: 1000, x: .5, y: .8, zoom: 1, autoFocus: true,
        faces: [{ x: .5, y: .3, h: .1, votes: 6 }] };
    const path = coverPath(image, 1000, 1000, 960, 100);
    assert.deepEqual(path[0], coverFrame(image, 1000, 1000));
    assert.deepEqual(path.at(-1), coverFrame(image, 960, 100));
    assert.equal(Math.abs(path[1].top), 0);
    assert.ok(Math.abs(path[4].top + path[4].height * .293 - 140) < .01);
    const manual = coverPath({ ...image, manualY: true }, 1000, 1000, 960, 100);
    assert.equal(manual[1].top, (820 - manual[1].height) * image.y);
});

test('automatic framing fits nearby faces vertically and preserves manual framing', () => {
    const faces = [.2, .26, .8].map(y => ({ x: .4, y, h: .1, votes: 6 }));
    const image = { width: 1000, height: 500, x: .3, y: .6, zoom: 1.25, autoFocus: true, faces };
    const element = { style: {} };
    position(element, image, 1000, 100);
    assert.match(element.style.objectPosition, /^30% /);
    assert.equal(element.style.transform, 'scale(1.25)');
    const top = focusY(image, 1000, 100) * .84;
    assert.ok(top < .2 && top + .16 > .26);
    assert.equal(focusY({ ...image, manualY: true }, 1000, 100), .6);
    assert.equal(focusY({ ...image, faces: [] }, 1000, 100), .6);
});

test('sideways faces stay centered on the eye line when the actual card height changes', () => {
    for (const angle of [90, -90]) {
        const image = { ...centered, width: 2000, height: 1426, autoFocus: true,
            faces: [{ x: .316, y: .397, h: .302, votes: 19, angle }] };
        for (const height of [90, 121, 168, 240]) {
            const band = height / frameSize(image, 1170, height).height;
            const top = focusY(image, 1170, height) * (1 - band);
            assert.ok(Math.abs(top + band / 2 - .397) < .0001);
        }
    }
});

test('immersive card keeps a confirmed tilted portrait above a bright skyline', () => {
    const pixels = new Uint8ClampedArray(192 * 128 * 4).fill(255);
    pixels.fill(0, 0, 192 * 80 * 4);
    const face = { x: .382, y: .3485, w: .149, h: .236, votes: 2, confirmed: true, angle: -10, body: .369 };
    const image = { ...centered, width: 1089, height: 691, autoFocus: true,
        faces: [face], scene: sceneMap(pixels, 192, 128) };
    const card = coverPath(image, 1089, 691, 1049, 200).at(-1);
    for (const y of [196, 225]) {
        const eye = card.top + card.height * y / 691;
        assert.ok(eye > 50 && eye < 130);
    }
    face.confirmed = false;
    assert.ok(coverFrame(image, 1049, 200).top < card.top - 60);
});

test('scene framing follows a horizon over a weak false positive and preserves a flat image', () => {
    const pixels = new Uint8ClampedArray(192 * 128 * 4).fill(255);
    const image = { ...centered, width: 192, height: 128, y: .37, autoFocus: true,
        faces: [{ x: .5, y: .85, votes: 1, h: .07 }], scene: sceneMap(pixels, 192, 128) };
    assert.equal(focusY(image, 192, 24), .37);
    for (let i = 0; i < 192 * 40 * 4; i += 4) pixels[i] = pixels[i + 1] = 0;
    image.scene = sceneMap(pixels, 192, 128);
    const center = focusY(image, 192, 24) * 104 + 12;
    assert.ok(Math.abs(center - 40) < 4);
    assert.equal(focusY({ ...image, manualY: true }, 192, 24), .37);
    const bytes = readFileSync(new URL('../personalization/models/facefinder.bin', import.meta.url));
    assert.deepEqual(photoFaces(Uint8Array.from(bytes).buffer, pixels, 192, 128), []);
});

test('body contrast influences weak candidate ranking and preserves a matched pair', () => {
    const candidates = ys => ys.map(y => ({ votes: 3, h: .06, y }));
    assert.ok(scatteredDetections(candidates([.1, .3, .6, .9])));
    assert.equal(scatteredDetections(candidates([.3, .32, .31, .8])), false);
    const a = { votes: 2, body: .9, paired: true }, b = { votes: 2, body: .6, paired: true };
    assert.deepEqual(selectFaces([{ votes: 1, body: 0 }, b, a]), [a, b]);
    assert.deepEqual(selectFaces([{ votes: 2, body: .5 }, { votes: 2, body: .8 }]), [{ votes: 2, body: .8 }]);
});

test('foreground mask follows the visible subject without overriding a reliable group or manual positioning', () => {
    const mask = new Uint8Array(4096);
    for (let y = 39; y <= 55; y++) mask.fill(255, y * 64 + 20, y * 64 + 44);
    const image = { ...centered, width: 1000, height: 1000, autoFocus: true, mask };
    const center = focusY(image, 1000, 180) * .82 + .09;
    assert.ok(center > .61 && center < .85);
    const faces = [.33, .65].map(x => ({ x, y: .25, h: .15, paired: true, votes: 8 }));
    assert.ok(focusY({ ...image, faces }, 1000, 180) < .31);
    assert.equal(focusY({ ...image, manualY: true }, 1000, 180), .5);
    mask.fill(255);
    assert.equal(focusY(image, 1000, 180), .5);
    mask.fill(0);
    assert.equal(focusY(image, 1000, 180), .5);
});

test('joint framing favors a central group over a high scoring isolated photo detection', () => {
    const photo = { model: 'pico', x: .09, y: .82, h: .26, votes: 18, score: 65 };
    const group = [.36, .62].map((x, i) => ({ model: 'anime', x, y: .32 + .04 * i, h: .16, votes: 6, paired: true }));
    const image = { ...centered, width: 1600, height: 1000, autoFocus: true, lightY: .74 };
    for (const faces of [[photo, ...group], [...group, photo]]) {
        const center = focusY({ ...image, faces }, 1600, 200) * .8 + .1;
        assert.ok(center > .28 && center < .4);
    }
});

test('overlapping cross-model evidence supports one portrait against an unrelated highlight', () => {
    const photo = { model: 'pico', x: .5, y: .28, h: .15, votes: 2, score: 6 };
    const anime = { model: 'anime', x: .5, y: .29, h: .15, votes: 2 };
    const image = { ...centered, width: 1600, height: 1000, autoFocus: true, lightY: .72 };
    for (const faces of [[photo], [anime]]) assert.ok(focusY({ ...image, faces }, 1600, 200) > .6);
    const center = focusY({ ...image, faces: [photo, anime] }, 1600, 200) * .8 + .1;
    assert.ok(center > .25 && center < .31);
    assert.equal(photo.agreement, undefined);
});

test('localized backlight keeps opposing profiles in narrow cards when only edge props are detected', () => {
    const pixels = new Uint8ClampedArray(200 * 100 * 4);
    assert.equal(lightFocus(pixels, 200, 100), null);
    for (let y = 14; y < 66; y++) pixels.fill(255, (200 * y + 80) * 4, (200 * y + 120) * 4);
    const lightY = lightFocus(pixels, 200, 100);
    const image = { ...centered, width: 1920, height: 1080, autoFocus: true, lightY,
        faces: [{ x: .14, y: .4, votes: 13, h: .15 }, { x: .3, y: .68, votes: 4, h: .24 }] };
    for (const height of [120, 200]) {
        const frame = coverPath(image, 1089, 691, 1049, height).at(-1);
        for (const eye of [.30, .395]) {
            const y = frame.top + frame.height * eye;
            assert.ok(y > 20 && y < height - 20);
        }
    }
    pixels.fill(255);
    assert.equal(lightFocus(pixels, 200, 100), null);
});

test('a large weak torso detection does not push a staggered pair above the card', () => {
    const faces = [
        { x: .3415, y: .3031, w: .0894, h: .1586, votes: 5, paired: true, body: .285 },
        { x: .6321, y: .4589, w: .0849, h: .1507, votes: 3, paired: true, body: .093 },
        { x: .2256, y: .641, w: .2175, h: .386, votes: 3, body: 0 }
    ];
    const image = { ...centered, width: 1920, height: 1080, autoFocus: true, faces };
    const frame = coverPath(image, 1089, 691, 1049, 200).at(-1);
    for (const y of [.292, .32, .448]) {
        const eye = frame.top + frame.height * y;
        assert.ok(eye > 30 && eye < 170);
    }
});

test('a confirmed lower corner profile does not displace the central portrait in the card', () => {
    const profile = { x: .09, y: .65, w: .12, h: .21, votes: 22, confirmed: true, body: .66 };
    const subject = { x: .54, y: .21, w: .14, h: .245, votes: 7, body: .59 };
    const faces = selectConfirmedFaces([profile, subject]);
    assert.ok(faces.includes(subject));
    const image = { ...centered, width: 1228, height: 691, autoFocus: true, faces };
    for (const height of [120, 200, 240, 350]) {
        const frame = coverPath(image, 1089, 691, 1049, height).at(-1);
        const eye = frame.top + frame.height * .195;
        assert.ok(eye > height * .2 && eye < height * .7);
    }
});

test('mirrored profile outweighs paired corner lettering and sideways reflections', () => {
    const person = { x: .47, y: .326, h: .047, angle: 0, confirmed: true, votes: 5, body: .3 };
    const sign = { x: .12, y: .124, h: .068, angle: 0, confirmed: true, paired: true, votes: 4, body: .07 };
    const reflection = { x: .73, y: .46, h: .16, angle: -90, paired: true, votes: 5, body: .25 };
    const faces = selectConfirmedFaces([sign, { ...sign, x: .08, y: .06 }, reflection, person]);
    assert.deepEqual(faces, [person]);
    const image = { ...centered, width: 2008, height: 1080, autoFocus: true, faces };
    for (const width of [1000, 1170, 1880]) {
        const height = 121 * image.width / width;
        const top = focusY(image, width, 121) * (image.height - height);
        assert.ok(top < 320 && top + height > 380);
    }
});

test('global color mode defaults to system and round trips through backups', () => {
    assert.equal(normalize({}, 'zh').colorMode, 'system');
    assert.equal(normalize({ colorMode: 'invalid' }, 'zh').colorMode, 'system');
    for (const colorMode of ['dark', 'light', 'system']) {
        const text = backupSettings(normalize({ colorMode }, 'zh'));
        assert.equal(readBackup(text).local.colorMode, colorMode);
        assert.equal(readBackup(text.replace(/^  colorMode: .*$/m, '')).local.colorMode, 'system');
        assert.throws(() => readBackup(text.replace('colorMode: ' + colorMode, 'colorMode: invalid')));
    }
});

test('header contrast accounts for dimming and transparent pixels', () => {
    const bright = [255, 255, 255, 255];
    assert.equal(textColor(bright, 0, 255), 'black');
    assert.equal(textColor(bright, 70, 255), 'white');
    assert.equal(textColor([20, 20, 20, 255], 0, 255), 'white');
    assert.equal(textColor([0, 0, 0, 0], 0, 255), 'black');
    assert.equal(textColor([255, 255, 255, 0], 0, 42), 'white');
});

test('appearance backup preserves unshaded, automatic text with outline disabled', () => {
    const source = normalize({ headerDim: 0, headerInk: 'auto', headerOutline: false }, 'zh');
    const text = backupSettings(source);
    const { local } = readBackup(text);
    assert.equal(local.headerDim, 0);
    assert.equal(local.headerInk, 'auto');
    assert.equal(local.headerOutline, false);
    assert.throws(() => readBackup(text.replace('headerDim: 0', 'headerDim: 101')));
    const old = readBackup(text.replace(/^  header(?:Dim|Ink|Outline): .*$/gm, '')).local;
    assert.equal(old.headerDim, 40);
    assert.equal(old.headerInk, 'white');
    assert.equal(old.headerOutline, true);
});

test('minimal wallpaper preferences round trip independently of the header', () => {
    const prefs = normalize({ minimalMode: true, minimalInk: 'white', minimalOutline: false,
        headerDim: 80, headerInk: 'black', headerOutline: true }, 'zh');
    const text = backupSettings(prefs);
    const { local } = readBackup(text);
    assert.equal(local.minimalMode, true);
    assert.deepEqual([local.minimalInk, local.minimalOutline], ['white', false]);
    assert.deepEqual([local.headerDim, local.headerInk, local.headerOutline], [80, 'black', true]);
    assert.equal(readBackup(text.replace(/^  minimal.*\n/gm, '')).local.minimalMode, false);
    assert.throws(() => readBackup(text.replace('minimalInk: white', 'minimalInk: invalid')));
    assert.throws(() => readBackup(text.replace('minimalMode: true', 'minimalMode: 1')));
});

test('wallpapers persist separately and obsolete requests cannot replace or revive a saved picture', async () => {
    await resetDatabase();
    const blob = new Blob(['test'], { type: 'image/webp' });
    await saveWallpaper('header', { blob, hydrogen: true });
    await saveWallpaper('page', { blob, zoom: 2 });
    await saveWallpaper('minimal', { blob, zoom: 3, api: 'https://example.org/test', minutes: 30 });
    const minimal = await readWallpaper('minimal');
    assert.equal(minimal.zoom, 3);
    await saveWallpaper('minimal', null);
    assert.equal(await saveWallpaper('minimal', minimal, minimal.id), false);
    assert.equal(await readWallpaper('minimal'), undefined);
    assert.equal((await readWallpaper('header')).hydrogen, true);
    const old = await readWallpaper('header');
    assert.equal(await saveWallpaper('header', { blob }, null), false);
    assert.equal(await removeWallpaper('header', 'stale'), false);
    assert.equal(await old.blob.text(), 'test');
    await saveWallpaper('header', { blob, hydrogen: false });
    assert.equal(await saveWallpaper('header', old, old.id), false);
    assert.equal((await readWallpaper('header')).hydrogen, false);
    await saveWallpaper('header', null);
    assert.equal(await saveWallpaper('header', old, old.id), false);
    assert.equal(await readWallpaper('header'), undefined);
    assert.equal((await readWallpaper('page')).zoom, 2);
});

test('pending API persists separately from the displayed wallpaper until replaced or removed', async () => {
    const { savePendingApi, readPendingApi } = await import('../personalization/wallpapers.js');
    await resetDatabase();
    const photo = { blob: new Blob(['local']), width: 1, height: 1 };
    await saveWallpaper('header', photo);
    const api = 'https://example.org/wallpaper';
    await savePendingApi('header', api, 15);
    await assert.rejects(savePendingApi('header', 'http://example.org/'));
    assert.deepEqual(await readPendingApi('header'), { api, minutes: 15 });
    assert.equal(await readPendingApi('minimal'), undefined);
    assert.equal(await (await readWallpaper('header')).blob.text(), 'local');
    await saveWallpaper('header', photo, undefined, true);
    assert.equal(await readPendingApi('header'), undefined);
    await savePendingApi('header', api);
    await removeWallpaper('header');
    assert.equal(await readPendingApi('header'), undefined);
});

test('wallpaper default API dismissal is per slot and persists after removal', async () => {
    await resetDatabase();
    assert.equal(await readWallpaperApiDismissed('header'), false);
    assert.equal(await readWallpaperApiDismissed('page'), false);
    await dismissWallpaperApi('header');
    assert.equal(await readWallpaperApiDismissed('header'), true);
    assert.equal(await readWallpaperApiDismissed('page'), false);
    await restoreWallpaperApiDefault('header');
    assert.equal(await readWallpaperApiDismissed('header'), false);
    await saveWallpaper('page', { blob: new Blob(['local']), width: 1, height: 1 });
    await removeWallpaper('page');
    assert.equal(await readWallpaper('page'), undefined);
    assert.equal(await readWallpaperApiDismissed('page'), true);
});

test('default crop covers the entire quote card and drag cannot uncover edges', () => {
    const image = { ...centered, width: 800, height: 600 };
    assert.deepEqual(frameSize(image, 1200, 120), { width: 1200, height: 900 });
    assert.deepEqual(pan(image, 1200, 120, 999, 999), { x: .5, y: 0 });
    assert.deepEqual(pan({ ...image, zoom: 2 }, 1200, 120, -999, -999), { x: 1, y: 1 });
});

test('quote card height is independent of images and defaults to automatic', () => {
    assert.equal(normalize({}, 'zh').headerHeight, 0);
    assert.equal(normalize({ headerHeight: 240 }, 'zh').headerHeight, 240);
    assert.equal(normalize({ headerHeight: 999 }, 'zh').headerHeight, 0);
});

test('API refresh defaults to opening only, intervals survive reopen, files stay local', () => {
    const image = { api: 'https://example.org/', updated: 1000 };
    assert.equal(nextRefresh(image, true), 0);
    assert.equal(nextRefresh(image, false), null);
    assert.equal(nextRefresh({ ...image, minutes: 2 }, true, 61000), 60000);
    assert.equal(nextRefresh({ ...image, minutes: 2 }, false, 121000), 0);
    assert.equal(nextRefresh({ ...image, api: '' }, true), null);
});

test('each distinct wallpaper API gets an equal interval on every fetch', async t => {
    const list = ' https://a.example/pc \r\n\nhttps://b.example/pc\nhttps://A.example/pc#duplicate\nhttps://c.example/pc';
    let sample = 0;
    const calls = [];
    t.mock.method(Math, 'random', () => sample);
    t.mock.method(globalThis, 'fetch', async url => {
        calls.push(url);
        return new Response('photo', { headers: { 'Content-Type': 'image/png' } });
    });
    for (sample of [0, .3333, 1 / 3, .6666, 2 / 3, .9999]) await fetchWallpaper(list);
    await assert.rejects(fetchWallpaper(list + '\nhttp://invalid.example'), { line: 6 });
    assert.deepEqual(calls, [...'aabbcc'].map(id => 'https://' + id + '.example/pc'));
    await resetDatabase();
    const { savePendingApi, readPendingApi } = await import('../personalization/wallpapers.js');
    await savePendingApi('minimal', list, 10);
    assert.equal((await readPendingApi('minimal')).api, [...new Set(calls)].join('\n'));
});

test('wallpaper API accepts direct images and JSON without cookies or referrers', async t => {
    t.mock.method(globalThis, 'fetch', async (url, options) => {
        assert.equal(options.credentials, 'omit');
        assert.equal(options.referrerPolicy, 'no-referrer');
        if (url.endsWith('/api')) return Response.json({ data: { url: '/image' } });
        if (url.endsWith('/bad')) return Response.json({ url: 'file:///private' });
        return new Response('photo', { headers: { 'Content-Type': 'image/png' } });
    });
    for (const path of ['api', 'image']) assert.equal(await (await fetchWallpaper('https://example.org/' + path)).text(), 'photo');
    await assert.rejects(fetchWallpaper('https://example.org/bad'));
    await assert.rejects(fetchWallpaper('http://example.org/'));
});
