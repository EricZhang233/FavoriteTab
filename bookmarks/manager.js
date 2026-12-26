import { gapTarget } from './drop.js';
import { visibleRoots } from './bookmarks.js';
import { commands, report, notify } from '../shared/actions.js';
import { changeBookmark, removeBookmark, sortFolder } from './bookmark-changes.js';
import { flatten, validateWrite } from './tree.js';

const get = id => document.getElementById(id);
const editor = get('editor');
const api = chrome.bookmarks;
const name = get('name'), url = get('url'), parent = get('parent');

export function createManager(grid, folders, refresh) {
    let roots, index, home, zh, dragged, busy = false;
    const tr = (cn, en) => zh ? cn : en;
    const tile = event => event.target.closest('.bookmark-tile');
    const editable = node => node && node.parentId !== home && !node.unmodifiable && !node.folderType;

    function view(tree, lang) {
        zh = lang === 'zh';
        roots = tree[0].children;
        home = tree[0].id;
        index = new Map(flatten(roots).map(node => [node.id, node]));
        return visibleRoots(tree);
    }

    async function run(operation) {
        if (busy) return;
        busy = true;
        try {
            const undo = await operation();
            if (undo) notify(tr('收藏已更新', 'Bookmarks updated'), undo, async runUndo => {
                if (busy) throw Error('Busy');
                busy = true;
                try { await runUndo(); } finally { busy = false; await refresh(); }
            });
        } catch (error) {
            report(error, tr('操作未完成，请检查当前收藏夹。', 'Operation incomplete. Check your bookmarks.'));
        } finally {
            await refresh();
            busy = false;
        }
    }

    function showEditor(action, title, target, location) {
        const editing = action === 'edit';
        const creating = action === 'add' || action === 'folder';
        const isLink = action === 'add' || (editing && target.url !== undefined);
        if (!creating && !editable(target)) return;
        const excluded = new Set(editing ? flatten([target]).map(node => node.id) : []);
        parent.replaceChildren();
        function appendFolders(nodes, path = '') {
            for (const node of nodes) {
                if (node.url || node.unmodifiable || excluded.has(node.id)) continue;
                const label = path + (node.title || '…');
                parent.add(new Option(label, node.id));
                appendFolders(node.children ?? [], label + ' / ');
            }
        }
        appendFolders(roots);
        const bar = roots.find(node => node.folderType === 'bookmarks-bar') ?? roots[0];
        const destination = editing ? target.parentId : location ?? bar?.id;
        if (editing || [...parent.options].some(option => option.value === destination)) parent.value = destination;
        get('nameLabel').textContent = tr('名称', 'Name');
        get('urlLabel').textContent = tr('网址', 'URL');
        get('parentLabel').textContent = tr('位置', 'Location');
        get('cancel').textContent = tr('取消', 'Cancel');
        get('heading').textContent = title;
        get('submit').textContent = tr('保存', 'Save');
        name.value = editing ? target.title : '';
        url.value = editing ? target.url ?? '' : '';
        url.setCustomValidity('');
        url.parentElement.hidden = url.disabled = !isLink;
        editor.querySelector('form').onsubmit = event => {
            event.preventDefault();
            const details = { title: editing ? name.value : name.value.trim() };
            if (isLink) {
                if (!URL.canParse(url.value) || ['javascript:', 'data:', 'vbscript:'].includes(new URL(url.value).protocol)) {
                    url.setCustomValidity(tr('请输入有效网址', 'Enter a valid URL'));
                    url.reportValidity();
                    return;
                }
                details.url = url.value;
            }
            editor.close();
            const parentId = parent.value;
            run(async () => {
                if (editing) {
                    const changes = {};
                    if (details.title !== target.title) changes.title = details.title;
                    if (isLink && details.url !== target.url) changes.url = details.url;
                    const undo = await changeBookmark(target, parentId, changes);
                    if (parentId !== target.parentId) folders.id = parentId;
                    return undo;
                } else {
                    validateWrite(await api.getTree(), null, parentId);
                    await api.create({ ...details, parentId });
                    folders.id = parentId;
                }
            });
        };
        editor.showModal();
        name.focus();
    }

    url.oninput = () => url.setCustomValidity('');
    get('cancel').onclick = () => editor.close();
    document.addEventListener('contextmenu', event => {
        if (document.body.classList.contains('minimal') && !event.target.closest('#collections')) return;
        if (!roots || busy || editor.open || event.shiftKey || event.target.closest('#hitokoto-container, #commands, #toast, #history')) return;
        const location = event.target.closest('.folder-panel')?.dataset.folderId;
        const item = tile(event);
        const target = item && index.get(item.dataset.id);
        if (item && !editable(target)) return;
        event.preventDefault();
        const actions = item ? {
            edit: tr('编辑', 'Edit'),
            remove: tr('删除', 'Delete'),
        } : {
            add: tr('添加收藏', 'Add bookmark'),
            folder: tr('新建文件夹', 'New folder'),
            sort: tr('按名称排序', 'Sort by name'),
        };
        commands(event, Object.entries(actions).map(([action, title]) => [action, title, () => {
            if (action === 'remove') return run(() => removeBookmark(target));
            if (action !== 'sort') return showEditor(action, title, target, location);
            const id = location ?? (roots.find(node => node.folderType === 'bookmarks-bar') ?? roots[0]).id;
            return run(() => sortFolder(id, zh ? 'zh' : 'en'));
        }]));
    });

    function resetDrop() {
        grid.removeAttribute('data-drop');
        grid.querySelector('[data-drop]')?.removeAttribute('data-drop');
    }
    grid.ondragstart = event => {
        const id = tile(event)?.dataset.id;
        if (busy || !editable(index.get(id))) return event.preventDefault();
        const item = index.get(id);
        dragged = { item, excluded: new Set(flatten([item]).map(node => node.id)) };
        event.dataTransfer.clearData();
        event.dataTransfer.setData('text/plain', index.get(id).title);
        event.dataTransfer.effectAllowed = 'move';
    };
    grid.ondragend = () => { dragged = null; resetDrop(); };
    function backgroundTarget(event) {
        const panel = event.target.closest('.folder-panel');
        const container = panel ?? grid;
        const y = event.clientY;
        const bounds = container.getBoundingClientRect();
        if (y < bounds.top || event.target.closest('dialog, #commands, #hitokoto-container, #toast, #history')) return;
        const parent = panel ? index.get(panel.dataset.folderId) :
            roots.find(node => node.folderType === 'bookmarks-bar') ?? roots[0];
        if (!parent || parent.unmodifiable || dragged.excluded.has(parent.id)) return;

        // Only compare siblings in this panel. System folders cannot be sorting anchors.
        const cells = [];
        for (const el of container.querySelectorAll(':scope > .bookmark-tile')) {
            const node = index.get(el.dataset.id);
            if (editable(node)) cells.push({ el, node, rect: el.getBoundingClientRect() });
        }
        const gap = gapTarget(cells, event.clientX, y);
        if (gap) {
            const { el, node } = gap.cell;
            if (dragged.excluded.has(node.id)) return;
            return { el, mode: gap.after ? 'after' : 'before', parentId: node.parentId, anchor: node.id };
        }
        const last = cells.filter(cell => cell.node.parentId === parent.id).at(-1);
        return { el: last?.el ?? container, mode: last ? 'after' : 'empty', parentId: parent.id };
    }

    function destination(event) {
        if (!dragged) return;
        const el = tile(event);
        if (!el) return backgroundTarget(event);
        const node = index.get(el.dataset.id);
        if (!node || node.unmodifiable || dragged.excluded.has(node.id)) return;
        const rect = el.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width;
        if (!node.url && (!editable(node) || (x > 0.22 && x < 0.78))) {
            return { el, mode: 'inside', parentId: node.id };
        }
        if (editable(node)) {
            return { el, mode: x < 0.5 ? 'before' : 'after', parentId: node.parentId, anchor: node.id };
        }
    }

    document.addEventListener('dragover', event => {
        if (!dragged) return;
        resetDrop();
        const target = destination(event);
        if (!target) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        target.el.dataset.drop = target.mode;
    });
    document.addEventListener('drop', event => {
        if (!dragged) return;
        event.preventDefault();
        const target = destination(event);
        const { item } = dragged;
        resetDrop();
        dragged = null;
        if (!target) return;
        const { parentId, anchor, mode } = target;
        run(async () => {
            const undo = await changeBookmark(item, parentId, {}, anchor, mode === 'after');
            if (mode === 'inside') folders.id = parentId;
            return undo;
        });
    });
    return { view };
}
