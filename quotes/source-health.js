export function refillDelay(count) {
    return count < 10 ? 1500 : count < 70 ? 5000 : 15000;
}

export function updateHealth(stats, id, success, duration, now = Date.now()) {
    const record = stats[id] ??= {
        requests: 0, successes: 0, duration: 0, failures: 0, retryAt: 0,
        added: 0, duplicate: 0, overflow: 0,
    };
    record.requests++;
    record.duration += duration;
    record.failures = success ? 0 : record.failures + 1;
    if (success) record.successes++;
    record.retryAt = record.failures < 3 ? 0 :
        now + Math.min(30, 2 ** Math.min(5, record.failures - 3)) * 60000;
}

export function eligibleSources(items, health, recent, online, now = Date.now()) {
    const ready = items.filter(item => item.type === 'custom' || online && !(health[item.id]?.retryAt > now));
    const fresh = ready.filter(item => item.type !== 'custom' || !recent.has(item.text));
    return fresh.length ? fresh : ready;
}
