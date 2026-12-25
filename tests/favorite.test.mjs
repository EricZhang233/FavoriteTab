import { resetDatabase } from './test-db.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { iconSize, isPlaceholder, iconSources, resolveRemote, loadIcon } from '../shared/icons.js';
import { visibleRoots, folderPath } from '../bookmarks/bookmarks.js';
import { normalize, observeSettings } from '../shared/settings.js';
import { produceQuote } from '../quotes/hitokoto.js';

async function loadQuote(...args) {
    return (await produceQuote(...args))?.quote ?? null;
}
import { messages } from '../settings/optionlang.js';

globalThis.chrome = { runtime: { getURL: path => 'chrome-extension://test' + path } };

test('remote providers receive only hostnames; internal URLs stay local', () => {
    const url = new URL('https://example.org/private?q=secret#part');
    const [google, favicone, local] = iconSources(url);
    assert.equal(new URL(local).searchParams.get('pageUrl'), url.href);
    assert.equal(google, 'https://www.google.com/s2/favicons?sz=32&domain=example.org');
    assert.equal(favicone, 'https://favicone.com/example.org?s=32');
    assert.equal(iconSources(new URL('edge://favorites/')).length, 1);
    assert.ok(!('faviconAPI' in normalize({ faviconAPI: 'google' }, 'en')));
});

test('Google globe or failure advances to Favicone, real icons survive', async () => {
    const load = async src => ({ src, data: [src === 'real' ? 1 : 0, 0, 0, 255] });
    assert.equal(await resolveRemote('default', 'sample', load), null);
    assert.equal(await resolveRemote('real', 'sample', load), 'real');
    assert.equal(await resolveRemote('missing', 'sample', async () => { throw Error(); }), null);
});

test('changes during initial read and preference deletion', async () => {
    let notify, state;
    chrome.storage = {
        onChanged: { addListener: callback => notify = callback },
        sync: { get: async defaults => {
            notify({ 'favoriteTab.openInNewTab': { newValue: true } }, 'sync');
            return defaults;
        } },
        local: { get: defaults => defaults },
    };
    await observeSettings(value => state = value);
    assert.equal(state.openInNewTab, true);
    notify({ 'favoriteTab.openInNewTab': {} }, 'sync');
    assert.equal(state.openInNewTab, false);
});

test('multiple bookmark bars, extra folders and legacy ordering', () => {
    const bar = { folderType: 'bookmarks-bar', children: [1] };
    const other = { folderType: 'other', children: [2] };
    assert.deepEqual(visibleRoots([{ children: [other, bar, bar] }]), [other, 1, 1]);
    assert.deepEqual(visibleRoots([{ children: [{ children: [1] }, {}] }]), [1, {}]);
});

test('quote fallback is bounded and duplicate attribution is removed', async t => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => ({ ok: false }));
    const signal = new AbortController().signal;
    assert.equal(await loadQuote(signal), null);
    assert.equal(fetch.mock.callCount(), 6);
    fetch.mock.mockImplementation(async () => Response.json({ hitokoto: 'A', from: 'B', from_who: 'B' }));
    assert.deepEqual(await loadQuote(signal), { text: 'A', source: 'B' });
});

test('manifest and localized settings reference existing resources', () => {
    const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
    const manifest = JSON.parse(read('manifest.json'));
    assert.ok(manifest.permissions.includes('favicon'));
    assert.deepEqual(manifest.host_permissions, ['<all_urls>']);
    assert.equal(manifest.optional_host_permissions, undefined);
    assert.ok(!manifest.options_page && !manifest.action?.default_popup);
    const tab = read(manifest.chrome_url_overrides.newtab);
    const options = read(manifest.options_ui.page);
    assert.ok(tab.includes('href="settings.html"'));
    assert.ok(!options.includes('bookmark-button'));
    assert.ok(!tab.includes('popovertarget'));
    for (const [, script] of (tab + options).matchAll(/<script type="module" src="([^"]+)"/g)) read(script);
    for (const locale of ['en', 'zh_CN']) JSON.parse(read('_locales/' + locale + '/messages.json'));
    for (const copy of Object.values(messages)) {
        for (const id of Object.keys(copy)) assert.ok(options.includes('id="' + id + '"'), id);
    }
});

test('remote placeholders and transparent images trigger fallback', () => {
    const sample = Uint8ClampedArray.of(0, 0, 0, 255, 255, 255, 255, 255);
    assert.ok(isPlaceholder(sample.slice(), sample));
    assert.ok(isPlaceholder(new Uint8ClampedArray(8), null));
    const custom = sample.slice();
    custom[0] = 255;
    assert.equal(isPlaceholder(custom, sample), false);
    assert.equal(isPlaceholder(custom, null), false);
});

test('failed providers return to Edge without restarting the chain', async () => {
    const url = new URL('https://example.org/');
    const [google, favicone, local] = iconSources(url);
    const image = { isConnected: true, naturalWidth: 0 };
    const calls = [];
    await loadIcon(image, url, { resolve: async src => { calls.push(src); return null; } });
    assert.deepEqual(calls, [google, favicone]);
    assert.equal(image.src, local);
    image.onerror();
    assert.equal(image.src, 'assets/icon.png');
    assert.equal(image.onerror, null);
});

test('Favicone folded sheet is discarded without a reference, marked sheet survives', async () => {
    const data = new Uint8ClampedArray(30 * 30 * 4).fill(255);
    function mark(x, y) {
        const i = (y * 30 + x) * 4;
        data.fill(70, i, i + 3);
    }
    for (let x = 7; x <= 23; x++) {
        mark(x, 24);
        if (x <= 18) mark(x, 5);
    }
    for (let y = 5; y <= 24; y++) {
        mark(7, y);
        if (y >= 10) mark(23, y);
        else {
            mark(18, y);
            mark(13 + y, y);
            mark(13 + y, 9);
        }
    }
    const src = 'https://favicone.com/example.org?s=64';
    const load = async (_, reference) => {
        if (reference) throw Error();
        return { data, src };
    };
    assert.equal(await resolveRemote(src, 'sheet', load), null);
    mark(15, 15);
    assert.equal(await resolveRemote(src, 'sheet', load), src);
});

test('folder path follows the active branch after a move and closes on deletion', () => {
    const leaf = { id: '3', children: [] };
    const sub = { id: '2', children: [leaf] };
    const first = { id: '1', children: [sub] };
    const second = { id: '4', children: [{ id: '5', url: 'https://example.org' }] };
    const roots = [first, second];
    assert.deepEqual(folderPath(roots, '3'), [first, sub, leaf]);
    first.children = [];
    second.children.push(sub);
    assert.deepEqual(folderPath(roots, '3'), [second, sub, leaf]);
    assert.deepEqual(folderPath(roots, '5'), []);
    sub.children = [];
    assert.deepEqual(folderPath(roots, '3'), []);
});

test('DPI selects the next sufficient icon size for every provider', () => {
    for (const [ratio, expected] of [[1,32], [1.25,64], [1.5,64], [2,64], [2.5,128], [4,128], [5,256]]) {
        const size = iconSize(30, ratio);
        assert.equal(size, expected);
        const sources = iconSources(new URL('https://example.org'), size);
        for (const [i, key] of ['sz', 's', 'size'].entries()) {
            assert.equal(new URL(sources[i]).searchParams.get(key), String(expected));
        }
    }
});

test('accept the first usable remote image regardless of resolution', async () => {
    const url = new URL('https://example.org/');
    const [google, favicone] = iconSources(url);
    for (const source of [google, favicone]) {
        await resetDatabase();
        const image = { isConnected: true };
        const calls = [];
        await loadIcon(image, url, { resolve: async src => {
            calls.push(src);
            return src === source ? 'usable' : null;
        } });
        assert.equal(image.src, 'usable');
        assert.deepEqual(calls, source === google ? [google] : [google, favicone]);
    }
});

test('internal bookmarks never request remote icons', async () => {
    const image = { isConnected: true };
    await loadIcon(image, new URL('edge://favorites/'), { resolve: () => assert.fail() });
    assert.equal(new URL(image.src).pathname, '/_favicon/');
});
