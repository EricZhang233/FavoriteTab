import test from 'node:test';
import assert from 'node:assert/strict';
import { resetDatabase } from './test-db.mjs';
import { welcomePending, finishWelcome } from '../newtab/onboarding.js';
import { transaction, readSettings, writeSettings } from '../shared/database.js';

test('welcome ignores previous markers and skipping preserves all existing preferences', async () => {
    await resetDatabase();
    await transaction(['settings'], 'readwrite', store => { store.put(true, 'welcome'); });
    const original = { minimalMode: true, hitokotoSource: 'off', historyEnabled: false, userLang: 'en',
        quoteItems: [{ type: 'builtin', id: 'hitokoto', enabled: true }] };
    await writeSettings(original);
    const before = await readSettings();
    assert.equal(await welcomePending(), true);
    assert.equal(await welcomePending(), true);
    await finishWelcome();
    assert.equal(await welcomePending(), false);
    assert.deepEqual(await readSettings(), before);
});

test('first setup uses the selected language or browser locale even when skipped', async t => {
    globalThis.chrome = { i18n: { getUILanguage: () => 'zh-TW' } };
    t.after(() => { delete globalThis.chrome; });
    for (const userLang of ['en', 'zh', 'auto']) {
        await resetDatabase();
        await writeSettings({ userLang });
        await transaction(['queue'], 'readwrite', queue => { queue.add({ quote: { text: 'old' } }); });
        await finishWelcome(userLang === 'auto' ? undefined : { immersive: true, history: true, quotes: true });
        const settings = await readSettings();
        assert.deepEqual(settings.quoteItems.filter(item => item.enabled).map(item => item.id),
            userLang === 'en' ? ['dummyjson', 'quotable'] : ['hitokoto', 'jinrishici', 'xygeng']);
        assert.ok(settings.quoteRevision);
        const { snapshot } = await import('../shared/database.js');
        assert.equal((await snapshot()).quoteQueue.length, 0);
        await writeSettings({ userLang: userLang === 'en' ? 'zh' : 'en' });
        await finishWelcome();
        assert.deepEqual((await readSettings()).quoteItems, settings.quoteItems);
    }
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
