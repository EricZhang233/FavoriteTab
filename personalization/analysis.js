const idle = [];
let active = 0, timer;

navigator.serviceWorker.addEventListener('message', event => {
    const port = event.ports[0];
    if (!port || event.data?.type !== 'portrait' || !(event.data.blob instanceof Blob)) return;
    clearTimeout(timer);
    active++;
    const worker = idle.pop() ?? new Worker('./face-worker.js', { type: 'module' });
    let done = false;
    function finish(data) {
        if (done) return;
        done = true;
        clearTimeout(limit);
        worker.onmessage = worker.onerror = null;
        if (data) idle.push(worker);
        else worker.terminate();
        port.postMessage(data);
        port.close();
        if (!--active) timer = setTimeout(() => {
            for (const thread of idle.splice(0)) thread.terminate();
            window.close();
        }, 18000);
    }
    const limit = setTimeout(() => finish(null), 20000);
    port.onmessage = () => finish(null);
    worker.onmessage = event => finish(event.data);
    worker.onerror = () => finish(null);
    worker.postMessage(event.data.blob);
});
