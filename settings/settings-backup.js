import { writeSettings } from '../shared/database.js';
import { dump, load, JSON_SCHEMA } from '../js-yaml.mjs';
import { exportQuotes, planImport, quoteHeader } from '../quotes/quote-yaml.js';
import { defaultQuotes } from '../quotes/hitokoto.js';
import { localDefaults, syncKey } from '../shared/settings.js';

const header = '# FavoriteTab Settings';
const flags = ['openInNewTab', 'historyEnabled', 'showHistory', 'showQuotes'];

export function backupSettings(settings) {
    const { userLang, openInNewTab, historyEnabled, showHistory, hitokotoSource, quoteItems } = settings;
    const general = { userLang: settings.languageMode ?? userLang, openInNewTab, historyEnabled, showHistory, showQuotes: hitokotoSource !== 'off' };
    const quotes = load(exportQuotes(quoteItems), { schema: JSON_SCHEMA });
    return header + '\n' + dump({ general, quotes }, { noRefs: true, lineWidth: -1 });
}

export function readBackup(text) {
    if (text.split(/\r?\n/, 1)[0] !== header) throw Error('header');
    const data = load(text, { schema: JSON_SCHEMA });
    const { general, quotes } = data;
    if (Object.keys(data).length !== 2 || !general || Object.keys(general).length !== 5 ||
        !['auto', 'zh', 'en'].includes(general.userLang) || flags.some(key => typeof general[key] !== 'boolean') ||
        !quotes?.presets || !Array.isArray(quotes.sources) || !Array.isArray(quotes.quotes)) throw Error('schema');
    const plan = planImport(quoteHeader + '\n' + dump(quotes), defaultQuotes);
    const { openInNewTab, userLang, historyEnabled, showHistory, showQuotes } = general;
    return {
        local: { userLang, historyEnabled, showHistory, quoteItems: plan.next,
            hitokotoSource: showQuotes ? localDefaults.hitokotoSource : 'off' },
        sync: { [syncKey]: openInNewTab }, origins: plan.origins,
    };
}

export async function restoreSettings(plan, revision) {
    const { sync } = chrome.storage;
    return navigator.locks.request('quoteQueue', async () => {
        const old = await sync.get({ [syncKey]: false });
        await sync.set(plan.sync);
        try {
            await writeSettings(plan.local, revision);
        } catch (error) {
            await sync.set(old);
            throw error;
        }
    });
}
