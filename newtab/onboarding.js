import { transaction, result, pulse, storePreferences } from '../shared/database.js';
import { localDefaults, normalize } from '../shared/settings.js';
import { initialQuotes } from '../quotes/hitokoto.js';

const key = 'welcome:v2';

export function welcomePending() {
    return transaction(['settings'], 'readonly', async store => (await result(store.get(key))) !== true);
}

export async function finishWelcome(choices) {
    const patch = choices ? {
        minimalMode: choices.immersive,
        hitokotoSource: choices.quotes ? localDefaults.hitokotoSource : 'off',
        historyEnabled: choices.history
    } : {};
    const saved = await transaction(['settings', 'queue'], 'readwrite', async (store, queue) => {
        if (await result(store.get(key)) === true) return false;
        const prefs = await result(store.get('preferences')) ?? {};
        if (!Array.isArray(prefs.quoteItems) && !prefs.quoteRevision) {
            patch.quoteItems = initialQuotes(normalize(prefs).userLang);
        }
        if (choices || patch.quoteItems) storePreferences(store, queue, prefs, patch);
        store.put(true, key);
        return true;
    });
    if (saved) await pulse('settingsChanged', { keys: [...Object.keys(patch), key], token: crypto.randomUUID() });
}
