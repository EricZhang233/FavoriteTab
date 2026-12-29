import './test-db.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { capacity, createPool, connectTasks, backgroundPool } from '../background/task-pool.js';
import { pageTasks } from '../shared/page-tasks.js';
import { warmBookmarks, handleIconRequest } from '../icons/icon-jobs.js';
import { readIcon, iconSchedule, cachedIcon, refreshIcon } from '../icons/icon-cache.js';

test('each category may occupy every free logical slot', async () => {
    const pool = createPool(16);
    for (const { name } of pool.state().lanes) {
        const jobs = Array.from({ length: 17 }, () => pool.submit(name, () => true).promise);
        assert.equal(pool.state().active, 16);
        assert.equal(pool.state().lanes.find(lane => lane.name === name).running, 16);
        await Promise.all(jobs);
    }
    await assert.rejects(pool.submit('analysis', () => { throw Error('failed'); }).promise);
    assert.equal(pool.state().lanes.find(lane => lane.name === 'analysis').failed, 1);
});

test('page work releases shared slots on completion or disconnect', async t => {
    function event() {
        const listeners = [];
        return { addListener: fn => listeners.push(fn), emit: data => listeners.forEach(fn => fn(data)) };
    }
    globalThis.chrome = { runtime: { id: 'test', connect({ name }) {
        const page = event(), host = event(), disconnected = event();
        connectTasks({ name, onMessage: host, onDisconnect: disconnected, postMessage: msg => queueMicrotask(() => page.emit(msg)) });
        return { onMessage: page, onDisconnect: disconnected, disconnect: () => disconnected.emit(),
            postMessage: msg => queueMicrotask(() => host.emit(msg)) };
    } } };
    t.after(() => { delete globalThis.chrome; });
    const results = [];
    await pageTasks('history', [1, 2, 3], async id => results.push(id));
    assert.deepEqual(results, [1, 2, 3]);
    const control = new AbortController();
    await pageTasks('links', [1, 2, 3], async () => control.abort(), control.signal);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(backgroundPool.state().active, 0);
});

test('icon deadlines follow completion, retain references and reclaim expired orphan data', async () => {
    const day = 86400000;
    const key = '64:used.example';
    for (const host of ['used', 'orphan', 'source']) {
        await cachedIcon('64:' + host + '.example', async () => host, undefined, () => 0);
    }
    const hosts = new Set(['used.example']);
    const protectedHosts = new Set(['source.example']);
    await refreshIcon(key, async () => 'updated', undefined, () => day + 1000);
    assert.equal(await iconSchedule(hosts, 64, day + 2000, protectedHosts), 2 * day + 1000);
    assert.equal((await readIcon(key)).src, 'updated');
    assert.equal((await readIcon('64:source.example')).src, 'source');
    assert.equal(await readIcon('64:orphan.example'), undefined);
});

test('shared budget follows logical CPU count and caps active work across lanes', async () => {
    assert.deepEqual([1, 2, 3, 4, 32].map(n => capacity(n)), [1, 2, 3, 4, 32]);
    const pool = createPool(4);
    const tasks = ['icons', 'icons', 'icons', 'icons', 'wallpapers', 'quotes'].map(name =>
        pool.submit(name, () => name).promise);
    assert.equal(pool.state().active, 4);
    assert.equal(pool.state().lanes.find(l => l.name === 'icons').running, 4);
    await Promise.all(tasks);
    assert.equal(pool.state().active, 0);
    assert.equal(pool.state().peak, 4);
});

test('one slot rotates lanes, skips cancelled work and promotes visible icons', async () => {
    const pool = createPool(1);
    const order = [];
    const controller = new AbortController();
    const add = (name, id, signal) => pool.submit(name, () => order.push(id), { signal });
    const tasks = [add('icons', 1), add('icons', 5), add('icons', 4),
        add('wallpapers', 3), add('quotes', 0, controller.signal), add('quotes', 2)];
    controller.abort();
    tasks[2].promote();
    await Promise.all(tasks.map(job => job.promise));
    assert.deepEqual(order, [1, 2, 3, 4, 5]);
    assert.equal(pool.state().lanes.find(l => l.name === 'quotes').cancelled, 1);
});

test('a delayed refresh schedules the next wakeup from the write time', async t => {
    const day = 86400000;
    const start = Date.now();
    t.mock.timers.enable({ apis: ['Date'], now: start });
    let wake;
    globalThis.chrome = {
        bookmarks: { getTree: async () => [{ url: 'https://daily.example/' }] },
        windows: { getAll: async () => [{}] },
        storage: { session: { get: async () => ({ bookmarkIconSize: 32 }), set: async () => {} } },
        runtime: { getURL: () => 'extension://host' },
        alarms: { create: async (_, options) => { wake = options.when; } },
    };
    globalThis.clients = { matchAll: async () => [{ url: 'extension://host', postMessage(_, [port]) {
        t.mock.timers.tick(1000);
        port.postMessage({ icon: { src: 'fresh' } });
        port.close();
    } }] };
    t.after(() => { delete globalThis.chrome; delete globalThis.clients; });
    for (let i = 1; i <= 3; i++) {
        await warmBookmarks();
        assert.equal(wake, start + (day + 1000) * i);
        t.mock.timers.tick(day);
    }
});

test('closed folders warm once across tabs and share visible icon work', async t => {
    const calls = [];
    let child = { url: 'https://nested.example/a?q=private' };
    for (let i = 0; i < 7; i++) child = { children: [child] };
    globalThis.chrome = {
        bookmarks: { getTree: async () => [child, { url: 'edge://flags' }] },
        runtime: { getURL: () => 'extension://host' },
    };
    globalThis.clients = { matchAll: async () => [{ url: 'extension://host', postMessage(message, [port]) {
        calls.push(message);
        port.postMessage({ icon: { src: 'cached', provider: 'test' } });
        port.close();
    } }] };
    t.after(() => { delete globalThis.chrome; delete globalThis.clients; });
    const key = '64:nested.example';
    await Promise.all([warmBookmarks(64), warmBookmarks(64)]);
    assert.equal((await readIcon(key)).src, 'cached');
    assert.equal(await handleIconRequest({ type: 'siteIcon', key }), 'cached');
    await warmBookmarks(64);
    assert.deepEqual(calls, [{ type: 'siteIcon', key }]);
    const next = '128:nested.example';
    await Promise.all([warmBookmarks(128), handleIconRequest({ type: 'siteIcon', key: next })]);
    assert.equal(calls.length, 2);
    assert.equal(calls[1].key, next);
});
