import { transaction, result, pulse } from '../shared/database.js';
export const recentLimit = 100;

export async function recentTexts() {
    const entries = await transaction(['recent'], 'readonly', store => result(store.getAll()));
    return new Set(entries.map(entry => entry.text));
}

export async function recordShown({ text, source }, provider, sourceId) {
    const entry = { text, source: source ?? '', provider, sourceId, shownAt: Date.now() };
    await transaction(['recent'], 'readwrite', async store => {
        await result(store.add(entry));
        if (await result(store.count()) > recentLimit) {
            const first = await result(store.openCursor());
            first.delete();
        }
    });
    await pulse('quoteRecentChanged');
}

// A background tab may be discarded before the user ever sees its quote.
export function whenShown(signal, callback, page = document) {
    function check() {
        if (signal.aborted || page.hidden) return;
        page.removeEventListener('visibilitychange', check);
        callback();
    }
    if (signal.aborted) return;
    if (page.hidden) page.addEventListener('visibilitychange', check, { signal });
    else check();
}
