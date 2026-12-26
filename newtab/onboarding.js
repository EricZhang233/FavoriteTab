import { transaction, result, pulse } from '../shared/database.js';
import { localDefaults } from '../shared/settings.js';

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
    const saved = await transaction(['settings'], 'readwrite', async store => {
        if (await result(store.get(key)) === true) return false;
        if (choices) {
            const prefs = await result(store.get('preferences'));
            store.put({ ...prefs, ...patch }, 'preferences');
        }
        store.put(true, key);
        return true;
    });
    if (saved) await pulse('settingsChanged', { keys: [...Object.keys(patch), key], token: crypto.randomUUID() });
}
