import { loadIcon, iconSize } from '../icons/icons.js';
import { bookmarkMessages } from '../shared/messages.js';

export function visibleRoots(tree) {
    const roots = tree[0]?.children ?? [];
    const typed = roots.some(node => node.folderType);
    return roots.flatMap((node, index) => {
        const bar = typed ? node.folderType === 'bookmarks-bar' : index === 0;
        return bar && node.children ? node.children : [node];
    });
}

function renderTiles(container, nodes, settings, required, open) {
    const fragment = document.createDocumentFragment();
    for (const node of nodes) {
        const folder = !node.url;

        const tile = document.createElement(folder ? 'button' : 'a');
        tile.dataset.id = node.id;
        tile.draggable = true;
        tile.className = 'bookmark-tile';
        const label = document.createElement('span');
        label.textContent = tile.title = node.title || bookmarkMessages[settings.userLang].unnamed;
        if (folder) {
            tile.classList.add('folder');
            tile.setAttribute('aria-expanded', 'false');
            tile.onclick = () => open(node);
            fragment.append(tile);
        } else {
            if (!URL.canParse(node.url)) continue;
            const url = new URL(node.url);
            if (['javascript:', 'data:', 'vbscript:'].includes(url.protocol)) continue;
            tile.href = url.href;
            tile.target = settings.openInNewTab ? '_blank' : '_self';
            tile.rel = 'noopener noreferrer';
            const image = new Image();
            image.alt = '';
            image.draggable = false;
            image.loading = 'lazy';
            image.referrerPolicy = 'no-referrer';
            loadIcon(image, url, { required });
            tile.append(image);
            fragment.append(tile);
        }
        tile.append(label);
    }
    container.replaceChildren(fragment);
}

export function folderPath(nodes, id) {
    if (!id) return [];
    for (const node of nodes) {
        if (node.url) continue;
        if (node.id === id) return [node];
        const rest = folderPath(node.children ?? [], id);
        if (rest.length) return [node, ...rest];
    }
    return [];
}

export function shadeMix(depth) {
    const extra = Math.max(0, depth - 4);
    return 100 * extra / (extra + 12);
}

export function createGrid(grid) {
    const levels = [];
    const state = { id: null, render };
    let settings;

    const cssSize = parseFloat(getComputedStyle(grid).getPropertyValue('--icon-size'));
    let required = cssSize * devicePixelRatio;

    function warmIcons() {
        chrome.runtime.sendMessage({ type: 'warmIcons', size: iconSize(required, 1) })
            .catch(error => console.warn('Bookmark icon warmup', error.name));
    }
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'session' && changes.iconCacheResume) warmIcons();
    });

    function watchDensity() {
        const media = matchMedia('(resolution: ' + devicePixelRatio + 'dppx)');
        media.addEventListener('change', () => {
            watchDensity();
            const next = cssSize * devicePixelRatio;
            if (next === required) return;
            required = next;
            for (const previous of grid.querySelectorAll('a.bookmark-tile img')) {
                const url = new URL(previous.parentElement.href);
                const image = previous.cloneNode(false);
                image.removeAttribute('src');
                previous.replaceWith(image);
                loadIcon(image, url, { required });
            }
            warmIcons();
        }, { once: true });
    }
    watchDensity();

    function align() {
        for (const { container, tile, panel } of levels) {
            const columns = getComputedStyle(container).gridTemplateColumns.split(' ').length;
            const index = Array.prototype.indexOf.call(container.children, tile);
            const row = String(Math.floor(index / columns) + 2);
            if (panel.style.gridRowStart !== row) panel.style.gridRowStart = row;
            const rect = tile.getBoundingClientRect();
            const center = rect.left + rect.width / 2 - panel.getBoundingClientRect().left;
            panel.style.setProperty('--tip-x', center + 'px');
        }
    }
    let lastWidth;
    new ResizeObserver(([entry]) => {
        if (lastWidth === entry.contentRect.width) return;
        lastWidth = entry.contentRect.width;
        if (levels.length) requestAnimationFrame(align);
    }).observe(grid);

    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let motion;

    function finishMotion() {
        if (!motion) return;
        const { animation, complete } = motion;
        motion = null;
        animation.onfinish = null;
        if (animation.playState !== 'finished') animation.finish();
        complete?.();
    }

    function animatePanel(panel, closing, previousHeight = 0) {
        const height = panel.offsetHeight;
        if (reduced.matches || !height) return;
        const gap = parseFloat(getComputedStyle(panel.parentElement).rowGap) || 0;
        const start = {
            marginBottom: (previousHeight ? previousHeight - height : -height - gap) + 'px',
            opacity: 0,
            clipPath: previousHeight ? 'inset(-15px 0 0 0)' : 'inset(-15px 0 100% 0)',
            transform: 'translateY(-5px)',
        };
        const end = {
            marginBottom: '0px', opacity: 1,
            clipPath: 'inset(-15px 0 0 0)', transform: 'translateY(0)',
        };
        const animation = panel.animate([start, end], {
            duration: closing ? 155 : 215,
            direction: closing ? 'reverse' : 'normal',
            easing: closing ? 'cubic-bezier(.4,0,.8,.5)' : 'cubic-bezier(.2,.75,.25,1)',
        });
        motion = { animation };
        animation.onfinish = finishMotion;
        return motion;
    }

    function closeLevel(depth, focus = false) {
        finishMotion();
        if (!levels[depth]) return;
        const { panel, tile } = levels[depth];
        if (focus) tile.focus({ preventScroll: true });
        const closing = animatePanel(panel, true);
        if (!closing) return collapse(depth);
        panel.inert = true;
        closing.complete = () => collapse(depth);
    }

    function collapse(depth) {
        const removed = levels.splice(depth);
        for (const { tile, panel } of removed) {
            tile.classList.remove('open');
            tile.setAttribute('aria-expanded', 'false');
            tile.removeAttribute('aria-controls');
            panel.remove();
        }
        state.id = levels.at(-1)?.node.id ?? null;

    }

    function open(container, node, depth, interactive = true) {
        if (interactive) finishMotion();
        const old = levels[depth];
        if (old?.node.id === node.id) return closeLevel(depth);
        const oldHeight = old?.panel.offsetHeight;
        const oldRow = old?.panel.style.gridRowStart;
        collapse(depth);
        const tile = container.querySelector(':scope > [data-id="' + CSS.escape(node.id) + '"]');
        const panel = document.createElement('section');
        panel.id = 'folder-panel-' + depth;
        panel.className = 'folder-panel grid-container';
        panel.dataset.folderId = node.id;
        panel.dataset.level = depth + 1;
        panel.style.setProperty('--shade-mix', shadeMix(depth) + '%');
        panel.setAttribute('aria-label', tile.title);
        tile.classList.add('open');
        tile.setAttribute('aria-expanded', 'true');
        tile.setAttribute('aria-controls', panel.id);
        renderTiles(panel, node.children ?? [], settings, required, child => open(panel, child, depth + 1));
        if (!panel.childElementCount) {
            panel.textContent = bookmarkMessages[settings.userLang].empty;
        }
        container.append(panel);
        levels.push({ container, tile, panel, node });
        state.id = node.id;
        if (!interactive) return;
        align();
        const sameRow = oldRow === panel.style.gridRowStart;
        const first = panel.firstElementChild ?? panel;
        if (first.getBoundingClientRect().bottom > innerHeight) first.scrollIntoView({ block: 'nearest' });
        if (tile.getBoundingClientRect().top < 0) tile.scrollIntoView({ block: 'start' });
        animatePanel(panel, false, sameRow ? oldHeight : 0);
    }

    document.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !levels.length || document.querySelector('dialog[open], :popover-open')) return;
        event.preventDefault();
        closeLevel(levels.length - 1, true);
    });

    function render(nodes, preferences) {
        finishMotion();
        const focus = document.activeElement?.dataset.id;
        settings = preferences;
        const path = folderPath(nodes, state.id);
        collapse(0);
        renderTiles(grid, nodes, settings, required, node => open(grid, node, 0));
        warmIcons();
        path.forEach((node, depth) => open(levels.at(-1)?.panel ?? grid, node, depth, false));
        align();
        if (focus) grid.querySelector('[data-id="' + CSS.escape(focus) + '"]')?.focus({ preventScroll: true });
    }
    return state;
}
