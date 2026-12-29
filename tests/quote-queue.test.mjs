import test from 'node:test';
import assert from 'node:assert/strict';
import { quoteQueue, loadQuote } from '../quotes/quote-queue.js';

const source = { id: 'hitokoto', type: 'builtin', enabled: true };
const signal = new AbortController().signal;

import { resetDatabase } from './test-db.mjs';
import { snapshot, writeSettings } from '../shared/database.js';
test.beforeEach(resetDatabase);

function device() {
    const open = (items = [source], abort = signal) => quoteQueue(items, abort);
    return { storage: { get: snapshot }, open };
}

test('persistent FIFO caps at 100 and simultaneous tabs consume distinct entries', async () => {
    const { open } = device();
    const writer = open();
    for (let i = 0; i < 100; i++) {
        assert.equal(await writer.append(source, { text: String(i), source: 'test' }), true);
    }
    assert.equal(await writer.full(), true);
    assert.equal(await writer.append(source, { text: 'overflow' }), false);
    const result = await Promise.all(Array.from({ length: 100 }, () => open().take()));
    assert.deepEqual(result.map(q => q.text), Array.from({ length: 100 }, (_, i) => String(i)));
    assert.equal(await open().take(), null);
});

test('skip duplicates, disabled sources, changed endpoints and old category filters', async () => {
    const { open } = device();
    const api = { type: 'api', id: 'api', url: 'https://example.com/one' };
    const q = open([source, api]);
    await q.append(source, { text: 'A' });
    assert.equal(await q.append(source, { text: 'A' }), false);
    await q.append(api, { text: 'B' });
    assert.equal(await open([{ ...source, filters: { types: ['c'] } }]).take(), null);
    await q.append(api, { text: 'C' });
    assert.equal(await open([{ ...api, url: 'https://example.com/two' }]).take(), null);
});

test('cancelled loads leave the next entry available', async () => {
    const { open } = device();
    await open().append(source, { text: 'A' });
    assert.equal(await open([source], AbortSignal.abort()).take(), null);
    assert.equal((await open().take()).text, 'A');
});

test('a cached entry renders offline without waiting on a live request', async t => {
    const { storage, open } = device();
    await open().append(source, { text: 'A', source: 'B' });
    const fetch = t.mock.method(globalThis, 'fetch', async () => { throw Error('offline'); });
    globalThis.chrome = { storage: { local: storage, onChanged: event() } };
    t.after(() => { delete navigator.locks; delete globalThis.chrome; });
    const result = await loadQuote(signal, { quoteItems: [source] });
    assert.deepEqual(result, { text: 'A', source: 'B' });
    assert.equal(fetch.mock.callCount(), 0);
    assert.equal(await open().take(), null);
});

test('empty queue stops waiting when all refill attempts fail', async t => {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1000 });
    const onChanged = event();
    let requested = 0;
    let started;
    const ready = new Promise(resolve => { started = resolve; });
    globalThis.chrome = {
        storage: { onChanged },
        runtime: { sendMessage: async () => { requested++; } },
    };
    t.after(() => { delete globalThis.chrome; });
    const result = loadQuote(signal, { quoteItems: [source] }, undefined, started);
    await ready;
    t.mock.timers.tick(30000);
    assert.equal(await result, null);
    assert.ok(requested > 1);
});

test('only item changes invalidate the entire queue and reject late writes', async t => {
    const { saveSetting } = await import('../shared/settings.js');
    const { storage, open } = device();
    globalThis.chrome = { storage: { local: storage, onChanged: event() } };
    t.after(() => { delete navigator.locks; delete globalThis.chrome; });
    const stale = open();
    await stale.append(source, { text: 'A' });
    await stale.append(source, { text: 'B' });
    await saveSetting('hitokotoSource', 'off');
    await saveSetting('hitokotoSource', 'https://hitokoto.cn/');
    assert.equal((await storage.get()).quoteQueue.length, 2);
    await saveSetting('quoteItems', [source, { id: 'new', type: 'custom', text: 'C', enabled: true }]);
    const state = await storage.get();
    assert.deepEqual(state.quoteQueue, []);
    const fresh = quoteQueue([source], signal, state.quoteRevision);
    await fresh.append(source, { text: 'fresh' });
    await stale.append(source, { text: 'late' });
    assert.equal(await stale.take(), null);
    assert.equal((await fresh.take()).text, 'fresh');
    assert.equal(await fresh.take(), null);
});

function event() {
    const handlers = new Set();
    return {
        addListener: fn => handlers.add(fn),
        removeListener: fn => handlers.delete(fn),
        emit: (...args) => { for (const fn of handlers) fn(...args); },
    };
}

test('empty tabs wait for the background, which wakes without an open tab', async t => {
    const onChanged = event(), onMessage = event(), onStartup = event(), onAlarm = event();
    const queueWrites = [];
    const session = {
        get: async defaults => defaults,
        set: async values => {
            const type = values.quoteQueueChanged?.event;
            if (type) queueWrites.push(type);
            onChanged.emit(Object.fromEntries(Object.entries(values).map(([key, newValue]) =>
                [key, { newValue }])), 'session');
        },
    };
    const get = snapshot;
    const alarms = new Set();
    let windows = [{ type: 'normal' }];
    const onCreated = event(), onRemoved = event();
    globalThis.chrome = {
        storage: { session, onChanged },
        windows: { getAll: async ({ windowTypes }) => windows.filter(w => windowTypes.includes(w.type)), onCreated, onRemoved },
        runtime: { onMessage, onStartup, onInstalled: event(), sendMessage: async msg => onMessage.emit(msg) },
        action: { onClicked: event() },
        alarms: { create: async name => alarms.add(name), clear: async name => alarms.delete(name), onAlarm },
    };
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    t.after(() => { delete navigator.locks; delete navigator.onLine; delete globalThis.chrome; });
    const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ hitokoto: 'online' }));
    await import('../background/worker.js');
    const config = { quoteItems: (await import('../quotes/hitokoto.js')).defaultQuotes };
    const tick = () => new Promise(resolve => setTimeout(resolve, 60));
    const result = await loadQuote(signal, config);
    assert.equal(result.text, 'online');
    assert.deepEqual(queueWrites.slice(0, 2), ['append', 'take']);
    assert.equal(fetch.mock.callCount(), 1);
    assert.ok(alarms.has('quote-refill'));
    await writeSettings({ hitokotoSource: 'off' });
    await tick();
    assert.equal(alarms.size, 0);
    await writeSettings({ hitokotoSource: 'https://hitokoto.cn/' });
    await tick();
    assert.equal((await get()).quoteQueue.length, 1);
    await writeSettings({ hitokotoSource: 'off' });
    await tick();
    assert.equal((await get()).quoteQueue.length, 1);
    await (await import('../shared/database.js')).transaction(['settings', 'queue'], 'readwrite', (prefs, queue) => { prefs.clear(); queue.clear(); });
    onAlarm.emit({ name: 'quote-refill' });
    onStartup.emit();
    await tick();
    assert.equal((await get()).quoteQueue.length, 1);
    assert.equal(fetch.mock.callCount(), 3);
    const request = fetch.mock.calls.at(-1).arguments[1].signal;
    windows = [{ type: 'devtools' }];
    onRemoved.emit(1);
    await tick();
    assert.ok(request.aborted);
    assert.equal(alarms.size, 0);
    onAlarm.emit({ name: 'quote-refill' });
    onStartup.emit();
    await tick();
    assert.equal(fetch.mock.callCount(), 3);
    assert.equal((await get()).quoteQueue.length, 1);
    assert.equal(alarms.size, 0);
    windows.push({ type: 'normal' });
    onCreated.emit(windows[1]);
    await tick();
    assert.equal(fetch.mock.callCount(), 4);
    assert.ok(alarms.has('quote-refill'));
    await writeSettings({ hitokotoSource: 'off' });
    await tick();
});

test('discard overflowing cached entries and return the next fitting quote in FIFO order', async () => {
    const { open } = device();
    const queue = open();
    for (const text of ['A\nB\nC', 'too long', 'OK', 'Z']) await queue.append(source, { text });
    assert.deepEqual(await queue.take(text => text.length <= 2), { text: 'OK' });
    assert.deepEqual(await queue.take(), { text: 'Z' });
    assert.equal(await queue.take(), null);
});
