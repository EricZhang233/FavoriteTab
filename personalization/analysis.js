const idle = [];
let active = 0, timer;

navigator.serviceWorker.addEventListener('message', event => {
    const port = event.ports[0];
    const type = event.data?.type;
    if (!port || !(type === 'portrait' && event.data.blob instanceof Blob || type === 'siteIcon' && typeof event.data.key === 'string')) return;
    clearTimeout(timer);
    active++;
    let worker;
    let done = false;
    function finish(data) {
        if (done) return;
        done = true;
        clearTimeout(limit);
        if (worker) {
            worker.onmessage = worker.onerror = null;
            if (data) idle.push(worker);
            else worker.terminate();
        }
        port.postMessage(data);
        port.close();
        if (!--active) timer = setTimeout(() => {
            for (const thread of idle.splice(0)) thread.terminate();
            window.close();
        }, 18000);
    }
    const limit = setTimeout(() => finish(null), 20000);
    port.onmessage = () => finish(null);
    try {
        worker = idle.pop() ?? new Worker(new URL('../background/compute-worker.js', import.meta.url), { type: 'module' });
        worker.onmessage = event => finish(event.data);
        worker.onerror = () => finish(null);
        worker.postMessage(event.data);
    } catch { finish(null); }
});
