import './test-db.mjs';
import { storePage } from '../developer/inspector.js';
import { recordShown } from '../quotes/quote-recent.js';
import { snapshot, writeSettings } from '../shared/database.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { signature, quoteQueue } from '../quotes/quote-queue.js';

test('developer page displays a read-only FIFO snapshot and shows complete endpoint and homepage URLs', async () => {
    class Element {
        dataset = {};
        children = [];
        textContent = '';
        append(...children) { this.children.push(...children); }
        replaceChildren(...children) { this.children = children; }
        querySelectorAll() { return []; }
        addEventListener() {}
    }
    const html = readFileSync(new URL('../settings.html', import.meta.url), 'utf8');
    const nodes = Object.fromEntries([...html.matchAll(/id="(dev-[^"]+)"/g)].map(m => [m[1], new Element()]));
    const api = { type: 'api', id: 'demo', title: 'Example', home: 'https://example.org/?lang=en#start', url: 'https://example.org/api?token=PRIVATE#hidden', enabled: true };
    await writeSettings({ quoteItems: [api] });
    const { quoteRevision } = await snapshot();
    const writer = quoteQueue([api], new AbortController().signal, quoteRevision);
    await writer.append(api, { text: 'first' });
    const start = Date.now();
    await writer.append(api, { text: 'second', source: 'Alice' });
    const { quoteQueue: queue } = await snapshot();
    assert.ok(queue[1].queuedAt >= start && queue[1].queuedAt <= Date.now());
    let update;
    globalThis.window = new Element();
    globalThis.document = Object.assign(new Element(), {
        documentElement: { lang: 'zh' }, getElementById: id => nodes[id], createElement: () => new Element(),
    });
    globalThis.chrome = {
        storage: {
            session: { set: async () => {}, get: async () => ({
                quoteEvents: [{ time: 123, id: 'demo', state: 'added' }],
                quoteReadyMs: 0, bookmarkMetrics: { count: 18, ready: 37, ms: 1.2 },
                historyMetrics: { visits: 21, groups: 3, columns: 2, rows: 15, ms: 6 },
            }) },
            onChanged: { addListener: fn => { update = fn; } },
        },
        alarms: { get: async () => undefined },
        windows: { getAll: async () => [{}] },
        runtime: { sendMessage: async () => ({ queuedAt: true }), getManifest: () => ({ background: { service_worker: 'background/worker.js', type: 'module' } }) },
    };
    await recordShown({ text: 'A' }, 'Example', 'demo');
    await recordShown({ text: 'B' }, 'Example', 'another-id');
    const { showDiagnostics } = await import('../developer/diagnostics.js');
    showDiagnostics(true);
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.equal(nodes['dev-notice'].textContent, '');
    const values = id => nodes['dev-' + id].children.map(row => row.children[1].textContent);
    assert.deepEqual(values('timings'), ['0 ms', '—', '37 ms', '1.2 ms', '6 ms']);
    assert.deepEqual(values('render').slice(-2), ['21 / 3', '2 / 15']);
    assert.deepEqual(values('tasks').slice(-2), ['未安排', '未安排']);
    assert.equal(nodes['dev-count'].textContent, '2 / 100');
    assert.deepEqual(nodes['dev-entries'].children.map(row => row.children[0].textContent), ['first', 'second']);
    const rows = nodes['dev-entries'].children;
    assert.ok(rows[0].children[1].textContent.includes(new Date(queue[0].queuedAt).toLocaleString()));
    assert.ok(rows[1].children[1].textContent.endsWith('Alice · ' + new Date(queue[1].queuedAt).toLocaleString()));
    assert.equal(queue.length, 2);
    const details = JSON.stringify(nodes['dev-items']);
    assert.ok(details.includes('1 / 2 · 50.0%'));
    assert.ok(details.includes(api.url));
    assert.ok(details.includes(api.home));
    const page = await storePage('queue', 1, 1);
    assert.equal(page.total, 2);
    assert.equal(page.rows[0].value.quote.text, 'second');
    assert.equal(page.indexes[0].keyPath, 'quote.text');
    assert.equal((await storePage('settings', 0, 25)).rows.find(row => row.key === 'preferences').value.quoteItems[0].url, api.url);
    await writer.take();
    update({ quoteQueueChanged: {} });
    await new Promise(resolve => setTimeout(resolve, 160));
    assert.equal(nodes['dev-count'].textContent, '1 / 100');
    await writeSettings({ minimalMode: true });
    update({ settingsChanged: {} });
    await new Promise(resolve => setTimeout(resolve, 180));
    assert.equal(values('overview')[0], '沉浸模式');
    assert.deepEqual(values('timings'), ['0 ms', '—', '37 ms', '1.2 ms', '6 ms']);
    showDiagnostics(false);
});
