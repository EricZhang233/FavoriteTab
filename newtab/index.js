import { notify, commands, report, tr } from '../shared/actions.js';
import { homeMessages } from '../shared/messages.js';
import { setScrollStart } from '../shared/scrollbar.js';
import { displayWallpapers } from '../personalization/wallpaper-view.js';
import { setupMinimalScroll } from '../personalization/minimal-scroll.js';
import { setupContrast } from '../personalization/header-contrast.js';
import { startClock } from '../shared/clock.js';
import { createManager } from '../bookmarks/manager.js';
import { applyColorMode } from '../personalization/color-mode.js';
import { observeSettings, saveSetting } from '../shared/settings.js';
import { createGrid } from '../bookmarks/bookmarks.js';
import { recordShown, whenShown } from '../quotes/quote-recent.js';
import { loadQuote, signature } from '../quotes/quote-queue.js';
import { quoteLineLimit } from '../quotes/quote-layout.js';
import { welcomePending } from './onboarding.js';
const copy = () => homeMessages[tr('zh', 'en')];


startClock(document.querySelector('#local-clock'));
const grid = document.querySelector('#bookmarks');
let updateHistory, historyModule;
function scheduleHistory() {
    if (updateHistory) return updateHistory(settings);
    if (historyModule || !settings.historyEnabled) return;
    historyModule = import('../history/history.js').then(({ createHistory }) => {
        updateHistory = createHistory();
        updateHistory(settings);
    }).catch(error => report(error, copy().historyError));
}

const folders = createGrid(grid);
const controls = createManager(grid, folders, refresh);
let settings, nodes, quoteRequest, timer;
let revision = 0;

const quoteText = document.querySelector('#hitokoto-text');
const lineProbe = document.querySelector('#quote-line-probe');
function syncLineHeight() {
    const height = lineProbe.getBoundingClientRect().height;
    if (height > 0) quoteText.style.setProperty('--quote-line-height', height + 'px');
}
syncLineHeight();
new ResizeObserver(() => requestAnimationFrame(syncLineHeight)).observe(lineProbe);
function saveMetrics(values) {
    chrome.storage.session.set(values).catch(error => console.warn('Session metrics', error));
}
let layoutWidth;
new ResizeObserver(([entry]) => {
    const width = entry.contentRect.width;
    if (!width || layoutWidth === width) return;
    layoutWidth = width;
    const style = getComputedStyle(quoteText);
    const font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
    saveMetrics({ quoteLayout: { width, font } });
    if (settings && !fitsHeight(style)) requestAnimationFrame(() => showQuote(settings));
}).observe(quoteText);

let waitingForQuote = false;
function recoverQuote() {
    if (waitingForQuote && settings && !document.hidden) showQuote(settings);
}
window.addEventListener('online', recoverQuote);
document.addEventListener('visibilitychange', recoverQuote);
chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes.quoteQueueChanged?.newValue?.event === 'append') recoverQuote();
});

function showQuote(config, onEmpty) {
    waitingForQuote = false;
    return updateQuote(config, onEmpty).catch(error => {
        if (error.name !== 'AbortError') report(error, copy().unavailable);
    });
}

function fitsHeight(style = getComputedStyle(quoteText)) {
    return quoteText.offsetHeight <= quoteLineLimit * parseFloat(style.lineHeight) + 1;
}

function fitsPage(value) {
    const previous = quoteText.textContent;
    quoteText.textContent = value;
    const fits = fitsHeight();
    quoteText.textContent = previous;
    return fits;
}

let displayed;
quoteText.addEventListener('contextmenu', event => {
    const quote = displayed;
    if (!quote || event.shiftKey) return;
    commands(event, [
        ['copy', copy().copy, async () => {
            await navigator.clipboard.writeText(quote.text);
            notify(copy().copied);
        }],
        ['save', copy().save, async () => {
            if (settings.quoteItems.some(item => item.type === 'custom' && item.text === quote.text)) {
                return notify(copy().exists);
            }
            if (quote.text.length > 500 || quote.source?.length > 120) throw Error('Quote exceeds storage limits');
            const item = { id: crypto.randomUUID(), type: 'custom', text: quote.text, author: quote.source || '', enabled: true };
            await saveSetting('quoteItems', [...settings.quoteItems, item], settings.quoteRevision);
            notify(copy().saved);
        }],
    ]);
});

async function updateQuote(config, onEmpty) {
    const started = performance.now();
    displayed = null;
    const source = config.hitokotoSource;
    quoteRequest?.abort();
    const request = quoteRequest = new AbortController();
    const text = document.querySelector('#hitokoto-text');
    const author = document.querySelector('#hitokoto-from');
    const placeholder = '\u3000';
    text.textContent = author.textContent = source === 'off' ? '' : placeholder;
    if (source === 'off') return;
    let provider, sourceId;
    const quote = await loadQuote(request.signal, config, (value, key) => {
        if (!fitsPage(value)) return false;
        const item = config.quoteItems.find(candidate => signature(candidate) === key);
        sourceId = item?.id;
        provider = item?.type === 'api' ? item.title || new URL(item.url).hostname :
            item?.type === 'builtin' ? item.id : '';
        return true;
    }, onEmpty);
    if (request.signal.aborted) return;
    if (!quote) {
        waitingForQuote = config.quoteItems.some(item => item.enabled);
        return;
    }
    displayed = quote;
    saveMetrics({ quoteReadyMs: Math.round(performance.now() - started) });
    text.textContent = quote.text;
    author.textContent = quote.source ? '—— ' + quote.source : placeholder;
    whenShown(request.signal, () => {
        if (fitsHeight()) recordShown(quote, provider, sourceId).catch(error => report(error, copy().recentError));
    });
}

let firstBookmarkReady;
function render() {
    if (!settings || !nodes) return;
    const started = performance.now();
    const visible = controls.view(nodes, settings.userLang);
    folders.render(visible, settings);
    firstBookmarkReady ??= Math.round(performance.now());
    saveMetrics({ bookmarkMetrics: {
        count: visible.length, ms: +(performance.now() - started).toFixed(2),
        ready: firstBookmarkReady,
    } });

}

async function refresh() {
    const current = ++revision;
    try {
        const tree = await chrome.bookmarks.getTree();
        if (current !== revision) return;
        nodes = tree;
        render();
    } catch (error) {
        if (nodes) report(error, copy().stale);
        else grid.textContent = copy().read;
    }
}

const { onCreated, onRemoved, onChanged, onMoved, onChildrenReordered, onImportEnded } = chrome.bookmarks;
for (const event of [onCreated, onRemoved, onChanged, onMoved, onChildrenReordered, onImportEnded]) {
    event.addListener(() => {
        clearTimeout(timer);
        timer = setTimeout(refresh, 100);
    });
}
function updateScrollBoundary() {
    const root = document.documentElement;
    const range = root.scrollHeight - root.clientHeight;
    root.classList.toggle('near-bottom', range > 0 && scrollY > range / 2);
}
window.addEventListener('scroll', updateScrollBoundary, { passive: true });
window.addEventListener('resize', updateScrollBoundary);
new ResizeObserver(updateScrollBoundary).observe(document.body);
updateScrollBoundary();

const card = document.getElementById('hitokoto-container');
const { updateContrast, onTravel } = setupContrast(card);
const minimalScroll = setupMinimalScroll(card, setScrollStart, onTravel);
const reveal = () => document.body.classList.remove('starting');
let resolveFirstQuote;
const firstQuote = new Promise(resolve => { resolveFirstQuote = resolve; });
const startupTimeout = setTimeout(() => {
    resolveFirstQuote();
    reveal();
}, 250);
if (await welcomePending().catch(() => false)) {
    clearTimeout(startupTimeout);
    location.replace('newtab/welcome.html');
} else await observeSettings(next => {
    const modeChanged = settings?.minimalMode !== next.minimalMode;
    document.body.classList.toggle('minimal', next.minimalMode);
    if (modeChanged) {
        if (settings || next.minimalMode) window.scrollTo(0, 0);
        const started = performance.now();
        displayWallpapers(next.minimalMode, firstQuote).then(() => {
            const elapsed = Math.round(performance.now() - started);
            if (document.body.classList.contains('has-wallpaper') || card.classList.contains('has-wallpaper')) {
                saveMetrics({ wallpaperReadyMs: elapsed });
            } else saveMetrics({ wallpaperReadyMs: null });
        }).then(() => firstQuote).finally(() => {
            clearTimeout(startupTimeout);
            reveal();
        });
    }
    if (next.minimalMode) next = { ...next, headerDim: 0,
        headerInk: next.minimalInk, headerOutline: next.minimalOutline };
    applyColorMode(next.colorMode);
    const zh = next.userLang === 'zh';
    document.documentElement.lang = zh ? 'zh-CN' : 'en';
    updateContrast(next);
    card.classList.toggle('tall', !!next.headerHeight);
    card.style.setProperty('--header-height', next.headerHeight + 'px');
    if (modeChanged) minimalScroll(next.minimalMode);
    const gear = document.querySelector('#settings-button');
    gear.title = copy().settings;
    gear.setAttribute('aria-label', gear.title);
    const down = document.getElementById('show-collections');
    down.title = copy().expand;
    down.setAttribute('aria-label', down.title);
    for (const link of document.querySelectorAll('.clock-link, #settings-button')) {
        link.target = next.openInNewTab ? '_blank' : '_self';
    }

    if (settings?.hitokotoSource !== next.hitokotoSource || settings?.quoteItems !== next.quoteItems || settings?.quoteRevision !== next.quoteRevision) {
        showQuote(next, resolveFirstQuote).finally(resolveFirstQuote);
    }
    const redraw = settings?.userLang !== next.userLang || settings?.openInNewTab !== next.openInNewTab;
    settings = next;
    if (modeChanged) refresh();
    else if (redraw) render();
    scheduleHistory();
}).catch(error => report(error, copy().error));
