import { bookmarkMessages } from '../settings/optionlang.js';

let timer;
let batch;
let running = false;
export const tr = (zh, en) => document.documentElement.lang === 'zh-CN' ||
    document.documentElement.lang === 'zh' ? zh : en;

function dismiss() {
    if (!batch) return;
    batch = null;
    clearTimeout(timer);
    document.getElementById('toast').hidden = true;
}

globalThis.window?.addEventListener?.('hashchange', dismiss);
globalThis.window?.addEventListener?.('pagehide', dismiss);
globalThis.document?.addEventListener?.('visibilitychange', () => {
    if (document.hidden) dismiss();
});

export function notify(message, undo, wrap = run => run()) {
    if (!undo) batch = null;
    else {
        batch ??= { steps: [], ids: new Map(), wrap };
        batch.steps.push(undo);
    }
    show(message);
}

function show(message) {
    const el = document.getElementById('toast');
    clearTimeout(timer);
    el.replaceChildren(document.createTextNode(message));
    if (batch) {
        const active = batch;
        const copy = bookmarkMessages[tr('zh', 'en')];
        for (const all of [false, true]) {
            const button = document.createElement('button');
            button.textContent = all ? copy.undoBatch + ' (' + active.steps.length + ')' : copy.undoStep;
            button.onclick = async () => {
                if (running || batch !== active) return;
                running = true;
                clearTimeout(timer);
                for (const control of el.querySelectorAll('button')) control.disabled = true;
                try {
                    await active.wrap(async () => {
                        do {
                            await active.steps.at(-1)(active.ids);
                            active.steps.pop();
                        } while (all && active.steps.length);
                    });
                    if (active !== batch) return;
                    if (!active.steps.length) batch = null;
                    show(tr('已撤销', 'Undone'));
                } catch (error) {
                    console.error(error);
                    if (active === batch) notify(copy.undoFailed);
                } finally {
                    running = false;
                }
            };
            el.append(button);
        }
    }
    el.hidden = false;
    timer = setTimeout(() => { batch = null; el.hidden = true; }, batch ? 12000 : 4500);
}

export function report(error, message = tr('操作失败，请重试。', 'Operation failed. Try again.')) {
    console.error(error);
    notify(message);
}

export function commands(event, entries) {
    event.preventDefault();
    const menu = document.getElementById('commands');
    menu.replaceChildren(...entries.map(([id, title, run]) => {
        const button = document.createElement('button');
        button.dataset.action = id;
        button.textContent = title;
        button.onclick = async () => {
            menu.hidePopover();
            try { await run(); } catch (error) { report(error); }
        };
        return button;
    }));
    menu.showPopover();
    menu.style.left = Math.max(0, Math.min(event.clientX, innerWidth - menu.offsetWidth)) + 'px';
    menu.style.top = Math.max(0, Math.min(event.clientY, innerHeight - menu.offsetHeight)) + 'px';
    menu.querySelector('button').focus();
}
