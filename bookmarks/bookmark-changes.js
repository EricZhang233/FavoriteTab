import { flatten, moveNode, validateWrite } from './tree.js';

function assertSame(a, b) {
    if (JSON.stringify(a) !== JSON.stringify(b)) throw Error('Bookmark changed');
}

const position = n => [n.id, n.parentId, n.index, n.title, n.url];
const details = n => n.url === undefined ? { title: n.title } : { title: n.title, url: n.url };

async function current(node) {
    const [live] = await chrome.bookmarks.get(node.id);
    assertSame(position(live), position(node));
    return live;
}

function resolveId(ids, id) {
    while (ids.has(id)) id = ids.get(id);
    return id;
}

async function restore(node, parentId, index, ids, restored) {
    const existing = restored.get(node.id);
    const created = existing ? (await chrome.bookmarks.get(existing))[0]
        : await chrome.bookmarks.create({ ...details(node), parentId, index });
    if (existing) {
        if (created?.parentId !== parentId) throw Error('Bookmark changed');
        assertSame(details(created), details(node));
    }
    restored.set(node.id, created.id);
    if (created.id !== node.id) ids.set(node.id, created.id);
    for (const child of node.children ?? []) await restore(child, created.id, undefined, ids, restored);
}

export async function removeBookmark(node, { requireDuplicate = false } = {}) {
    const api = chrome.bookmarks;
    const tree = await api.getTree();
    validateWrite(tree, node, null, true);
    if (requireDuplicate && (!node.url || !flatten(tree).some(other => other.id !== node.id && other.url === node.url))) {
        throw Error('No remaining duplicate');
    }
    await current(node);
    if (node.url === undefined) await api.removeTree(node.id);
    else await api.remove(node.id);
    const restored = new Map();
    return async (ids = new Map()) => {
        const parentId = resolveId(ids, node.parentId);
        validateWrite(await api.getTree(), null, parentId);
        const index = Math.min(node.index, (await api.getChildren(parentId)).length);
        await restore(node, parentId, index, ids, restored);
    };
}

export async function changeBookmark(node, parentId, changes = {}, anchor, after) {
    const api = chrome.bookmarks;
    validateWrite(await api.getTree(), node, parentId);
    await current(node);
    const edit = Object.keys(changes).length > 0;
    const move = parentId !== node.parentId || anchor !== undefined;
    if (!edit && !move) return;
    let last = node;
    if (edit) last = await api.update(node.id, changes);
    try {
        if (move) {
            await current(last);
            last = await moveNode(node, parentId, anchor, after);
        }
    } catch (error) {
        if (edit) {
            await current(last);
            await api.update(node.id, details(node));
        }
        throw error;
    }
    return async (ids = new Map()) => {
        const id = resolveId(ids, node.id);
        const original = resolveId(ids, node.parentId);
        const destination = resolveId(ids, parentId);
        const live = await current({ ...last, id, parentId: destination });
        validateWrite(await api.getTree(), live, original);
        if (move) {
            const siblings = await api.getChildren(original);
            const index = Math.min(siblings.length, node.index + Number(parentId === node.parentId && last.index < node.index));
            await api.move(id, { parentId: original, index });
        }
        if (edit) {
            try { await api.update(id, details(node)); }
            catch (error) {
                if (move) await api.move(id, { parentId: destination, index: last.index });
                throw error;
            }
        }
    };
}

export async function sortFolder(parentId, locale) {
    const api = chrome.bookmarks;
    validateWrite(await api.getTree(), null, parentId);
    const before = await api.getChildren(parentId);
    if (before.some(item => item.unmodifiable || item.folderType)) throw Error('Managed folder');
    const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
    const sorted = [...before].sort((a, b) => Number(a.url !== undefined) - Number(b.url !== undefined) ||
        collator.compare(a.title, b.title));
    if (sorted.every((item, i) => before[i] === item)) return;
    async function reorder(start, end, parentId) {
        const state = [...start];
        const verify = async () => {
            const keys = items => items.map(({ id, title, url }) => [id, title, url]);
            assertSame(keys(await api.getChildren(parentId)), keys(state));
        };
        async function apply(order) {
            for (const [index, node] of order.entries()) {
                if (state[index].id === node.id) continue;
                await verify();
                await api.move(node.id, { parentId, index });
                state.splice(index, 0, ...state.splice(state.findIndex(n => n.id === node.id), 1));
            }
        }
        await verify();
        try { await apply(end); }
        catch (error) {
            await verify();
            await apply(start);
            throw error;
        }
    }
    await reorder(before, sorted, parentId);
    return (ids = new Map()) => {
        const remap = item => ({ ...item, id: resolveId(ids, item.id) });
        return reorder(sorted.map(remap), before.map(remap), resolveId(ids, parentId));
    };
}
