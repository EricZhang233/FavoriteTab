import { readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const manifest = JSON.parse(read('manifest.json'));

test('toolbar opens the manifest homepage in a new tab in the clicked window', async t => {
    assert.ok(manifest.action && !manifest.action.default_popup);
    for (const locale of ['zh_CN', 'en']) {
        const messages = JSON.parse(read('_locales/' + locale + '/messages.json'));
        assert.ok(messages[manifest.action.default_title.slice(6, -2)].message);
    }
    let click;
    const event = { addListener() {} };
    const created = [];
    globalThis.chrome = {
        action: { onClicked: { addListener(fn) { click = fn; } } },
        runtime: { getManifest: () => manifest, getURL: path => 'chrome-extension://test/' + path,
            onStartup: event, onInstalled: event, onMessage: event },
        tabs: { create: async options => created.push(options) },
        windows: { onCreated: event, onRemoved: event },
        storage: { onChanged: event },
        alarms: { onAlarm: event },
    };
    t.after(() => { delete globalThis.chrome; });
    await import('../background/worker.js');
    click({ windowId: 7 });
    assert.deepEqual(created, [{ windowId: 7, url: 'chrome-extension://test/newtab.html', active: true }]);
});

test('extension entry points resolve all local runtime dependencies with exact filename case', () => {
    const seen = new Set();
    function visit(file) {
        if (seen.has(file)) return;
        seen.add(file);
        const dir = posix.dirname(file);
        assert.ok(!file.startsWith('../') && readdirSync(new URL(dir + '/', root)).includes(posix.basename(file)), file);
        if (file.endsWith('.html')) {
            for (const [, path] of read(file).matchAll(/(?:href|src)="([^"#?]+)"/g)) {
                if (!path.includes(':')) visit(posix.join(dir, path));
            }
        } else if (file.endsWith('.js')) {
            for (const [, path] of read(file).matchAll(/(?:from\s+|import\s+|import\(|new URL\()['"](\.{1,2}\/[^'"]+)['"]/g)) {
                visit(posix.join(dir, path));
            }
        }
    }
    for (const file of [manifest.options_ui.page, manifest.chrome_url_overrides.newtab, 'personalization/analysis.html',
        manifest.background.service_worker, ...Object.values(manifest.icons)]) visit(file);
    for (const path of ['personalization/models/facefinder.bin', 'personalization/models/lbpcascade_animeface.xml',
        'personalization/models/u2netp.onnx', 'vendor/ort.wasm.min.mjs', 'vendor/ort-wasm-simd-threaded.mjs',
        'vendor/ort-wasm-simd-threaded.wasm', 'history/history.js', 'personalization/face-worker.js', 'vendor/js-yaml.mjs']) assert.ok(seen.has(path), path);
});

test('settings navigation resolves every fragment to a unique page', () => {
    const html = read(manifest.options_ui.page);
    const sections = [...html.matchAll(/<a href="#([\w-]+)"/g)].map(match => match[1]);
    assert.ok(sections.includes('personalization'));
    assert.equal(new Set(sections).size, sections.length);
    for (const id of sections) assert.equal(html.split('id="page-' + id + '"').length, 2, id);
});
