import test from 'node:test';
import assert from 'node:assert/strict';
import { cachedIcon } from '../shared/icon-cache.js';

test('24h lifetime is fixed from write; hits do not extend it', async () => {
    const entries = new Map();
    const storage = {
        read: async key => entries.get(key),
        write: async entry => entries.set(entry.key, entry),
    };
    let time = 0, calls = 0;
    const load = key => cachedIcon(key, async () => 'icon' + ++calls, storage, () => time);
    const key = '64:example.org';
    assert.deepEqual(await Promise.all([load(key), load(key)]), ['icon1', 'icon1']);
    time = 86400000 - 1;
    assert.equal(await load(key), 'icon1');
    assert.equal(await load('128:example.org'), 'icon2');
    time++;
    assert.equal(await load(key), 'icon3');
    assert.equal(await load('128:example.org'), 'icon2');
});

test('storage failure does not prevent display', async () => {
    const broken = async () => { throw Error('Unavailable'); };
    let writes = 0;
    const storage = { read: broken, write: async () => { writes++; return broken(); } };
    assert.equal(await cachedIcon('missing', async () => null, storage), null);
    assert.equal(writes, 0);
    assert.equal(await cachedIcon('missing', async () => 'ok', storage), 'ok');
    assert.equal(writes, 1);
});

test('failed remote lookups retry after five minutes', async () => {
    let entry;
    const storage = { read: async () => entry, write: async value => { entry = value; } };
    assert.equal(await cachedIcon('negative', async () => null, storage, () => 0), null);
    assert.equal(await cachedIcon('negative', async () => 'ok', storage, () => 299999), null);
    assert.equal(await cachedIcon('negative', async () => 'ok', storage, () => 300000), 'ok');
});
