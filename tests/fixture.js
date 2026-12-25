// Only served to loopback test frames. No browser data is accessed.
if (location.hostname === '127.0.0.1') {
    const event = () => {
        const listeners = new Set();
        return { addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn),
            emit: (...args) => listeners.forEach(fn => fn(...args)) };
    };
    const onChanged = event();
    function store(area) {
        const values = {};
        return {
            get: async defaults => ({ ...(typeof defaults === 'object' ? defaults : {}), ...values }),
            set: async patch => {
                Object.assign(values, patch);
                onChanged.emit(Object.fromEntries(Object.entries(patch).map(([k, newValue]) => [k, { newValue }])), area);
            },
        };
    }
    const links = Array.from({ length: 15 }, (_, i) => ({
        id: String(i + 2), index: i, parentId: '1', title: 'Example ' + i, url: 'https://example.org/' + (i % 8),
    }));
    let child = { id: '107', parentId: '106', index: 0, title: 'Leaf', url: 'https://example.org/leaf' };
    for (let level = 6; level >= 0; level--) {
        child = { id: String(100 + level), parentId: level ? String(99 + level) : '1',
            index: level ? 0 : links.length, title: 'Folder ' + level, children: [child] };
    }
    links.push(child);
    const tree = [{ id: '0', children: [{ id: '1', parentId: '0', folderType: 'bookmarks-bar', children: links }] }];
    const bookmarks = { getTree: async () => structuredClone(tree) };
    for (const name of ['onCreated','onRemoved','onChanged','onMoved','onChildrenReordered','onImportEnded']) bookmarks[name] = event();
    const now = Date.now();
    const visits = Array.from({ length: 450 }, (_, i) => ({
        url: 'https://sample.example/' + i, title: 'History ' + i, lastVisitTime: now - i * 30000,
    }));
    window.chrome = window.chrome || {};
    Object.assign(window.chrome, {
        storage: { onChanged, session: store('session'), sync: store('sync') },
        permissions: { request: async () => true },
        i18n: { getUILanguage: () => 'zh-CN' },
        runtime: { getManifest: () => ({ version: '2.0.0', manifest_version: 3, background: { type: 'module' } }),
            sendMessage: async () => ({}), getURL: () => location.origin + '/assets/icon.png' },
        windows: { getAll: async () => [{}] }, alarms: { get: async () => undefined },
        bookmarks, history: {
            onVisited: event(), onVisitRemoved: event(),
            search: async ({ startTime, endTime, maxResults }) => visits.filter(v =>
                v.lastVisitTime >= startTime && v.lastVisitTime < endTime).slice(0, maxResults),
            getVisits: async ({url}) => [{ visitTime: visits.find(v => v.url === url).lastVisitTime }],
        },
    });
    window.fetch = async url => {
        if (String(url).startsWith('https://microsoftedge.microsoft.com/addons/getproductdetailsbycrxid/')) {
            return Response.json({ crxId: url.split('/').pop(), version: '1.9.9' });
        }
        throw Error('Offline fixture');
    };
    window.addEventListener('error', e => parent.postMessage(e.message, location.origin));
    window.addEventListener('unhandledrejection', e => parent.postMessage(String(e.reason), location.origin));
}
