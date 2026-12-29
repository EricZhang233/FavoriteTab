import test from 'node:test';
import assert from 'node:assert/strict';
import { bookmarkHtml, bookmarkPlan, bookmarkStats, importBookmarks } from '../bookmarks/transfer.js';
import { historyArchive, historyPlan, importHistory } from '../history/transfer.js';
import { packConfiguration, readConfiguration, restorePreferences } from '../settings/archive.js';
import { resetDatabase } from './test-db.mjs';
import { readSettings, writeSettings } from '../shared/database.js';
import { zipFiles, unzipFiles } from '../shared/zip.js';
import { backupSettings } from '../settings/settings-backup.js';
import { normalize } from '../shared/settings.js';

test('archive selection isolates preferences and quotes, preserving existing values when merging', async t => {
    await resetDatabase();
    const sync = {};
    globalThis.chrome = { storage: { sync: {
        get: async () => ({ ...sync }), set: async patch => Object.assign(sync, patch)
    } } };
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: (_, fn) => fn() } });
    t.after(() => { delete globalThis.chrome; delete navigator.locks; });
    await writeSettings({ minimalMode: true });
    const current = normalize(await readSettings(), 'zh');
    const plan = { local: { minimalMode: false, headerHeight: 235, quoteItems: current.quoteItems }, sync: { 'favoriteTab.openInNewTab': true } };
    await restorePreferences(plan, new Set(['quotes']), false, current);
    assert.deepEqual(sync, {});
    const before = await readSettings();
    assert.equal(before.headerHeight, undefined);
    await restorePreferences(plan, new Set(['settings']), true, normalize(before, 'zh'));
    const merged = await readSettings();
    assert.equal(merged.minimalMode, true);
    assert.equal(merged.headerHeight, 235);
    assert.equal(merged.quoteRevision, before.quoteRevision);
    assert.equal(sync['favoriteTab.openInNewTab'], true);
});

test('full archive identifies itself and preserves independent configuration, bookmark and history files', async () => {
    const files = new Map([
        ['settings.yaml', backupSettings(normalize({ minimalMode: true }, 'en'))],
        ['bookmarks.html', bookmarkHtml([{ children: [{ title: '收藏夹栏', children: [] }] }])],
        ['history.json', '{"format":"FavoriteTab.history.v1","visits":[]}'],
        ['wallpapers.json', JSON.stringify({ header: { dismissed: true }, minimal: { dismissed: false }, page: { dismissed: false } })]
    ]);
    const blob = await packConfiguration(files, '1.2.3');
    const archive = await readConfiguration(blob);
    assert.equal(archive.meta.appVersion, '1.2.3');
    assert.equal(archive.settings.local.minimalMode, true);
    assert.equal(archive.images.header.dismissed, true);
    assert.equal(archive.bookmarks, files.get('bookmarks.html'));
    assert.equal(archive.history, files.get('history.json'));
    await assert.rejects(readConfiguration(await zipFiles(files)));
    await assert.rejects(readConfiguration(await zipFiles(new Map([['../settings.yaml', 'bad']]))));
});

test('ZIP stored and compressed entries enforce size and integrity checks', async () => {
    const blob = await zipFiles(new Map([['header.webp', new Uint8Array([1, 2, 3])], ['history.json', '[]']]));
    const allowed = new Map([['header.webp', 3], ['history.json', 2]]);
    const files = await unzipFiles(blob, allowed);
    assert.deepEqual([...files.get('header.webp')], [1, 2, 3]);
    assert.equal(new TextDecoder().decode(files.get('history.json')), '[]');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    bytes[41] ^= 1;
    await assert.rejects(unzipFiles(new Blob([bytes]), allowed));
    await assert.rejects(unzipFiles(blob.slice(0, -1), allowed));
    allowed.set('history.json', 1);
    await assert.rejects(unzipFiles(blob, allowed));
});

function setup() {
    const saved = { id: '4', parentId: '3', title: 'Old', url: 'https://example.org/' };
    const folder = { id: '3', parentId: '1', title: 'Dev', children: [saved] };
    const bar = { id: '1', title: 'Bar', folderType: 'bookmarks-bar', children: [folder] };
    const other = { id: '2', title: 'Other', folderType: 'other', children: [] };
    const archive = { items: [{ kind: 'bookmarks-bar', title: '收藏夹栏', children: [
        { title: 'Dev', children: [{ title: 'New', url: saved.url }, { title: 'B', url: 'https://b.org/' }] }
    ] }] };
    const groups = bookmarkPlan(structuredClone([{ children: [other, bar] }]), archive);
    const created = [];
    const api = {
        getSubTree: async id => [structuredClone([bar, ...bar.children, ...folder.children, ...created].find(node => node.id === id))],
        async create(row) {
            const node = { ...row, id: String(5 + created.length) };
            created.push(node);
            if (!row.url) node.children = [];
            [bar, folder, ...created].find(item => item.id === row.parentId).children.push(node);
            return node;
        },
        async remove(id) {
            if (id === folder.id && folder.children.length) throw Error('not empty');
            folder.children = folder.children.filter(node => node.id !== id);
            bar.children = bar.children.filter(node => node.id !== id);
            for (const node of created) if (node.children) node.children = node.children.filter(child => child.id !== id);
        }
    };
    return { bar, groups, api, created };
}

test('merge matches root types across languages, reuses folder IDs and skips same-path URLs', async () => {
    const { groups, api, created } = setup();
    const stats = bookmarkStats(groups, false);
    assert.equal(stats.skipped, 1);
    await importBookmarks(api, stats, () => {});
    assert.deepEqual(created.map(row => [row.parentId, row.url]), [['3', 'https://b.org/']]);
});

test('replace creates the new tree in order before removing the previous folder', async () => {
    const { bar, groups, api, created } = setup();
    const stats = bookmarkStats(groups, true);
    assert.equal(stats.removed, 2);
    await importBookmarks(api, stats, () => {});
    assert.deepEqual(created.map(row => row.parentId), ['1', '5', '5']);
    assert.deepEqual(bar.children.map(row => row.id), ['5']);
});

test('a failed write or concurrent edit prevents removal of original bookmark folders', async () => {
    for (const fail of [true, false]) {
        const { bar, groups, api } = setup();
        if (fail) api.create = async () => { throw Error('write'); };
        await assert.rejects(importBookmarks(api, bookmarkStats(groups, true), () => {
            bar.children[0].children[0].title = 'Changed';
        }), fail ? /write/ : /changed/);
        assert.equal(bar.children[0].id, '3');
        assert.equal(bar.children.length, 1);
    }
});

test('a partially written import rolls back only its own unchanged entries', async () => {
    const { bar, groups, api } = setup();
    const create = api.create;
    api.create = row => row.title === 'B' ? Promise.reject(Error('write')) : create(row);
    await assert.rejects(importBookmarks(api, bookmarkStats(groups, true), () => {}), { rolledBack: 2 });
    assert.deepEqual(bar.children.map(item => item.id), ['3']);
});

test('an addition during replacement survives the final empty-folder check', async () => {
    const { bar, groups, api } = setup();
    const remove = api.remove;
    api.remove = async id => {
        await remove(id);
        if (id === '4') bar.children[0].children.push({ id: 'new' });
    };
    await assert.rejects(importBookmarks(api, bookmarkStats(groups, true), () => {}), /changed/);
    assert.equal(bar.children[0].children[0].id, 'new');
});

test('HTML exports escaped titles, query strings and toolbar marker', () => {
    const html = bookmarkHtml([{ children: [{ title: 'Bar', children: [
        { title: '<a>', url: 'https://example.org/?a=1&b=2' }
    ] }] }]);
    assert.match(html, /PERSONAL_TOOLBAR_FOLDER="true"/);
    assert.match(html, /a=1&amp;b=2">&lt;a&gt;<\/A>/);
});

test('history archive preserves individual visits and additive import rechecks URLs before writing', async () => {
    const url = 'https://example.org/';
    const time = Date.now() - 10000;
    const api = {
        search: async ({ startTime, endTime }) => time >= startTime && time < endTime ? [{ url, title: 'Visit' }] : [],
        getVisits: async () => [{ visitTime: time }, { visitTime: time + 1 }]
    };
    const archive = JSON.parse(await historyArchive(api, () => {}));
    assert.deepEqual(archive.visits.map(row => row.lastVisitTime), [time + 1, time]);
    for (const address of ['javascript:void(0)', 'https://new.org/', 'https://later.org/', 'https://new.org/']) {
        archive.visits.push({ url: address, lastVisitTime: time });
    }
    const plan = await historyPlan(api, JSON.stringify(archive));
    assert.equal(plan.skipped, 4);
    const added = [];
    await importHistory({
        getVisits: async row => row.url.includes('later') ? [{}] : [],
        addUrl: async row => added.push(row.url)
    }, plan.urls, () => {});
    assert.deepEqual(added, ['https://new.org/']);
    await assert.rejects(historyPlan(api, '{}'), /format/);
});
