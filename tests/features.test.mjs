import { resetDatabase } from './test-db.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { changeBookmark, sortFolder, removeBookmark } from '../bookmarks/bookmark-changes.js';
import { checkable, bookmarkLinks, duplicates, checkLink } from '../bookmarks/bookmark-tools.js';
import { createServer } from 'node:http';
import { flatten } from '../bookmarks/tree.js';
import { updateHealth, eligibleSources, refillDelay } from '../quotes/source-health.js';
import { backupSettings, readBackup, restoreSettings } from '../settings/settings-backup.js';
import { normalize, syncKey } from '../shared/settings.js';
import { writeSettings, snapshot } from '../shared/database.js';

function library() {
    const bar = { id: 'bar', folderType: 'bookmarks-bar', parentId: '0', children: [
        { id: 'a', title: 'Link 12', url: 'https://example.org/' },
        { id: 'b', title: 'Link 2', url: 'https://example.net/' },
        { id: 'f', title: 'Folder', children: [
            { id: 'nested', title: 'Inside', children: [
                { id: 'child', title: 'Link 12', url: 'https://example.org/' },
            ] },
        ] },
    ] };
    const root = [{ id: '0', children: [bar] }];
    function reindex() {
        for (const node of flatten(root)) node.children?.forEach((child, index) =>
            Object.assign(child, { index, parentId: node.id }));
    }
    reindex();
    const find = id => flatten(root).find(node => node.id === id);
    function detach(id) {
        const node = find(id);
        find(node.parentId).children.splice(node.index, 1);
        reindex();
        return node;
    }
    let seq = 0;
    const api = {
        getTree: async () => structuredClone(root),
        getChildren: async id => structuredClone(find(id).children),
        get: async id => [structuredClone(find(id))],
        update: async (id, patch) => structuredClone(Object.assign(find(id), patch)),
        removeTree: async id => detach(id),
        remove: async id => detach(id),
        create: async ({ parentId, index, ...details }) => {
            const list = find(parentId).children;
            const node = { ...details, id: 'new' + ++seq };
            if (details.url === undefined) node.children = [];
            list.splice(index ?? list.length, 0, node);
            reindex();
            return structuredClone(node);
        },
        move: async (id, { parentId, index }) => {
            const item = detach(id);
            const list = find(parentId).children;
            if (item.parentId === parentId && index > item.index) index--;
            list.splice(index ?? list.length, 0, item);
            reindex();
            return structuredClone(item);
        },
    };
    globalThis.chrome = { bookmarks: api };
    return { api, bar, root, item: id => structuredClone(find(id)) };
}

test('undo edits and sorting after a deleted folder and its children receive new IDs', async () => {
    const { item, bar } = library();
    const sort = await sortFolder('bar', 'en');
    const edit = await changeBookmark(item('child'), 'nested', { title: 'Edited' });
    const remove = await removeBookmark(item('f'));
    const ids = new Map();
    await remove(ids);
    await edit(ids);
    await sort(ids);
    assert.deepEqual(bar.children.map(node => node.title), ['Link 12', 'Link 2', 'Folder']);
    assert.equal(item(ids.get('child')).title, 'Link 12');
});

test('duplicate reports remove just the selected ID and refuse to remove the last copy', async () => {
    const { root, item } = library();
    const [first, nested] = duplicates(bookmarkLinks(root))[0];
    const undo = await removeBookmark(nested, { requireDuplicate: true });
    assert.equal(item('child'), undefined);
    assert.equal(item('a').url, first.url);
    await assert.rejects(removeBookmark(first, { requireDuplicate: true }), /duplicate/);
    await undo();
    assert.equal(duplicates(bookmarkLinks(root))[0][1].parentId, 'nested');
});

test('link reports allow individual removal and undo but reject changed targets', async () => {
    const { api, root, item } = library();
    const saved = bookmarkLinks(root).find(link => link.id === 'b');
    await api.update(saved.id, { url: 'https://changed.example/' });
    await assert.rejects(removeBookmark(saved), /changed/);
    const undo = await removeBookmark(item('b'));
    assert.equal(item('b'), undefined);
    await undo();
    assert.ok(bookmarkLinks(root).some(link => link.url === 'https://changed.example/' && link.index === 1));
});

test('editing and moving are reversible and reject subsequent edits', async () => {
    const { item, api } = library();
    const original = item('a');
    const undo = await changeBookmark(original, 'f', { title: 'Changed' });
    assert.equal(item('a').parentId, 'f');
    await undo();
    assert.deepEqual(item('a'), original);
    const undo2 = await changeBookmark(item('a'), 'bar', { title: 'Changed' });
    await api.update('a', { title: 'External' });
    await assert.rejects(undo2(), /changed/);
    assert.equal(item('a').title, 'External');
});

test('a failed move rolls back title and URL without replacing a folder', async () => {
    const { api, item } = library();
    const original = item('a');
    api.move = async () => { throw Error('move failed'); };
    await assert.rejects(changeBookmark(original, 'f', { title: 'New', url: 'https://example.com/' }), /move failed/);
    assert.deepEqual(item('a'), original);
});

test('undo restores nested folders and preserves URL types and positions', async () => {
    const { bar, item } = library();
    const undo = await removeBookmark(item('f'));
    assert.equal(bar.children.length, 2);
    await undo();
    const folder = bar.children[2];
    assert.equal(folder.url, undefined);
    assert.equal(folder.children[0].children[0].url, 'https://example.org/');
});

test('sort folders first, apply natural numeric order, undo and roll back failures', async () => {
    const { api, bar } = library();
    const ids = () => bar.children.map(n => n.id).join('');
    const undo = await sortFolder('bar', 'en');
    assert.equal(ids(), 'fba');
    await undo();
    assert.equal(ids(), 'abf');
    const move = api.move;
    let calls = 0;
    api.move = async (...args) => {
        if (++calls === 2) throw Error('interrupted');
        return move(...args);
    };
    await assert.rejects(sortFolder('bar', 'en'), /interrupted/);
    assert.equal(ids(), 'abf');
});

test('link checks follow redirects to success, HTTP errors, GET-only pages and loops', async t => {
    const server = createServer((req, res) => {
        if (req.url.startsWith('/go/')) res.writeHead(302, { Location: req.url.slice(3) });
        else if (req.url === '/loop') res.writeHead(301, { Location: '/loop' });
        else if (req.url === '/get') res.writeHead(req.method === 'HEAD' ? 405 : 200);
        else res.writeHead(req.url === '/ok' ? 200 : 404);
        res.end();
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    const base = 'http://127.0.0.1:' + server.address().port;
    const { signal } = new AbortController();
    assert.equal(await checkLink(base + '/go/go/ok', signal), null);
    assert.equal(await checkLink(base + '/go/missing', signal), 404);
    assert.equal(await checkLink(base + '/go/get', signal), null);
    await assert.rejects(checkLink(base + '/loop', signal), TypeError);
});

test('a rejected HEAD can still be a working GET', async () => {
    assert.equal(await checkLink('https://example.org/', new AbortController().signal,
        async (_, { method }) => new Response(null, { status: method === 'HEAD' ? 403 : 200 })), null);
});

test('an interrupted folder restore resumes without duplicate ancestors', async () => {
    const { api, item, bar } = library();
    const undo = await removeBookmark(item('f'));
    const create = api.create;
    api.create = row => row.url ? Promise.reject(Error('failed')) : create(row);
    await assert.rejects(undo(), /failed/);
    api.create = create;
    await undo();
    assert.equal(bar.children.length, 3);
    assert.equal(bar.children[2].children.length, 1);
    assert.equal(bar.children[2].children[0].children.length, 1);
});

test('duplicate reports include paths and link checks exclude private and non-HTTPS targets', () => {
    const { root } = library();
    const groups = duplicates(bookmarkLinks(root));
    assert.equal(groups.length, 1);
    assert.deepEqual(groups[0][1].path, ['Folder', 'Inside']);
    for (const url of ['https://localhost/', 'https://127.0.0.1/', 'file:///a', 'https://demo.local/', 'https://x.org/?token=1']) {
        assert.equal(checkable(url), false);
    }
    assert.equal(checkable('https://www.example.org/page'), true);
});

test('source cooldown recovers and recent local sentences yield to unseen ones', () => {
    const health = {};
    const items = [{ type: 'api', id: 'a' }, { type: 'custom', text: 'X' }, { type: 'custom', text: 'Y' }];
    const recent = new Set(['X']);
    for (let i = 0; i < 3; i++) updateHealth(health, 'a', false, 25, 100);
    assert.deepEqual(eligibleSources(items, health, recent, true, 100), [items[2]]);
    assert.deepEqual(eligibleSources(items, health, recent, true, 60100), [items[0], items[2]]);
    updateHealth(health, 'a', true, 15);
    assert.equal(health.a.retryAt, 0);
    assert.deepEqual([0, 10, 70].map(refillDelay), [1500, 5000, 15000]);
});

test('settings backup restores both stores, rejects stale updates and does not export queues', async () => {
    await resetDatabase();
    const source = { ...normalize({ openInNewTab: true, showHistory: false, headerHeight: 224 }, 'zh'), quoteRecent: ['secret'] };
    const text = backupSettings(source);
    assert.doesNotMatch(text, /secret|quoteRecent|quoteQueue/);
    assert.throws(() => readBackup(text.replace('showHistory: false', 'showHistory: 1')));
    const plan = readBackup(text);
    const prefs = {};
    globalThis.chrome = { storage: { sync: {
        get: async defaults => ({ ...defaults, ...prefs }), set: async data => Object.assign(prefs, data),
    } } };
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: (_, fn) => fn() } });
    await restoreSettings(plan, '');
    assert.equal(prefs[syncKey], true);
    assert.equal((await snapshot()).showHistory, false);
    assert.equal((await snapshot()).headerHeight, 224);
    await assert.rejects(restoreSettings({ ...plan, sync: { [syncKey]: false } }, ''), /stale/);
    assert.equal(prefs[syncKey], true);
    await assert.rejects(writeSettings({ quoteItems: [] }, ''), /stale/);
    assert.equal((await snapshot()).quoteItems.length, 5);
});

test('browser language preference survives backup and follows the destination UI', () => {
    const auto = normalize({}, 'zh-TW');
    assert.equal(auto.userLang, 'zh');
    const restored = readBackup(backupSettings(auto)).local;
    assert.equal(restored.userLang, 'auto');
    assert.equal(normalize(restored, 'fr-FR').userLang, 'en');
    for (const lang of ['en', 'zh']) {
        const manual = normalize({ userLang: lang }, lang === 'en' ? 'zh-CN' : 'en-US');
        assert.equal(manual.userLang, lang);
        assert.equal(readBackup(backupSettings(manual)).local.userLang, lang);
    }
});
