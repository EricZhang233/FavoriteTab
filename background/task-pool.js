export const poolConfig = {
    reserve: 0, maximum: Infinity,
    lanes: ['quotes', 'wallpapers', 'icons', 'links', 'history', 'analysis'],
};

export function capacity(cores = globalThis.navigator?.hardwareConcurrency, config = poolConfig) {
    return Math.max(1, Math.min(config.maximum, (cores || 2) - config.reserve));
}

export function createPool(cores, config = poolConfig) {
    const limit = capacity(cores, config);
    const lanes = config.lanes.map(name => ({
        name, running: 0, peak: 0, completed: 0, cancelled: 0, failed: 0, wait: 0, started: 0, normal: new Set(), urgent: new Set(),
    }));
    let active = 0, cursor = 0, peak = 0;

    function drain() {
        while (active < limit) {
            let lane;
            for (let i = 0; i < lanes.length; i++) {
                const next = lanes[cursor];
                cursor = (cursor + 1) % lanes.length;
                if (next.urgent.size || next.normal.size) {
                    lane = next;
                    break;
                }
            }
            if (!lane) return;
            const queue = lane.urgent.size ? lane.urgent : lane.normal;
            const job = queue.values().next().value;
            queue.delete(job);
            job.detach();
            lane.running++;
            active++;
            peak = Math.max(active, peak);
            lane.peak = Math.max(lane.peak, lane.running);
            lane.wait += performance.now() - job.queued;
            lane.started++;
            Promise.resolve().then(() => job.signal?.aborted ? undefined : job.run()).then(value => {
                if (job.signal?.aborted) lane.cancelled++;
                else if (job.failed?.(value)) lane.failed++;
                else lane.completed++;
                job.resolve(value);
            }, error => {
                if (job.signal?.aborted) lane.cancelled++;
                else lane.failed++;
                job.reject(error);
            }).finally(() => {
                lane.running--;
                active--;
                drain();
            });
        }
    }

    function submit(name, run, { signal, urgent = false, failed } = {}) {
        const lane = lanes.find(item => item.name === name);
        let job;
        const promise = new Promise((resolve, reject) => {
            function cancel() {
                lane.cancelled++;
                lane.normal.delete(job);
                lane.urgent.delete(job);
                resolve();
            }
            job = { run, resolve, reject, signal, failed, queued: performance.now(), detach: () => signal?.removeEventListener('abort', cancel) };
            if (signal?.aborted) return cancel();
            signal?.addEventListener('abort', cancel, { once: true });
            (urgent ? lane.urgent : lane.normal).add(job);
            drain();
        });
        return { promise, promote() { if (lane.normal.delete(job)) lane.urgent.add(job); } };
    }

    const state = () => {
        const total = key => lanes.reduce((sum, lane) => sum + lane[key], 0);
        return { limit, active, peak, averageWaitMs: Math.round(total('wait') / (total('started') || 1)),
            lanes: lanes.map(({ normal, urgent, wait, started, ...stats }) =>
                ({ ...stats, averageWaitMs: Math.round(wait / (started || 1)), waiting: normal.size, urgent: urgent.size })) };
    };
    const demand = available => Math.max(0, Math.min(available, Math.max(1, limit - active)));
    return { submit, state, demand };
}

export const backgroundPool = createPool();

export function connectTasks(port) {
    if (!['history', 'links', 'analysis'].includes(port.name)) return;
    const running = new Map();
    const controller = new AbortController();
    const { signal } = controller;
    let remaining;
    port.onDisconnect.addListener(() => {
        controller.abort();
        for (const job of running.values()) job.resolve();
        running.clear();
    });
    port.onMessage.addListener(({ count, index, failed }) => {
        if (Number.isSafeInteger(count) && count > 0 && remaining === undefined) {
            remaining = count;
            for (let i = 0; i < count; i++) {
                backgroundPool.submit(port.name, () => new Promise((resolve, reject) => {
                    running.set(i, { resolve, reject });
                    port.postMessage({ index: i });
                }), { signal, urgent: port.name === 'analysis' }).promise.catch(() => {}).finally(() => {
                    if (!--remaining && !signal.aborted) port.postMessage({ done: true });
                });
            }
        } else {
            const job = running.get(index);
            running.delete(index);
            if (failed) job?.reject(Error('Page task failed'));
            else job?.resolve();
        }
    });
}
