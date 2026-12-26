import test from 'node:test';
import assert from 'node:assert/strict';
import { storageUsage, formatUsage } from '../developer/storage-usage.js';

const area = bytes => ({ getBytesInUse: async key => key === null ? bytes : undefined });

test('persistent usage counts origin once and keeps volatile session memory separate', async () => {
    const manager = { estimate: async () => ({ usage: 2048, usageDetails: { indexedDB: 2000 }, quota: 999999 }) };
    const storage = { local: area(0), sync: area(24), session: area(1024) };
    assert.deepEqual(await storageUsage(manager, storage), { total: 2072, origin: 2048, local: 0, sync: 24, session: 1024 });
    assert.equal(formatUsage(0), '0 B');
    assert.equal(formatUsage(1048576), '1 MiB');
});

test('unavailable storage metrics do not turn into zeros or partial totals', async () => {
    const manager = { estimate: async () => { throw Error('unavailable'); } };
    const usage = await storageUsage(manager, { sync: area(12), local: area(0) });
    assert.equal(usage.total, null);
    assert.equal(usage.sync, 12);
    assert.equal(formatUsage(usage.session), '—');
});
