import { report, tr } from '../shared/actions.js';
import { dateWithWeekday } from '../shared/clock.js';
import { saveSetting } from '../shared/settings.js';

const hour = 60 * 60 * 1000;

const mergeInterval = 5 * 60 * 1000;
const visitKey = row => row.lastVisitTime + ':' + row.url;

export function groupHistory(items, now, language, adjacent = new Map()) {
    const zh = language === 'zh';
    const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'short' });
    const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'long' });
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);
    const groups = new Map();
    for (const item of [...items].sort((a, b) => b.lastVisitTime - a.lastVisitTime)) {
        const time = item.lastVisitTime;
        if (!Number.isFinite(time) || !URL.canParse(item.url)) continue;
        const url = new URL(item.url);
        if (!['http:', 'https:', 'file:'].includes(url.protocol)) continue;
        // Keep the nearest visit, including suppressed ones, across page boundaries.
        const key = item.url.split('?', 1)[0];
        const newer = adjacent.get(key);
        adjacent.set(key, time);
        if (newer >= time && newer - time <= mergeInterval &&
            new Date(newer).toDateString() === new Date(time).toDateString()) continue;
        let label;
        if (time >= now - hour) {
            label = zh ? '最近' : 'Recent';
        } else {
            label = dateWithWeekday(time, date, weekday);
            if (time >= today) label = (zh ? '今天 - ' : 'Today - ') + label;
            else if (time >= yesterday) label = (zh ? '昨天 - ' : 'Yesterday - ') + label;
        }
        if (!groups.has(label)) groups.set(label, []);
        groups.get(label).push(item);
    }
    return groups;
}

function historyRow(item, time, newTab) {
    const link = document.createElement('a');
    link.href = item.url;
    link.target = newTab ? '_blank' : '_self';
    link.rel = 'noopener noreferrer';
    const icon = new Image();
    icon.alt = '';
    icon.loading = 'lazy';
    const source = new URL(chrome.runtime.getURL('/_favicon/'));
    source.searchParams.set('pageUrl', item.url);
    source.searchParams.set('size', String(Math.ceil(16 * devicePixelRatio)));
    icon.src = source.href;
    icon.onerror = () => {
        icon.onerror = null;
        icon.src = 'assets/icon.png';
    };
    const title = document.createElement('span');
    title.textContent = item.title || item.url;
    title.dir = 'auto';
    link.title = title.textContent + '\n' + item.url;
    const stamp = document.createElement('time');
    stamp.dateTime = new Date(item.lastVisitTime).toISOString();
    stamp.textContent = time.format(item.lastVisitTime);
    link.append(icon, title, stamp);
    return link;
}

// search returns only one result per URL. Expand visits within this window only.
async function windowVisits(api, pages, start, end, signal) {
    const urls = [...new Map(pages.map(page => [page.url, page])).values()];
    const rows = [];
    async function worker() {
        while (urls.length && !signal.aborted) {
            const { url, title } = urls.pop();
            if (!url) continue;
            for (const { visitTime } of await api.getVisits({ url })) {
                if (visitTime >= start && visitTime < end) rows.push({ url, title, lastVisitTime: visitTime });
            }
        }
    }
    await Promise.all(Array.from({ length: Math.min(6, urls.length) }, worker));
    return rows.sort((a, b) => b.lastVisitTime - a.lastVisitTime);
}

export function historyPages(api, until = Date.now() + 1) {
    const controller = new AbortController();
    let end = until, span = 24 * hour, buffer = [];
    return {
        get done() { return !end && !buffer.length; },
        cancel() { controller.abort(); },
        async next(size) {
            let limit = size + 1;
            while (!buffer.length && end > 0 && !controller.signal.aborted) {
                const start = Math.max(0, end - span);
                const pages = await api.search({ text: '', startTime: start, endTime: end, maxResults: limit });
                if (pages.length >= limit) {
                    if (span > 1) span = Math.ceil(span / 2);
                    else limit *= 2;
                    continue;
                }
                buffer = await windowVisits(api, pages, start, end, controller.signal);
                end = start;
                if (pages.length < size / 2) span *= pages.length ? 2 : 8;
            }
            return buffer.splice(0, size);
        },
        remove(urls) {
            buffer = buffer.filter(row => !urls.has(row.url));
        },
    };
}

// The grid uses 4px tracks. Reserve 52px for heading/padding, 16px below
// each card and 32px per visit. A growing date group stays in its column.
export function placeGroups(cards, columns) {
    const ends = Array(columns).fill(0);
    for (const card of cards) {
        const start = Math.min(...ends);
        const column = ends.indexOf(start);
        const span = 17 + (card.entries?.length ?? (card.childElementCount - 1)) * 8;
        card.top = start * 4;
        card.style.gridColumnStart = String(column + 1);
        card.style.gridRow = (start + 1) + ' / span ' + span;
        ends[column] += span;
    }
    return Math.min(...ends) * 4;
}

export function visibleRange(top, length, height, columns = 1) {
    const buffer = height / columns;
    const first = Math.min(length, Math.max(0, Math.floor((-buffer - top) / 32)));
    return [first, Math.max(first, Math.min(length, Math.ceil((height + buffer - top) / 32)))];
}

export function createHistory() {
    const section = document.querySelector('#history');
    const title = document.querySelector('#history-title');
    const toggle = document.querySelector('#showHistory');
    const grid = document.querySelector('#history-groups');
    const more = document.querySelector('#history-more');
    const api = chrome.history;
    const items = new Map();
    const cards = new Map();
    const adjacent = new Map();
    let columns = 1, shortest = 0;
    function drawVisible() {
        if (!settings || !cards.size) return;
        const offset = grid.getBoundingClientRect().top + 40;
        for (const card of cards.values()) {
            const [first, end] = visibleRange(offset + card.top, card.entries.length, innerHeight, columns);
            if (card.first === first && card.end === end) continue;
            const focus = document.activeElement;
            if (focus && card.contains(focus)) continue;
            card.first = first;
            card.end = end;
            const nodes = [card.heading];
            if (first) {
                const space = document.createElement('div');
                space.style.height = first * 32 + 'px';
                nodes.push(space);
            }
            for (let i = first; i < end; i++) nodes.push(historyRow(card.entries[i], time, settings.openInNewTab));
            card.replaceChildren();
            card.append(...nodes);
        }
    }
    function layout() {
        columns = Math.max(1, Math.floor((grid.clientWidth + 15) / 330));
        shortest = placeGroups(cards.values(), columns);
        drawVisible();
    }
    let settings, pages, busy = false, failed = false, timer, revision = 0;
    let now = Date.now();
    let time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });

    function labels() {
        const zh = settings.userLang === 'zh';
        title.textContent = zh ? '历史记录' : 'History';
        more.hidden = pages.done && !failed;
        more.disabled = busy;
        more.textContent = failed ? (zh ? '读取失败，点击重试' : 'Retry loading history') :
            busy ? (zh ? '正在加载…' : 'Loading…') : (zh ? '加载更多' : 'Load more');
    }

    function append(rows) {
        const groups = groupHistory(rows, now, settings.userLang, adjacent);
        if (groups.size && !cards.size) grid.replaceChildren();
        for (const [label, entries] of groups) {
            let card = cards.get(label);
            if (!card) {
                card = document.createElement('section');
                const heading = document.createElement('h3');
                heading.textContent = label;
                card.heading = heading;
                card.entries = [];
                cards.set(label, card);
                grid.append(card);
            }
            card.entries.push(...entries);
        }
        layout();
        if (!cards.size && pages.done) grid.textContent = settings.userLang === 'zh' ? '暂无历史记录' : 'No history';
    }

    function rebuild() {
        cards.clear();
        adjacent.clear();
        grid.replaceChildren();
        now = Date.now();
        time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
        append(items.values());
    }

    function nearEnd() {
        return grid.getBoundingClientRect().top + shortest < innerHeight * 1.75;
    }

    function fill() {
        if (settings && !document.hidden && !failed && !busy && !pages.done && nearEnd()) load();
    }

    async function load() {
        if (!settings || busy || pages.done) return;
        const request = revision;
        busy = true;
        failed = false;
        labels();
        try {
            const start = performance.now();
            const rows = await pages.next(columns * Math.max(32, Math.ceil(innerHeight / 32)));
            if (request !== revision) return;
            const fresh = rows.filter(row => !removed.has(row.url) && !items.has(visitKey(row)));
            for (const row of fresh) items.set(visitKey(row), row);
            append(fresh);
            void chrome.storage.session?.set({ historyMetrics: {
                visits: items.size, groups: cards.size, columns, rows: grid.querySelectorAll('a').length,
                ms: Math.round(performance.now() - start),
            } }).catch(error => console.warn('History metrics', error));
        } catch {
            if (request === revision) failed = true;
        } finally {
            if (request === revision) {
                busy = false;
                labels();
                // Another batch may still be needed to fill a shorter column.
                requestAnimationFrame(fill);
            }
        }
    }

    function reset() {
        revision++;
        pages?.cancel();
        pages = historyPages(api);
        busy = failed = false;
        items.clear();
        if (settings) {
            rebuild();
            labels();
            fill();
        }
    }

    function schedule() {
        clearTimeout(timer);
        timer = setTimeout(() => {
            if (!settings || document.hidden) return;
            rebuild();
            fill();
        }, 200);
    }

    const removed = new Set();
    api?.onVisited.addListener(row => {
        if (!row.url || !settings || !Number.isFinite(row.lastVisitTime)) return;
        removed.delete(row.url);
        items.set(visitKey(row), row);
        schedule();
    });
    api?.onVisitRemoved.addListener(event => {
        if (!settings) return;
        if (event.allHistory) {
            removed.clear();
            return reset();
        }
        const urls = new Set(event.urls);
        for (const url of urls) removed.add(url);
        pages?.remove(urls);
        for (const [key, row] of items) if (urls.has(row.url)) items.delete(key);
        if (settings) {
            rebuild();
            labels();
            requestAnimationFrame(fill);
        }
    });
    more.onclick = load;
    let layoutFrame;
    function scheduleLayout() {
        if (!settings || layoutFrame) return;
        layoutFrame = requestAnimationFrame(() => {
            layoutFrame = null;
            if (!settings) return;
            layout();
            fill();
        });
    }
    new ResizeObserver(scheduleLayout).observe(grid);
    new ResizeObserver(scheduleLayout).observe(document.querySelector('#bookmarks'));
    window.addEventListener('resize', scheduleLayout);
    window.addEventListener('languagechange', schedule);
    let frame;
    function onScroll() {
        if (!settings || frame) return;
        frame = requestAnimationFrame(() => {
            frame = null;
            drawVisible();
            fill();
        });
    }
    grid.addEventListener?.('focusout', onScroll);
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden && settings) {
            rebuild();
            fill();
        }
    });
    setInterval(() => {
        if (document.hidden || !settings) return;
        const cutoff = Date.now() - hour;
        if (new Date(now).toDateString() !== new Date().toDateString() ||
            [...items.values()].some(row => row.lastVisitTime >= now - hour && row.lastVisitTime < cutoff)) rebuild();
    }, 60000);
    toggle.onclick = async () => {
        toggle.disabled = true;
        try {
            await saveSetting('showHistory', grid.hidden);
        } catch (error) {
            report(error, tr('设置保存失败', 'Could not save settings'));
        } finally {
            toggle.disabled = false;
        }
    };
    return next => {
        title.textContent = next.userLang === 'zh' ? '历史记录' : 'History';
        section.hidden = next.historyEnabled === false;
        toggle.disabled = section.hidden;
        grid.hidden = next.showHistory === false;
        toggle.ariaPressed = String(grid.hidden);
        toggle.ariaLabel = next.userLang === 'zh' ? '隐藏历史记录' : 'Hide history';
        toggle.title = grid.hidden ? (next.userLang === 'zh' ? '显示历史记录' : 'Show history') : toggle.ariaLabel;
        if (section.hidden || grid.hidden) {
            revision++;
            clearTimeout(timer);
            pages?.cancel();
            settings = pages = undefined;
            items.clear();
            cards.clear();
            adjacent.clear();
            removed.clear();
            grid.replaceChildren();
            more.hidden = true;
            return;
        }
        const previous = settings;
        settings = next;
        if (!previous) return reset();
        labels();
        if (previous.userLang !== next.userLang || previous.openInNewTab !== next.openInNewTab) rebuild();
    };
}
