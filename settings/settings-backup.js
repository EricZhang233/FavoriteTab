import { writeSettings } from '../shared/database.js';
import { dump, load, JSON_SCHEMA } from '../vendor/js-yaml.mjs';
import { exportQuotes, planImport, quoteHeader } from '../quotes/quote-yaml.js';
import { defaultQuotes } from '../quotes/hitokoto.js';
import { colorModes } from '../personalization/color-mode.js';
import { localDefaults, syncKey } from '../shared/settings.js';

const header = '# FavoriteTab Settings';
const flags = ['openInNewTab', 'historyEnabled', 'showHistory', 'showQuotes'];
const appearance = ['minimalMode', 'minimalInk', 'minimalOutline', 'colorMode', 'headerHeight', 'headerDim', 'headerInk', 'headerOutline'];

export function backupSettings(settings) {
    const { userLang, openInNewTab, historyEnabled, showHistory, hitokotoSource, quoteItems } = settings;
    const general = { userLang: settings.languageMode ?? userLang, openInNewTab, historyEnabled, showHistory, showQuotes: hitokotoSource !== 'off' };
    for (const key of appearance) general[key] = settings[key] ?? localDefaults[key];
    const quotes = load(exportQuotes(quoteItems), { schema: JSON_SCHEMA });
    return header + '\n' + dump({ general, quotes }, { noRefs: true, lineWidth: -1 });
}

export function readBackup(text) {
    if (text.split(/\r?\n/, 1)[0] !== header) throw Error('header');
    const data = load(text, { schema: JSON_SCHEMA });
    const { general, quotes } = data;
    const height = general?.headerHeight;
    if (Object.keys(data).length !== 2 || !general || Object.keys(general).some(key => ![...flags, ...appearance, 'userLang'].includes(key)) ||
        ('colorMode' in general && !colorModes.includes(general.colorMode)) ||
        ('minimalMode' in general && typeof general.minimalMode !== 'boolean') ||
        ('minimalInk' in general && !['auto', 'white', 'black'].includes(general.minimalInk)) ||
        ('minimalOutline' in general && typeof general.minimalOutline !== 'boolean') ||
        ('headerDim' in general && (!Number.isInteger(general.headerDim) || general.headerDim < 0 || general.headerDim > 100)) ||
        ('headerInk' in general && !['auto', 'white', 'black'].includes(general.headerInk)) ||
        ('headerOutline' in general && typeof general.headerOutline !== 'boolean') ||
        (height !== undefined && height !== 0 && !(Number.isInteger(height) && height >= 120 && height <= 480)) ||
        !['auto', 'zh', 'en'].includes(general.userLang) || flags.some(key => typeof general[key] !== 'boolean') ||
        !quotes?.presets || !Array.isArray(quotes.sources) || !Array.isArray(quotes.quotes)) throw Error('schema');
    const plan = planImport(quoteHeader + '\n' + dump(quotes), defaultQuotes);
    const { openInNewTab, userLang, historyEnabled, showHistory, showQuotes } = general;
    return {
        local: { userLang, historyEnabled, showHistory, quoteItems: plan.next,
            ...Object.fromEntries(appearance.map(key => [key, general[key] ?? localDefaults[key]])),
            hitokotoSource: showQuotes ? localDefaults.hitokotoSource : 'off' },
        sync: { [syncKey]: openInNewTab }, origins: plan.origins,
    };
}

export async function restoreSettings(plan, revision) {
    const { sync } = chrome.storage;
    return navigator.locks.request('quoteQueue', async () => {
        const updateSync = Object.hasOwn(plan.sync, syncKey);
        const old = updateSync && await sync.get({ [syncKey]: false });
        if (updateSync) await sync.set(plan.sync);
        try {
            await writeSettings(plan.local, revision);
        } catch (error) {
            if (updateSync) await sync.set(old);
            throw error;
        }
    });
}
