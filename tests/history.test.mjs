import './test-db.mjs';
import { readSettings } from '../shared/database.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { visibleRange, createHistory, groupHistory, historyPages, placeGroups } from '../history/history.js';
import { clockFormat, dateWithWeekday } from '../shared/clock.js';

test('the shortest column gets the next group without waiting for taller neighbors', () => {
    const cards = [4, 45, 60, 8, 12].map(count => ({ childElementCount: count + 1, style: {} }));
    assert.equal(placeGroups(cards.slice(0, 2), 3), 0);
    assert.equal(placeGroups(cards.slice(0, 3), 3), 196);
    assert.equal(placeGroups(cards, 3), 196 + 324 + 452);
    assert.deepEqual(cards.map(c => c.style.gridColumnStart), ['1', '2', '3', '1', '1']);
    assert.equal(cards[3].style.gridRow, '50 / span 81');
    placeGroups(cards, 1);
    assert.ok(cards.every(c => c.style.gridColumnStart === '1'));
});

const item = (id, time) => ({ url: 'https://example.org/' + id, lastVisitTime: time, title: 'Page ' + id });

test('recent hour, local day boundaries, descending order and URL deduplication', () => {
    const now = new Date(2026, 11, 25, 16, 10).getTime();
    const groups = groupHistory([
        item(1, now - 7200000), item(2, now - 3600000),
        item(3, new Date(2026, 11, 24, 23, 59).getTime()),
        item(4, new Date(2026, 11, 25, 0, 0).getTime()),
        item(1, now), item(5, new Date(2026, 11, 23, 21).getTime()),
    ], now, 'zh');
    const keys = [...groups.keys()];
    assert.equal(keys.length, 4);
    assert.deepEqual(groups.get('最近').map(row => row.title), ['Page 1', 'Page 2']);
    assert.match(keys[1], /^今天 - /);
    assert.match(keys[2], /^昨天 - /);
    assert.equal(groups.get(keys[1]).length, 2);
});

test('history dates follow the browser locale independently of UI language', () => {
    const now = new Date(2026, 11, 25, 16).getTime();
    const rows = [item(1, now - 7200000)];
    const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'short' }).format(now)
        + ' ' + new Intl.DateTimeFormat(undefined, { weekday: 'long' }).format(now);
    assert.deepEqual([...groupHistory(rows, now, 'zh').keys()], ['今天 - ' + date]);
    assert.deepEqual([...groupHistory(rows, now, 'en').keys()], ['Today - ' + date]);
});

test('a date that already includes the weekday is preserved', () => {
    const day = new Date(2026, 11, 25, 12);
    for (const locale of ['zh-CN', 'en-US', 'de-DE']) {
        const full = new Intl.DateTimeFormat(locale, { dateStyle: 'full' });
        const weekday = new Intl.DateTimeFormat(locale, { weekday: 'long' });
        assert.equal(dateWithWeekday(day, full, weekday), full.format(day));
        const clock = clockFormat(locale).format(day);
        assert.equal(clock.split('Fri.').length, 2);
        assert.ok(clock.endsWith(new Intl.DateTimeFormat(locale, { timeStyle: 'medium' }).format(day)));
    }
});

test('recent visits across midnight and unsafe links', () => {
    const now = new Date(2027, 0, 1, 0, 10).getTime();
    const groups = groupHistory([item(1, now - 20 * 60000), item(2, now - 70 * 60000),
        { url: 'javascript:void(0)', lastVisitTime: now }, { url: 'about:blank', lastVisitTime: now },
        { url: 'not a URL', lastVisitTime: now }], now, 'en');
    assert.equal(groups.get('Recent').length, 1);
    assert.match([...groups.keys()][1], /^Yesterday - /);
});

test('history uses local icons, refreshes after removal and honors link preferences', async t => {
    const elements = new Map();
    class Element {
        style = {};
        children = [];
        append(...children) { this.children.push(...children); }
        replaceChildren() { this.children = []; }
        get childElementCount() { return this.children.length; }
        clientWidth = 700;
        getBoundingClientRect() { return { top: 0 }; }
    }
    globalThis.document = {
        querySelector: key => {
            if (!elements.has(key)) elements.set(key, new Element());
            return elements.get(key);
        },
        createElement: () => new Element(),
        createDocumentFragment: () => new Element(),
        addEventListener() {},
    };
    globalThis.window = { addEventListener() {} };
    globalThis.innerHeight = 800;
    globalThis.ResizeObserver = globalThis.IntersectionObserver = class { observe() {} };
    globalThis.requestAnimationFrame = fn => setImmediate(fn);
    globalThis.devicePixelRatio = 1;
    globalThis.Image = Element;
    let records = [item(1, Date.now())], removed, visited;
    globalThis.chrome = {
        storage: {},
        runtime: { getURL: path => 'chrome-extension://test' + path },
        history: {
            search: async ({ startTime, endTime }) => records.filter(r => r.lastVisitTime >= startTime && r.lastVisitTime < endTime),
            getVisits: async ({ url }) => records.filter(r => r.url === url).map(r => ({ visitTime: r.lastVisitTime })),
            onVisited: { addListener(fn) { visited = fn; } },
            onVisitRemoved: { addListener(fn) { removed = fn; } },
        },
    };
    t.mock.method(globalThis, 'setInterval', () => {});
    t.mock.method(globalThis, 'setTimeout', fn => fn());
    const update = createHistory();
    update({ userLang: 'zh', openInNewTab: true });
    await new Promise(resolve => setImmediate(resolve));
    const grid = elements.get('#history-groups');
    const link = grid.children[0].children[1];
    assert.equal(link.target, '_blank');
    assert.match(link.children[0].src, /^chrome-extension:\/\/test\/_favicon\//);
    visited({ ...item(1, Date.now() + 1), title: 'Updated' });
    assert.equal(grid.children[0].childElementCount, 2);
    assert.equal(grid.children[0].children[1].children[1].textContent, 'Updated');
    const toggle = elements.get('#showHistory');
    assert.equal(toggle.ariaPressed, 'false');
    await toggle.onclick();
    assert.equal((await readSettings()).showHistory, false);
    update({ userLang: 'zh', showHistory: false });
    assert.equal(toggle.ariaPressed, 'true');
    assert.equal(toggle.title, '显示历史记录');
    assert.equal(grid.hidden, true);
    assert.equal(grid.childElementCount, 0);
    visited(item(2, Date.now()));
    assert.equal(grid.childElementCount, 0);
    await toggle.onclick();
    assert.equal((await readSettings()).showHistory, true);
    update({ userLang: 'zh', showHistory: true });
    assert.equal(toggle.ariaPressed, 'false');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(grid.hidden, false);
    assert.equal(grid.childElementCount, 1);
    const section = elements.get('#history');
    update({ userLang: 'zh', historyEnabled: false, showHistory: true });
    assert.equal(section.hidden, true);
    assert.equal(grid.childElementCount, 0);
    assert.equal(toggle.ariaPressed, 'false');
    update({ userLang: 'zh', historyEnabled: true, showHistory: false });
    assert.equal(section.hidden, false);
    assert.equal(grid.hidden, true);
    update({ userLang: 'zh', historyEnabled: true, showHistory: true });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(grid.childElementCount, 1);
    records = [];
    removed({ allHistory: true });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(grid.textContent, '暂无历史记录');
});

test('pagination preserves repeated visits across dates and tied timestamps beyond 500 entries', async () => {
    const until = Date.now();
    const day = 86400000;
    const visits = Array.from({ length: 620 }, (_, i) => ({
        visitId: String(i), url: 'https://site.example/' + (i % 550),
        lastVisitTime: i < 100 ? until - 1 : until - i * day,
    }));
    const api = {
        async search({ startTime, endTime, maxResults }) {
            const rows = visits.filter(v => v.lastVisitTime >= startTime && v.lastVisitTime < endTime);
            return [...new Map(rows.map(r => [r.url, r])).values()].slice(0, maxResults);
        },
        async getVisits({ url }) {
            return visits.filter(v => v.url === url).map(v => ({ visitTime: v.lastVisitTime }));
        },
    };
    const pages = historyPages(api, until);
    const loaded = [];
    while (!pages.done) {
        const batch = await pages.next(20);
        assert.ok(batch.length <= 20);
        loaded.push(...batch);
    }
    assert.equal(loaded.length, 620);
    assert.equal(new Set(loaded.map(v => v.url)).size, 550);
    assert.deepEqual(loaded.map(v => v.lastVisitTime), visits.map(v => v.lastVisitTime));
});

test('dense single URL history reopens bounded windows without losing tied visits', async () => {
    const visits = Array.from({ length: 9000 }, (_, index) => ({ visitTime: 5000 - Math.floor(index / 3) }));
    const pages = historyPages({ search: async () => [{ url: 'https://example.org/' }], getVisits: async () => visits }, 5001);
    const rows = [];
    while (!pages.done) rows.push(...await pages.next(50));
    assert.deepEqual(rows.map(row => row.lastVisitTime), visits.map(row => row.visitTime));
});

test('interleaved visits merge by URL within five minutes, including across pages', () => {
    const now = new Date(2026, 11, 25, 15, 30).getTime();
    const minute = 60000;
    const state = new Map();
    const page = pairs => [...groupHistory(
        pairs.map(([id, age]) => item(id, now - age * minute)), now, 'zh', state
    ).values()].flat();
    assert.deepEqual(page([[1, 0], [2, 1], [1, 2]]), [item(1, now), item(2, now - minute)]);
    assert.deepEqual(page([[3, 3], [2, 4], [1, 5]]), [item(3, now - 3 * minute)]);
    assert.deepEqual(page([[1, 11]]), [item(1, now - 11 * minute)]);
});

test('ignore query suffixes across pages but retain the newest full URL and distinct paths', () => {
    const now = new Date(2026, 11, 25, 12).getTime();
    const state = new Map();
    const newest = item('page?q=new#part', now);
    const other = item('other?q=new', now - 1000);
    const group = rows => [...groupHistory(rows, now, 'zh', state).values()].flat();
    assert.deepEqual(group([newest, other]), [newest, other]);
    assert.deepEqual(group([item('page?q=old', now - 60000), item('page', now - 120000)]), []);
    const earlier = item('page?q=earlier', now - 480000);
    assert.deepEqual(group([earlier]), [earlier]);
});

test('merge neighboring visits within five minutes across batches but never midnight', () => {
    const minute = 60000;
    const now = new Date(2026, 11, 25, 0, 12).getTime();
    const adjacent = new Map();
    const group = offsets => [...groupHistory(offsets.map(n => item(1, now - n * minute)), now, 'en', adjacent).values()].flat();
    assert.deepEqual(group([5, 0, 3]).map(r => r.lastVisitTime), [now]);
    assert.equal(group([9, 12]).length, 0);
    assert.equal(group([13]).length, 1);
    assert.equal(group([19]).length, 1);
});

test('row window stays bounded in a long masonry column', () => {
    assert.deepEqual(visibleRange(0, 50000, 800), [0, 50]);
    assert.deepEqual(visibleRange(-32000, 50000, 800), [975, 1050]);
    assert.deepEqual(visibleRange(4000, 50000, 800), [0, 0]);
    assert.deepEqual(visibleRange(-32000, 50000, 760, 3), [992, 1032]);
});
