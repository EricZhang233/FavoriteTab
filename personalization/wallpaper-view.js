import { readWallpaper, nextRefresh, position } from './wallpapers.js';
import { takeWallpaper } from './wallpaper-queue.js';
import { pulse } from '../shared/database.js';

const sender = crypto.randomUUID();
const pending = new Map();

function mount(slot, switchBackground) {
    const header = slot === 'header';
    const cover = slot === 'minimal';
    const onCard = header || cover;
    const host = onCard ? document.getElementById('hitokoto-container') : document.body;
    const layer = document.createElement('div');
    layer.className = 'wallpaper-layer';
    layer.setAttribute('aria-hidden', 'true');
    let generation = 0, arrivals = 0, timer, current, waiting = false, enabled = false;
    let lastWidth, lastHeight, layoutReady;
    function align(img, image) {
        const width = onCard ? host.clientWidth : innerWidth;
        const height = onCard ? host.clientHeight : innerHeight;
        if (current === image && width === lastWidth && height === lastHeight) return;
        lastWidth = width;
        lastHeight = height;
        position(img, image, width, height, cover);
    }
    if (cover) globalThis.addEventListener?.('resize', () => {
        lastWidth = undefined;
        if (current) align(layer.firstChild, current);
    });
    new ResizeObserver(() => {
        if (current) align(layer.firstChild, current);
    }).observe(host);
    async function render(opening = false) {
        if (!enabled) return;
        clearTimeout(timer);
        const turn = ++generation;
        let image = await readWallpaper(slot, true);
        if (turn !== generation) return;
        if (header && !image?.hydrogen && !current) enablePage(true);
        waiting = false;
        let prepared;
        async function decode(blob) {
            const img = new Image();
            img.alt = '';
            img.fetchPriority = 'high';
            img.src = URL.createObjectURL(blob);
            const backdrop = cover || (header && image.hydrogen) ? img.cloneNode() : null;
            try { await Promise.all([img.decode(), backdrop?.decode()]); } finally { URL.revokeObjectURL(img.src); }
            prepared = { img, backdrop };
        }
        if (image?.api && !image.pendingFraming && nextRefresh(image, opening) === 0 && (opening || !document.hidden)) {
            const before = arrivals;
            const next = await takeWallpaper(slot, image.id, sender, decode);
            if (turn !== generation) return;
            if (next === undefined) return load();
            waiting = next === null && !!image.minutes;
            if (waiting && before !== arrivals) return load(true);
            if (next) image = next;
            else prepared = undefined;
        } else if (opening && image?.api && !image.pendingFraming) {
            void pulse('wallpaperDemand', { slot, token: crypto.randomUUID() });
        }
        if (!image) {
            current = null;
            layer.remove();
            layer.replaceChildren();
            host.classList.remove('has-wallpaper');
            if (onCard) switchBackground(false);
            return;
        }
        if (current?.id !== image.id) {
            if (!prepared) await decode(image.blob);
            const { img, backdrop } = prepared;
            if (onCard && !current && layoutReady) await layoutReady;
            if (turn !== generation) return;
            align(img, image);
            current = image;
            layer.replaceChildren(img);
            host.prepend(layer);
            host.classList.add('has-wallpaper');
            if (onCard) switchBackground(backdrop);
        }
        const delay = image.pendingFraming && image.minutes ? Math.max(30000, nextRefresh(image, false)) : nextRefresh(image, false);
        if (!waiting && delay > 0) timer = setTimeout(() => load(), Math.min(2147483647, delay));
    }
    const load = opening => {
        if (!enabled) return;
        const task = render(opening).catch(() => {
            if (header && enabled && !current) switchBackground(false);
            console.warn('Wallpaper unavailable', slot);
        }).finally(() => {
            if (pending.get(slot) === task) pending.delete(slot);
        });
        pending.set(slot, task);
        return task;
    };
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'session') return;
        const changed = changes.wallpaperChanged?.newValue;
        if (changed?.slot === slot && changed.sender !== sender && (!changed.take || current?.minutes)) load();
        else if (changes.wallpaperReady?.newValue?.slot === slot) {
            arrivals++;
            if (waiting) load(true);
        }
    });
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && current?.minutes) load();
    });
    let first = true;
    return (active, layout) => {
        if (active === enabled) return;
        enabled = active;
        layoutReady = layout;
        if (active) {
            load(first);
            first = false;
        } else {
            generation++;
            pending.delete(slot);
            waiting = false;
            clearTimeout(timer);
            current = null;
            layer.remove();
            layer.replaceChildren();
            host.classList.remove('has-wallpaper');
        }
    };
}

let minimal;
const enablePage = mount('page');
const enableMinimal = mount('minimal', showBackdrop);
const background = document.createElement('div');
background.className = 'wallpaper-layer hydrogen-background';
background.setAttribute('aria-hidden', 'true');
const enableHeader = mount('header', showBackdrop);
function showBackdrop(backdrop) {
    enablePage(!minimal && !backdrop);
    document.body.classList.toggle('hydrogen', !!backdrop);
    if (backdrop) {
        background.replaceChildren(backdrop);
        document.body.prepend(background);
    } else {
        background.remove();
        background.replaceChildren();
    }
}

export async function displayWallpapers(value, layoutReady) {
    minimal = value;
    enablePage(false);
    enableMinimal(false);
    enableHeader(false);
    document.body.classList.remove('hydrogen');
    background.remove();
    background.replaceChildren();
    if (minimal) enableMinimal(true, layoutReady);
    else enableHeader(true, layoutReady);
    while (pending.size) await Promise.all(pending.values());
}
