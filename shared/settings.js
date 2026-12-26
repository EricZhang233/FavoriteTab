import { readSettings, writeSettings } from './database.js';
import { defaultQuotes } from '../quotes/hitokoto.js';

import { colorModes } from '../personalization/color-mode.js';

export const localDefaults = {
    userLang: 'auto', hitokotoSource: 'https://hitokoto.cn/', showHistory: true, historyEnabled: true,
    quoteItems: defaultQuotes, quoteRevision: '', headerHeight: 0, minimalMode: false,
    headerDim: 40, headerInk: 'white', headerOutline: true, colorMode: 'system',
    minimalInk: 'auto', minimalOutline: true,
};

export function normalize(values, language = globalThis.chrome?.i18n?.getUILanguage?.() || navigator.language) {
    const languageMode = ['zh', 'en'].includes(values.userLang) ? values.userLang : 'auto';
    return {
        openInNewTab: values.openInNewTab === true,
        showHistory: values.showHistory !== false,
        historyEnabled: values.historyEnabled !== false,
        minimalMode: values.minimalMode === true,
        minimalInk: ['auto', 'black', 'white'].includes(values.minimalInk) ? values.minimalInk : localDefaults.minimalInk,
        minimalOutline: values.minimalOutline !== false,
        colorMode: colorModes.includes(values.colorMode) ? values.colorMode : localDefaults.colorMode,
        headerDim: Number.isInteger(values.headerDim) && values.headerDim >= 0 && values.headerDim <= 100 ? values.headerDim : localDefaults.headerDim,
        headerInk: ['auto', 'black', 'white'].includes(values.headerInk) ? values.headerInk : localDefaults.headerInk,
        headerOutline: values.headerOutline !== false,
        headerHeight: Number.isInteger(values.headerHeight) && values.headerHeight >= 120 && values.headerHeight <= 480 ? values.headerHeight : 0,
        languageMode,
        userLang: languageMode === 'auto' ? (/^zh(?:[-_]|$)/i.test(language) ? 'zh' : 'en') : languageMode,
        hitokotoSource: values.hitokotoSource === 'off' ? 'off' : localDefaults.hitokotoSource,
        quoteRevision: values.quoteRevision ?? '',
        quoteItems: Array.isArray(values.quoteItems) ? values.quoteItems : localDefaults.quoteItems,
    };
}

export function withPresets(items) {
    if (!Array.isArray(items)) return defaultQuotes;
    const existing = new Map(items.filter(item => item.type === 'builtin').map(item => [item.id, item]));
    return [...defaultQuotes.map(item => existing.get(item.id) ?? item),
        ...items.filter(item => item.type !== 'builtin')];
}

export const syncKey = 'favoriteTab.openInNewTab';

export async function observeSettings(render) {
    const { sync, onChanged } = chrome.storage;
    let local, remote, generation = 0;
    const show = () => {
        if (local && remote !== undefined) render(normalize({ ...local, openInNewTab: remote }));
    };
    async function reload() {
        const current = ++generation;
        const values = await readSettings();
        if (current !== generation) return;
        const same = local && (values.quoteRevision ?? '') === local.quoteRevision;
        local = { ...localDefaults, ...values, quoteItems: same ? local.quoteItems : withPresets(values.quoteItems) };
        show();
    }
    globalThis.addEventListener?.('languagechange', () => {
        if (local?.userLang === 'auto') show();
    });
    onChanged.addListener((changes, area) => {
        if (area === 'sync' && changes[syncKey]) {
            remote = changes[syncKey].newValue ?? false;
            show();
        }
        if (area === 'session' && changes.settingsChanged) {
            reload();
        }
    });
    await Promise.all([reload(), sync.get({ [syncKey]: false }).then(values => {
        if (remote !== undefined) return;
        remote = values[syncKey] ?? false;
        show();
    })]);
}

export function saveSetting(key, value, expectedRevision) {
    if (key === 'openInNewTab') return chrome.storage.sync.set({ [syncKey]: value === true || value === 'true' });
    return writeSettings({ [key]: value }, expectedRevision);
}
