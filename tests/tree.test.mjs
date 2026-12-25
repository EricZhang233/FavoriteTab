import test from 'node:test';
import assert from 'node:assert/strict';
import { moveNode, validateWrite } from '../bookmarks/tree.js';
import { gapTarget } from '../bookmarks/drop.js';

const nodes = [{ id: 'folder', children: [{ id: 'child' }] }, { id: 'other' }];

function fixture() {
    const link = { id: 'l', title: 'Test', url: 'https://example.org/', parentId: '7' };
    let folder = link;
    for (let i = 7; i > 0; i--) {
        folder = { id: String(i), title: 'Test', parentId: i === 1 ? 'bar' : String(i - 1), children: [folder] };
    }
    const dest = { id: 'dest', title: 'Test', parentId: 'bar', children: [] };
    const bar = { id: 'bar', parentId: '0', folderType: 'bookmarks-bar', children: [folder, dest] };
    return { tree: [{ id: '0', children: [bar] }], folder, dest, link };
}

test('same-name links cannot be destinations, even seven levels down', () => {
    const { tree, folder, dest, link } = fixture();
    assert.throws(() => validateWrite(tree, dest, link.id), /destination/);
    assert.throws(() => validateWrite(tree, folder, '7'), /destination/);
    assert.throws(() => validateWrite(tree, null, link.id), /destination/);
    validateWrite(tree, null, '7');
    validateWrite(tree, link, dest.id);
});

test('moving a seven-level folder writes only its ID and new parent', async () => {
    const { tree, folder, dest } = fixture();
    const original = structuredClone(tree);
    const calls = [];
    globalThis.chrome = { bookmarks: { move: async (...args) => calls.push(args) } };
    validateWrite(tree, folder, dest.id);
    await moveNode(folder, dest.id);
    assert.deepEqual(calls, [['1', { parentId: 'dest' }]]);
    assert.deepEqual(tree, original);
});

test('reject stale edits and deletion when nested contents changed', () => {
    const { tree, folder, link } = fixture();
    const original = structuredClone(folder);
    validateWrite(tree, original, null, true);
    const oldLink = structuredClone(link);
    link.url = 'https://example.com/changed';
    assert.throws(() => validateWrite(tree, oldLink, 'dest'), /changed/);
    assert.throws(() => validateWrite(tree, original, null, true), /contents changed/);
    assert.throws(() => validateWrite(tree, { ...folder, url: link.url }, 'dest'), /changed/);
});

test('reject cycles and anchors inside selected folders before writing', async () => {
    await assert.rejects(moveNode(nodes[0], 'child'), /Invalid move/);
    await assert.rejects(moveNode(nodes[0], 'parent', 'child'), /Invalid move/);
});

test('single bookmark sorting works on either side of an anchor', async () => {
    const siblings = ['a','b','c','d'].map(id => ({ id }));
    const item = siblings[0];
    globalThis.chrome = { bookmarks: {
        getChildren: async () => siblings,
        move: async (id, { index, parentId }) => {
            assert.equal(parentId, 'bar');
            const previous = siblings.findIndex(node => node.id === id);
            const [node] = siblings.splice(previous, 1);
            siblings.splice(index > previous ? index - 1 : index, 0, node);
        },
    } };
    await moveNode(item, 'bar', 'd', true);
    assert.equal(siblings.map(n => n.id).join(''), 'bcda');
    await moveNode(item, 'bar', 'b');
    assert.equal(siblings.map(n => n.id).join(''), 'abcd');
    await assert.rejects(moveNode(item, 'bar', 'missing'), /Destination changed/);
});

test('moving to a folder appends one item', async () => {
    const moved = [];
    globalThis.chrome = { bookmarks: { move: async (id, dest) => moved.push([id, dest]) } };
    await moveNode(nodes[0], 'empty');
    assert.deepEqual(moved, [['folder', { parentId: 'empty' }]]);
});

test('grid gaps insert between siblings; trailing space appends', () => {
    const cells = [[0, 0], [115, 0], [0, 65]].map(([left, top]) => ({
        rect: { left, top, right: left + 100, bottom: top + 50 },
    }));
    assert.deepEqual(gapTarget(cells, 108, 20), { cell: cells[1], after: false });
    assert.deepEqual(gapTarget(cells, 30, 57), { cell: cells[2], after: false });
    assert.deepEqual(gapTarget(cells, 240, 25), { cell: cells[1], after: true });
    assert.equal(gapTarget(cells, 150, 85), null);
    assert.equal(gapTarget(cells, 10, 300), null);
    assert.equal(gapTarget([], 10, 10), null);
});
