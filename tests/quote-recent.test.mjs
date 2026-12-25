import './test-db.mjs';
import { snapshot } from '../shared/database.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { recentTexts, recordShown, whenShown } from '../quotes/quote-recent.js';

test('concurrent displays retain only the newest 100 records across reads', async () => {
    await Promise.all(Array.from({ length: 103 }, (_, i) =>
        recordShown({ text: String(i), source: 'A' }, 'hitokoto')));
    const { quoteRecent, quoteQueue } = await snapshot();
    assert.deepEqual(quoteQueue, []);
    assert.deepEqual(await recentTexts(), new Set(quoteRecent.map(row => row.text)));
    assert.deepEqual(quoteRecent.map(row => row.text), Array.from({ length: 100 }, (_, i) => String(102 - i)));
    assert.ok(quoteRecent.every(row => row.shownAt && row.source === 'A' && row.provider === 'hitokoto'));
});

test('hidden tabs record only the first reveal and ignore cancelled quotes', () => {
    const page = new EventTarget();
    page.hidden = true;
    let count = 0;
    const request = new AbortController();
    whenShown(request.signal, () => count++, page);
    request.abort();
    whenShown(new AbortController().signal, () => count++, page);
    assert.equal(count, 0);
    page.hidden = false;
    page.dispatchEvent(new Event('visibilitychange'));
    page.dispatchEvent(new Event('visibilitychange'));
    assert.equal(count, 1);
});
