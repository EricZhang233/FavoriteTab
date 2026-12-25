import test from 'node:test';
import assert from 'node:assert/strict';

test('undo runs newest first and separates batches on navigation, hiding and expiration', async t => {
    const win = new EventTarget();
    const doc = new EventTarget();
    let controls = [];
    const toast = {
        replaceChildren() { controls = []; },
        append(button) { controls.push(button); },
        querySelectorAll() { return controls; },
    };
    globalThis.window = win;
    globalThis.document = Object.assign(doc, {
        documentElement: { lang: 'zh' },
        getElementById: () => toast,
        createTextNode: value => value,
        createElement: () => ({}),
    });
    t.after(() => {
        delete globalThis.window;
        delete globalThis.document;
    });
    let expire;
    t.mock.method(globalThis, 'setTimeout', fn => { expire = fn; });
    const { notify } = await import('../shared/actions.js');
    const order = [];
    const add = n => notify('changed', async () => order.push(n));
    add(1);
    add(2);
    add(3);
    await controls[0].onclick();
    assert.deepEqual(order, [3]);
    assert.match(controls[1].textContent, /\(2\)/);
    await controls[1].onclick();
    assert.deepEqual(order, [3, 2, 1]);
    add(4);
    win.dispatchEvent(new Event('hashchange'));
    assert.equal(toast.hidden, true);
    add(5);
    doc.hidden = true;
    doc.dispatchEvent(new Event('visibilitychange'));
    doc.hidden = false;
    add(6);
    expire();
    assert.equal(toast.hidden, true);
    add(7);
    await controls[1].onclick();
    assert.deepEqual(order, [3, 2, 1, 7]);
});
