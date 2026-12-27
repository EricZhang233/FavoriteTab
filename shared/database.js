export const databaseName = 'FavoriteTab';
export const schema = 1;
let connection;

function open() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(databaseName, schema);
        request.onupgradeneeded = () => {
            const db = request.result;
            db.createObjectStore('settings');
            const queue = db.createObjectStore('queue', { autoIncrement: true });
            queue.createIndex('text', 'quote.text', { unique: true });
            const recent = db.createObjectStore('recent', { autoIncrement: true });
            recent.createIndex('text', 'text');
            const icons = db.createObjectStore('icons', { keyPath: 'key' });
            icons.createIndex('expires', 'expires');
        };
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            const db = request.result;
            db.onversionchange = () => { db.close(); connection = null; };
            db.onclose = () => { connection = null; };
            resolve(db);
        };
    });
}

export function database() {
    return connection ??= open().catch(error => { connection = null; throw error; });
}

export function result(request) {
    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

// Only await requests on this transaction inside work. Network I/O stays outside.
export async function transaction(names, mode, work) {
    const db = await database();
    const tx = db.transaction(names, mode);
    const done = new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error ?? Error('Transaction aborted'));
    });
    try {
        const value = await work(...names.map(name => tx.objectStore(name)));
        await done;
        return value;
    } catch (error) {
        try { tx.abort(); } catch {}
        await done.catch(() => {});
        throw error;
    }
}

export function pulse(key, value = crypto.randomUUID()) {
    // Changes wake the worker and other views without broadcasting the data.
    return globalThis.chrome?.storage?.session?.set({ [key]: value }).catch(console.error);
}

export function readSettings() {
    return transaction(['settings'], 'readonly', async store =>
        (await result(store.get('preferences'))) ?? {});
}

export function storePreferences(settings, queue, previous, patch) {
    const state = { ...previous, ...patch };
    if (Object.hasOwn(patch, 'quoteItems')) {
        state.quoteRevision = crypto.randomUUID();
        queue.clear();
        settings.put(state.quoteRevision, 'revision');
    }
    settings.put(state, 'preferences');
}

export async function writeSettings(patch, expectedRevision) {
    const reset = Object.hasOwn(patch, 'quoteItems');
    const stores = reset ? ['settings', 'queue'] : ['settings'];
    await transaction(stores, 'readwrite', async (settings, queue) => {
        const previous = await result(settings.get('preferences')) ?? {};
        if (expectedRevision !== undefined && (previous.quoteRevision ?? '') !== expectedRevision) throw Error('stale');
        storePreferences(settings, queue, previous, patch);
    });
    await pulse('settingsChanged', { keys: Object.keys(patch), token: crypto.randomUUID() });
}

export function snapshot() {
    return transaction(['settings', 'queue', 'recent'], 'readonly', async (settings, queue, recent) => {
        const [prefs, entries, history] = await Promise.all([
            result(settings.get('preferences')), result(queue.getAll()), result(recent.getAll()),
        ]);
        return { ...prefs, quoteQueue: entries, quoteRecent: history.reverse() };
    });
}
