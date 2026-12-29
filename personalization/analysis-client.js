import { analyzePortraits } from './anime-faces.js';

let opening;
async function getHost() {
    const url = chrome.runtime.getURL('personalization/analysis.html');
    const find = async () => (await clients.matchAll({ type: 'window', includeUncontrolled: true }))
        .find(client => client.url === url);
    const existing = await find();
    if (existing) return existing;
    await chrome.offscreen.createDocument({
        url, reasons: ['WORKERS'], justification: 'Run wallpaper framing and favicon processing in dedicated workers.'
    });
    return find();
}

export function workerHost() {
    return opening ??= getHost().finally(() => { opening = undefined; });
}

export async function analyzeInWorker(blob, signal) {
    if (!chrome.offscreen || !globalThis.clients) return analyzePortraits(blob);
    try {
        const host = await workerHost();
        signal.throwIfAborted();
        if (!host) return analyzePortraits(blob);
        const data = await new Promise(resolve => {
            const { port1, port2 } = new MessageChannel();
            function finish(value) {
                clearTimeout(timer);
                signal.removeEventListener('abort', cancel);
                port1.close();
                resolve(value);
            }
            function cancel() {
                port1.postMessage('cancel');
                finish(null);
            }
            const timer = setTimeout(cancel, 21000);
            signal.addEventListener('abort', cancel, { once: true });
            port1.onmessage = event => finish(event.data);
            try { host.postMessage({ type: 'portrait', blob }, [port2]); }
            catch { cancel(); }
        });
        if (data) return data;
    } catch (error) {
        signal.throwIfAborted();
        console.warn('Wallpaper worker unavailable', error.name);
    }
    signal.throwIfAborted();
    return analyzePortraits(blob);
}
