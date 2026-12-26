import test from 'node:test';
import assert from 'node:assert/strict';
import { resetDatabase } from './test-db.mjs';
import { welcomePending, finishWelcome } from '../newtab/onboarding.js';
import { transaction, readSettings, writeSettings } from '../shared/database.js';

test('welcome ignores previous markers and skipping preserves all existing preferences', async () => {
    await resetDatabase();
    await transaction(['settings'], 'readwrite', store => { store.put(true, 'welcome'); });
    const original = { minimalMode: true, hitokotoSource: 'off', historyEnabled: false, userLang: 'en' };
    await writeSettings(original);
    assert.equal(await welcomePending(), true);
    assert.equal(await welcomePending(), true);
    await finishWelcome();
    assert.equal(await welcomePending(), false);
    assert.deepEqual(await readSettings(), original);
});

test('welcome atomically saves only the first tab choices and leaves personalization intact', async () => {
    await resetDatabase();
    await writeSettings({ headerHeight: 230, colorMode: 'dark', quoteRevision: 'keep' });
    await Promise.all([
        finishWelcome({ immersive: true, history: false, quotes: false }),
        finishWelcome({ immersive: false, history: true, quotes: true })
    ]);
    assert.equal(await welcomePending(), false);
    assert.deepEqual(await readSettings(), {
        headerHeight: 230, colorMode: 'dark', quoteRevision: 'keep',
        minimalMode: true, historyEnabled: false, hitokotoSource: 'off'
    });
});
