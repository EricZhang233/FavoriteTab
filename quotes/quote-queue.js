import { transaction, result, pulse } from '../shared/database.js';
export const limit = 100;

export async function clearQuoteQueue() {
    const removed = await transaction(['queue'], 'readwrite', async store => {
        const count = await result(store.count());
        await result(store.clear());
        if (await result(store.count())) throw Error('queue.clear');
        return count;
    });
    await pulse('quoteQueueChanged', { event: 'clear', token: crypto.randomUUID() });
    return removed;
}

export function signature(item) {
    if (item.type === 'custom') return JSON.stringify(['custom', item.id, item.text, item.author]);
    return JSON.stringify(item.type === 'api' ? ['api', item.id, item.url] :
        ['builtin', item.id, item.filters ?? {}]);
}

export function quoteQueue(sources, signal, revision = '') {
    const valid = new Set(sources.map(signature));
    async function change(operation) {
        let event;
        const value = await transaction(['settings', 'queue'], 'readwrite', async (settings, store) => {
            const current = await result(settings.get('revision')) ?? '';
            if (signal.aborted || current !== revision) return null;
            return operation(store, type => { event = type; });
        });
        if (event) void pulse('quoteQueueChanged', { event, token: crypto.randomUUID() });
        return value;
    }
    const count = () => transaction(['queue'], 'readonly', store => result(store.count()));
    return {
        take: accept => change(async (store, changed) => {
            while (!signal.aborted) {
                const cursor = await result(store.openCursor());
                if (!cursor || signal.aborted) return null;
                const { quote, sourceKey } = cursor.value;
                await result(cursor.delete());
                changed('take');
                if (valid.has(sourceKey) && (!accept || accept(quote.text, sourceKey))) return quote;
            }
            return null;
        }),
        append: (item, quote) => change(async (store, changed) => {
            if (!valid.has(signature(item)) || !quote?.text?.trim() || await result(store.count()) >= limit) return false;
            if (await result(store.index('text').getKey(quote.text)) !== undefined || signal.aborted) return false;
            await result(store.add({ sourceKey: signature(item), quote, queuedAt: Date.now() }));
            changed('append');
            return true;
        }),
        count,
        full: async () => await count() >= limit,
    };
}

export async function loadQuote(signal, config, accept, onEmpty) {
    const enabled = config.quoteItems.filter(item => item.enabled);
    if (signal.aborted || config.hitokotoSource === 'off' || !enabled.length) return null;
    const queue = quoteQueue(enabled, signal, config.quoteRevision);
    let wake;
    const notify = () => wake();
    function changed(changes, area) {
        if (area === 'session' && changes.quoteQueueChanged?.newValue?.event === 'append') notify();
    }
    function request() {
        chrome.runtime.sendMessage({ type: 'refillQuotes' }).catch(() => {});
    }
    let requested = false, timer;
    const deadline = Date.now() + 30000;
    try {
        while (!signal.aborted) {
            const ready = new Promise(resolve => { wake = resolve; });
            if (!requested) {
                chrome.storage.onChanged.addListener(changed);
                signal.addEventListener('abort', notify, { once: true });
                globalThis.addEventListener?.('online', request);
            }
            const quote = await queue.take(accept);
            if (signal.aborted || quote) return signal.aborted ? null : quote;
            if (!requested) {
                onEmpty?.();
                request();
            }
            requested = true;
            if (Date.now() >= deadline) return null;
            timer = setTimeout(() => { request(); notify(); }, Math.min(5000, deadline - Date.now()));
            await ready;
            clearTimeout(timer);
        }
        return null;
    } finally {
        clearTimeout(timer);
        chrome.storage.onChanged.removeListener(changed);
        signal.removeEventListener('abort', notify);
        globalThis.removeEventListener?.('online', request);
    }
}
