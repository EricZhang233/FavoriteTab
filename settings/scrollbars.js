const areas = 'main, aside, dialog, textarea, pre, .poetry, #dev-entries, #dev-recent, #dev-icon-list, #dev-wallpaper-list, #dev-events, #dev-items';
let active, timer, drag, frame;

function hide() {
    if (drag) return;
    clearTimeout(timer);
    active = null;
    for (const bar of bars) bar.thumb.classList.remove('visible');
}

function createBar(horizontal) {
    const thumb = document.createElement('div');
    thumb.className = 'scroll-thumb';
    thumb.setAttribute('aria-hidden', 'true');
    const bar = { horizontal, thumb };
    const point = event => horizontal ? event.clientX : event.clientY;
    const offset = horizontal ? 'scrollLeft' : 'scrollTop';
    thumb.onpointerdown = event => {
        if (!active || !event.isPrimary || event.button !== 0 || !bar.scale) return;
        event.preventDefault();
        thumb.setPointerCapture(event.pointerId);
        thumb.classList.add('dragging');
        drag = { bar, start: point(event), offset: active[offset] };
    };
    thumb.onpointermove = event => {
        if (drag?.bar === bar && event.isPrimary) active[offset] = drag.offset + (point(event) - drag.start) * bar.scale;
    };
    thumb.onlostpointercapture = () => {
        thumb.classList.remove('dragging');
        drag = null;
        if (active) show(active);
    };
    thumb.onpointerenter = () => clearTimeout(timer);
    thumb.onpointerleave = () => { if (active && !drag) show(active); };
    thumb.addEventListener('wheel', event => {
        if (!active || event.ctrlKey) return;
        event.preventDefault();
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? active.clientHeight : 1;
        active.scrollBy(event.deltaX * unit, event.deltaY * unit);
    }, { passive: false });
    return bar;
}

const bars = [createBar(false), createBar(true)];

function draw() {
    frame = 0;
    if (!active) return;
    const rect = active.getBoundingClientRect();
    if (!rect.height || !rect.width || getComputedStyle(active).visibility === 'hidden') return hide();
    let left = rect.left + active.clientLeft, top = rect.top + active.clientTop;
    let right = left + active.clientWidth, bottom = top + active.clientHeight;
    for (let parent = active.parentElement?.closest(areas); parent; parent = parent.parentElement?.closest(areas)) {
        const bounds = parent.getBoundingClientRect();
        left = Math.max(left, bounds.left);
        right = Math.min(right, bounds.right);
        top = Math.max(top, parent.matches('main') ? parent.querySelector('h1').getBoundingClientRect().bottom : bounds.top);
        bottom = Math.min(bottom, bounds.bottom);
    }
    const width = right - left, height = bottom - top;
    if (width <= 0 || height <= 0) return hide();
    const vertical = active.scrollHeight > active.clientHeight, horizontal = active.scrollWidth > active.clientWidth;
    for (const bar of bars) {
        const { thumb, horizontal: x } = bar;
        const view = x ? active.clientWidth : active.clientHeight;
        const range = (x ? active.scrollWidth : active.scrollHeight) - view;
        const track = (x ? width : height) - 6 - (vertical && horizontal ? 8 : 0);
        const length = Math.min(track - 4, Math.max(26, track * view / (range + view)));
        if (range <= 0 || length <= 0) {
            thumb.classList.remove('visible');
            continue;
        }
        bar.scale = range / (track - length);
        const start = 3 + (x ? active.scrollLeft : active.scrollTop) / bar.scale;
        Object.assign(thumb.style, {
            left: left + (x ? start : width - 10) + 'px',
            top: top + (x ? height - 10 : start) + 'px',
            width: (x ? length : 10) + 'px',
            height: (x ? 10 : length) + 'px'
        });
        thumb.classList.add('visible');
    }
}

function show(area) {
    if (drag && area !== active) return;
    if (active !== area) {
        active = area;
        const parent = area.closest('dialog') ?? document.body;
        for (const { thumb } of bars) if (thumb.parentNode !== parent) parent.append(thumb);
    }
    clearTimeout(timer);
    timer = setTimeout(hide, 900);
    if (!frame) frame = requestAnimationFrame(draw);
}

document.addEventListener('scroll', event => {
    if (event.target.matches?.(areas)) show(event.target);
}, true);
document.addEventListener('pointermove', event => {
    if (drag || event.pointerType === 'touch' || event.target.classList.contains('scroll-thumb')) return;
    for (let area = event.target.closest(areas); area; area = area.parentElement?.closest(areas)) {
        const rect = area.getBoundingClientRect();
        if ((rect.right - event.clientX <= 12 && area.scrollHeight > area.clientHeight) ||
            (rect.bottom - event.clientY <= 12 && area.scrollWidth > area.clientWidth)) {
            show(area);
            break;
        }
    }
});
window.addEventListener('resize', hide);
window.addEventListener('hashchange', hide);
document.addEventListener('close', hide, true);
document.documentElement.classList.add('floating-scrollbars');
