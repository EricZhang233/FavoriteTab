import { historyPages } from './history.js';

const format = 'FavoriteTab.history.v1';

export async function historyArchive(api, progress) {
    const pages = historyPages(api);
    const visits = [];
    while (!pages.done) {
        const rows = await pages.next(1000);
        visits.push(...rows);
        progress(visits.length);
    }
    return JSON.stringify({ format, visits });
}

export async function historyPlan(api, text) {
    const data = JSON.parse(text);
    if (data?.format !== format || !Array.isArray(data.visits)) throw Error('format');
    const unique = new Map();
    for (const row of data.visits) {
        if (typeof row?.url !== 'string' || !Number.isFinite(row.lastVisitTime)) throw Error('format');
        let address;
        try { address = new URL(row.url); } catch { continue; }
        if (!['http:', 'https:'].includes(address.protocol) || address.username || address.password) continue;
        const url = address.href;
        unique.set(url, Math.max(unique.get(url) ?? 0, row.lastVisitTime));
    }
    const pages = historyPages(api);
    while (unique.size && !pages.done) {
        for (const row of await pages.next(1000)) unique.delete(row.url);
    }
    const urls = [...unique.keys()].sort((a, b) => unique.get(a) - unique.get(b));
    return { urls, skipped: data.visits.length - urls.length };
}

export async function importHistory(api, urls, progress) {
    for (const url of urls) {
        if ((await api.getVisits({ url })).length) continue;
        await api.addUrl({ url });
        progress();
    }
}
