export function flatten(nodes) {
    return nodes.flatMap(node => [node, ...flatten(node.children ?? [])]);
}

// A dialog or drag can outlive its bookmark snapshot when another tab edits the tree.
export function validateWrite(tree, target, parentId, deleting = false) {
    const nodes = new Map(flatten(tree).map(node => [node.id, node]));
    if (target) {
        const live = nodes.get(target.id);
        if (!live || live.unmodifiable || live.folderType || live.parentId === tree[0].id ||
            live.parentId !== target.parentId || live.url !== target.url || live.title !== target.title) {
            throw Error('Bookmark changed. Reopen the editor.');
        }
        if (deleting && target.url === undefined) {
            const snapshot = root => flatten([root]).map(n => [n.id, n.parentId, n.title, n.url]);
            if (JSON.stringify(snapshot(live)) !== JSON.stringify(snapshot(target))) {
                throw Error('Folder contents changed. Review before deleting.');
            }
        }
    }
    if (deleting) return;
    const parent = nodes.get(parentId);
    if (!parent || parent.url !== undefined || parent.unmodifiable || parentId === tree[0].id ||
        (target && flatten([nodes.get(target.id)]).some(node => node.id === parentId))) {
        throw Error('Invalid destination folder');
    }
}

export async function moveNode(item, parentId, anchor, after = false) {
    if (flatten([item]).some(node => node.id === parentId || node.id === anchor)) {
        throw Error('Invalid move');
    }
    const destination = { parentId };
    if (anchor) {
        const siblings = await chrome.bookmarks.getChildren(parentId);
        const index = siblings.findIndex(node => node.id === anchor);
        if (index < 0) throw Error('Destination changed');
        destination.index = index + Number(after);
    }
    return chrome.bookmarks.move(item.id, destination);
}
