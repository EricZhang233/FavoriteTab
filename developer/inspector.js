import { database, readSettings, result, transaction } from '../shared/database.js';
import { normalize, syncKey, withPresets } from '../shared/settings.js';
import { presets } from '../quotes/hitokoto.js';

export async function storePage(name, offset, size) {
    return transaction([name], 'readonly', async store => {
        const total = await result(store.count());
        const indexes = Array.from(store.indexNames, key => {
            const { name, keyPath, unique, multiEntry } = store.index(key);
            return { name, keyPath, unique, multiEntry };
        });
        const rows = [];
        if (total > offset) await new Promise((resolve, reject) => {
            const cursor = store.openCursor();
            let skip = offset;
            cursor.onerror = () => reject(cursor.error);
            cursor.onsuccess = () => {
                const item = cursor.result;
                if (!item) return resolve();
                if (skip) {
                    item.advance(skip);
                    skip = 0;
                    return;
                }
                rows.push({ key: item.key, value: item.value });
                if (rows.length === size) resolve();
                else item.continue();
            };
        });
        return { name, keyPath: store.keyPath, autoIncrement: store.autoIncrement, indexes, total, offset, rows };
    });
}

async function effectiveSettings() {
    const [prefs, sync] = await Promise.all([readSettings(), chrome.storage.sync.get(syncKey)]);
    return normalize({ ...prefs, quoteItems: withPresets(prefs.quoteItems), openInNewTab: sync[syncKey] });
}

const readers = {
    'runtime.getManifest': () => chrome.runtime.getManifest(),
    'runtime.getPlatformInfo': () => chrome.runtime.getPlatformInfo(),
    'runtime.getContexts': () => chrome.runtime.getContexts({}),
    'permissions.getAll': () => chrome.permissions.getAll(),
    'serviceWorker': () => chrome.runtime.sendMessage({ type: 'workerState' }),
    'alarms.getAll': () => chrome.alarms.getAll(),
    'environment': () => ({
        userAgent: navigator.userAgent, languages: navigator.languages, uiLanguage: chrome.i18n.getUILanguage(),
        online: navigator.onLine, devicePixelRatio, innerWidth, innerHeight,
        dateTime: Intl.DateTimeFormat().resolvedOptions(), timeOrigin: performance.timeOrigin,
        navigation: performance.getEntriesByType('navigation'),
    }),
    'navigator.storage.estimate': () => navigator.storage.estimate(),
    'navigator.locks': () => navigator.locks.query(),
    'storage.sync': () => chrome.storage.sync.get(null),
    'storage.session': () => chrome.storage.session.get(null),
    'settings.effective': effectiveSettings,
    'quotes.presets': () => presets,
};

export function setupInspector(root) {
    const panels = [];
    function add(title, read, size) {
        const section = document.createElement('details');
        const heading = document.createElement('summary');
        heading.textContent = title;
        const output = document.createElement('pre');
        const actions = document.createElement('div');
        actions.className = 'actions';
        let offset = 0, revision = 0;
        const button = (label, delta) => {
            const el = document.createElement('button');
            el.textContent = label;
            el.onclick = () => { offset += delta; refresh(); };
            actions.append(el);
            return el;
        };
        const back = size && button('←', -size);
        const next = size && button('→', size);
        button('↻', 0);
        async function refresh() {
            const current = ++revision;
            if (!section.open) {
                output.textContent = '';
                offset = 0;
                return;
            }
            if (size) back.disabled = next.disabled = true;
            output.textContent = '…';
            try {
                const data = await read(offset);
                if (current !== revision) return;
                if (size) {
                    back.disabled = offset === 0;
                    next.disabled = offset + size >= data.total;
                }
                output.textContent = JSON.stringify(data, null, 2) ?? 'undefined';
            } catch (error) {
                if (current === revision) output.textContent = error.stack || String(error);
            }
        }
        section.append(heading, actions, output);
        section.ontoggle = refresh;
        root.append(section);
        panels.push({ section, refresh });
    }
    for (const [name, read] of Object.entries(readers)) add(name, read);
    database().then(db => {
        for (const name of db.objectStoreNames) {
            const size = name === 'icons' ? 5 : 25;
            add('IndexedDB.' + name, offset => storePage(name, offset, size), size);
        }
    }).catch(error => add('IndexedDB', () => String(error)));
    return {
        refresh() { for (const panel of panels) if (panel.section.open) panel.refresh(); },
        close() { for (const panel of panels) panel.section.open = false; },
    };
}
