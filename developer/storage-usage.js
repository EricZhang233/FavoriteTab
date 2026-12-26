export async function storageUsage(manager = navigator.storage, storage = chrome.storage) {
    async function measure(read) {
        try {
            const value = await read();
            return Number.isFinite(value) && value >= 0 ? value : null;
        } catch {
            return null;
        }
    }
    const [origin, local, sync, session] = await Promise.all([
        measure(async () => (await manager.estimate()).usage),
        ...['local', 'sync', 'session'].map(area => measure(() => storage[area].getBytesInUse(null))),
    ]);
    const total = [origin, local, sync].includes(null) ? null : origin + local + sync;
    return { total, origin, local, sync, session };
}

export function formatUsage(bytes) {
    if (bytes === null) return '—';
    const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
    let value = bytes, index = 0;
    while (value >= 1024 && index < units.length - 1) {
        value /= 1024;
        index++;
    }
    return value.toLocaleString(undefined, { maximumFractionDigits: 2 }) + ' ' + units[index];
}
