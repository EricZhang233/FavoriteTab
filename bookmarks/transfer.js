const kinds = ['bookmarks-bar', 'other', 'mobile'];
const escape = text => String(text ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function roots(tree) {
    return tree[0].children.map((node, i) => ({ ...node, kind: node.folderType ?? kinds[i] }))
        .filter(node => !node.unmodifiable && kinds.includes(node.kind));
}

export function bookmarkHtml(tree) {
    const lines = ['<!DOCTYPE NETSCAPE-Bookmark-file-1>', '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
        '<META HTTP-EQUIV="Content-Security-Policy" CONTENT="default-src \'none\'">', '<TITLE>Bookmarks</TITLE>', '<H1>Bookmarks</H1>'];
    function write(nodes, indent) {
        lines.push(indent + '<DL><p>');
        for (const node of nodes) {
            const title = escape(node.title);
            const date = node.dateAdded ? ' ADD_DATE="' + Math.floor(node.dateAdded / 1000) + '"' : '';
            const start = indent + '    <DT>';
            if (node.url != null) {
                lines.push(start + '<A HREF="' + escape(node.url) + '"' + date + '>' + title + '</A>');
            } else {
                const bar = node.kind === 'bookmarks-bar' ? ' PERSONAL_TOOLBAR_FOLDER="true"' : '';
                const root = node.kind ? ' DATA-FAVORITETAB-ROOT="' + node.kind + '"' : '';
                lines.push(start + '<H3' + bar + root + date + '>' + title + '</H3>');
                write(node.children ?? [], indent + '    ');
            }
        }
        lines.push(indent + '</DL><p>');
    }
    write(roots(tree), '');
    return lines.join('\n');
}

export function parseBookmarks(text) {
    const template = document.createElement('template');
    template.innerHTML = text;
    const list = template.content.querySelector('dl');
    if (!list) throw Error('format');
    let skipped = 0;
    function read(dl, depth) {
        if (depth > 100) throw Error('depth');
        const items = [];
        let folder;
        for (const tag of dl.querySelectorAll('h3,a,dl')) {
            if (tag.parentElement?.closest('dl') !== dl) continue;
            if (tag.localName === 'dl') {
                if (!folder) throw Error('structure');
                folder.children = read(tag, depth + 1);
                folder = null;
                continue;
            }
            const title = tag.textContent;
            if (tag.localName === 'h3') {
                folder = { title, children: [] };
                if (!depth) {
                    const kind = tag.dataset.favoritetabRoot;
                    if (kinds.includes(kind)) folder.kind = kind;
                    else if (tag.getAttribute('personal_toolbar_folder')?.toLowerCase() === 'true') folder.kind = kinds[0];
                }
                items.push(folder);
            } else {
                folder = null;
                try {
                    const url = new URL(tag.getAttribute('href'));
                    if (!['http:', 'https:', 'ftp:', 'file:', 'edge:', 'chrome:', 'about:'].includes(url.protocol)) throw Error();
                    items.push({ title, url: url.href });
                } catch { skipped++; }
            }
        }
        return items;
    }
    const items = read(list, 0);
    if (!items.length) throw Error('empty');
    return { items, skipped };
}

export function bookmarkPlan(tree, archive) {
    const targets = roots(tree);
    const bar = targets.find(t => t.kind === kinds[0]) ?? targets[0];
    const loose = targets.find(t => t.kind === 'other') ?? bar;
    const groups = new Map();
    for (const item of archive.items) {
        const target = targets.find(t => item.kind ? t.kind === item.kind : item.children && item.title && t.title === item.title);
        const dest = target ?? loose;
        if (!dest) throw Error('destination');
        if (!groups.has(dest.id)) groups.set(dest.id, { dest, items: [] });
        const items = groups.get(dest.id).items;
        if (target) for (const child of item.children) items.push(child);
        else items.push(item);
    }
    return [...groups.values()].filter(group => group.items.length);
}

function signature(nodes) {
    return JSON.stringify(nodes, ['id', 'title', 'url', 'children', 'unmodifiable']);
}

export function bookmarkStats(groups, replace) {
    let added = 0, skipped = 0, removed = 0;
    const count = nodes => nodes.reduce((n, item) => n + 1 + count(item.children ?? []), 0);
    function plan(items, existing) {
        const urls = new Set(existing.map(node => node.url).filter(Boolean));
        const folders = new Map();
        for (const node of existing) if (node.children && !node.unmodifiable) {
            if (!folders.has(node.title)) folders.set(node.title, []);
            folders.get(node.title).push(node);
        }
        const steps = [];
        for (const item of items) {
            if (item.children) {
                const match = folders.get(item.title)?.shift();
                if (!match) added++;
                steps.push({ title: item.title, id: match?.id, children: plan(item.children, match?.children ?? []) });
            } else if (!replace && urls.has(item.url)) skipped++;
            else {
                urls.add(item.url);
                added++;
                steps.push(item);
            }
        }
        return steps;
    }
    const tasks = groups.map(({ dest, items }) => {
        if (replace) removed += count(dest.children);
        return { dest, steps: plan(items, replace ? [] : dest.children) };
    });
    return { tasks, added, skipped, removed };
}

export async function importBookmarks(api, stats, progress) {
    const writes = new Map();
    async function check(dest, created = new Set()) {
        const [live] = await api.getSubTree(dest.id);
        if (signature(live.children.filter(item => !created.has(item.id))) !== signature(dest.children)) throw Error('changed');
        if (created.size) {
            const verify = (node, parentId) => {
                const expected = writes.get(node.id);
                if (!expected || expected.parentId !== parentId || expected.title !== node.title || expected.url !== node.url) throw Error('changed');
                for (const child of node.children ?? []) verify(child, node.id);
                if ((node.children?.length ?? 0) !== expected.count) throw Error('changed');
            };
            const byId = new Map(live.children.map(child => [child.id, child]));
            for (const id of created) {
                const item = byId.get(id);
                if (!item) throw Error('changed');
                verify(item, dest.id);
            }
        }
    }
    async function append(parentId, steps, created) {
        for (const step of steps) {
            let id = step.id;
            if (!id) {
                const node = await api.create({ parentId, title: step.title, ...(step.url ? { url: step.url } : {}) });
                id = node.id;
                writes.set(id, { parentId, title: node.title, url: node.url, count: step.children?.length ?? 0 });
                created?.add(id);
                progress();
            }
            if (step.children) await append(id, step.children);
        }
    }
    async function removeOriginal(item, parentId) {
        const [live] = await api.getSubTree(item.id);
        if (!live || live.parentId !== parentId || signature(live) !== signature(item)) throw Error('changed');
        for (const child of item.children ?? []) await removeOriginal(child, item.id);
        if (item.children) {
            const [folder] = await api.getSubTree(item.id);
            if (!folder || folder.parentId !== parentId || folder.title !== item.title || folder.children.length) throw Error('changed');
        }
        await api.remove(item.id);
    }
    const staged = [];
    for (const { dest } of stats.tasks) await check(dest);
    try {
        for (const { dest, steps } of stats.tasks) {
            const created = new Set();
            await append(dest.id, steps, created);
            staged.push({ dest, created });
        }
        if (!stats.removed) return;
        for (const { dest, created } of staged) await check(dest, created);
    } catch (error) {
        let rolledBack = 0;
        for (const [id, expected] of [...writes].reverse()) {
            try {
                const [live] = await api.getSubTree(id);
                if (live?.parentId !== expected.parentId || live.title !== expected.title ||
                    live.url !== expected.url || live.children?.length) continue;
                await api.remove(id);
                rolledBack++;
            } catch (failure) { console.warn('Bookmark rollback', failure.name); }
        }
        throw Object.assign(new Error(error.message, { cause: error }), { rolledBack });
    }
    for (const { dest } of staged) {
        for (const item of dest.children) await removeOriginal(item, dest.id);
    }
}
