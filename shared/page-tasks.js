export async function pageTasks(name, items, work, signal) {
    if (!items.length || signal?.aborted) return;
    const runtime = globalThis.chrome?.runtime;
    if (!runtime?.connect || !runtime.id) {
        for (const item of items) {
            if (signal?.aborted) return;
            await work(item);
        }
        return;
    }
    const port = runtime.connect({ name });
    let stopped = false;
    return new Promise((resolve, reject) => {
        function finish(error) {
            if (stopped) return;
            stopped = true;
            signal?.removeEventListener('abort', cancel);
            port.disconnect();
            if (error) reject(error);
            else resolve();
        }
        const cancel = () => finish();
        signal?.addEventListener('abort', cancel, { once: true });
        port.onDisconnect.addListener(() => finish(Error('Task pool disconnected')));
        port.onMessage.addListener(async ({ index, done }) => {
            if (stopped) return;
            if (done) return finish();
            try {
                await work(items[index]);
                if (stopped) return;
                port.postMessage({ index });
            } catch (error) {
                if (!stopped) {
                    finish(error);
                }
            }
        });
        port.postMessage({ count: items.length });
    });
}
