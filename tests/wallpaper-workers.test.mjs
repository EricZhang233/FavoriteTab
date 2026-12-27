import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeInWorker } from '../personalization/analysis-client.js';

test('concurrent analysis shares one host, isolates responses and cancels obsolete work', async t => {
    let host, opened = 0;
    const ports = [];
    globalThis.clients = { matchAll: async () => host ? [host] : [] };
    globalThis.chrome = {
        runtime: { getURL: path => 'chrome-extension://test/' + path },
        offscreen: { async createDocument({ url, reasons }) {
            opened++;
            assert.deepEqual(reasons, ['WORKERS']);
            host = { url, postMessage(message, [port]) { ports.push(port); } };
        } }
    };
    t.after(() => {
        for (const port of ports) port.close();
        delete globalThis.chrome;
        delete globalThis.clients;
    });
    const controllers = Array.from({ length: 3 }, () => new AbortController());
    const results = controllers.map(controller => analyzeInWorker(new Blob(['test']), controller.signal));
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(opened, 1);
    assert.equal(ports.length, 3);
    ports[1].postMessage({ faces: [2] });
    ports[0].postMessage({ faces: [1] });
    const cancelled = new Promise(resolve => { ports[2].onmessage = e => resolve(e.data); });
    controllers[2].abort();
    await assert.rejects(results[2], { name: 'AbortError' });
    assert.equal(await cancelled, 'cancel');
    assert.deepEqual(await Promise.all(results.slice(0, 2)), [{ faces: [1] }, { faces: [2] }]);
});
