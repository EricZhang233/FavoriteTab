import test from 'node:test';
import assert from 'node:assert/strict';
import { produceQuote, customEndpoint, parseQuote, presetUrls } from '../quotes/hitokoto.js';

async function loadQuote(...args) {
    return (await produceQuote(...args))?.quote ?? null;
}
import { normalize, withPresets } from '../shared/settings.js';

const signal = new AbortController().signal;
const quoteItems = [
    { type: 'builtin', enabled: true },
    { type: 'api', enabled: true, url: 'https://example.org/a' },
    { type: 'api', enabled: true, url: 'https://example.org/b' },
    { type: 'custom', enabled: false, text: 'disabled' },
    { type: 'custom', enabled: true, text: 'A', author: 'B' },
    { type: 'custom', enabled: true, text: 'C' },
];

test('select a category first, then uniformly select an enabled entry within it', async t => {
    const fetch = t.mock.method(globalThis, 'fetch', async url => new Response(url));
    const expected = ['https://v1.hitokoto.cn/', 'https://example.org/a', 'https://example.org/b', 'A', 'C'];
    for (const [index, value] of expected.entries()) {
        const draws = index < 3 ? [0.49, (index + 0.5) / 3] : [0.999, (index - 3 + 0.5) / 2];
        const result = await loadQuote(signal, { quoteItems }, () => draws.shift());
        assert.equal(result.text, value);
    }
    assert.equal(fetch.mock.callCount(), 3);
});

test('each online source weighs 100 and each enabled local quote weighs 3', async t => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('online'));
    for (const [sources, count] of [[1, 1], [1, 10], [1, 100], [2, 100]]) {
        const config = { quoteItems: [...quoteItems.slice(0, sources), quoteItems[3], ...Array(count).fill(quoteItems[4])] };
        const total = sources * 100 + count * 3;
        for (let i = 0; i < total; i++) {
            const result = await loadQuote(signal, config, () => (i + 0.5) / total);
            assert.equal(result.text, i < sources * 100 ? 'online' : 'A');
        }
    }
    assert.equal(fetch.mock.callCount(), 500);
});

test('a failed source falls through without repetition', async t => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => new Response('error', { status: 503 }));
    const result = await loadQuote(signal, { quoteItems }, () => 0);
    assert.deepEqual(result, { text: 'A', source: 'B' });
    assert.equal(new Set(fetch.mock.calls.map(call => call.arguments[0])).size, 4);
    assert.equal(fetch.mock.callCount(), 4);
});

test('master switch and custom-only lists make no network requests', async t => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => null);
    const off = normalize({ hitokotoSource: 'off', quoteItems }, 'zh');
    assert.deepEqual(off.quoteItems, quoteItems);
    assert.equal(await loadQuote(signal, off), null);
    assert.equal(await loadQuote(signal, { quoteItems: [] }), null);
    assert.equal((await loadQuote(signal, { quoteItems: quoteItems.slice(3) }, () => 0)).text, 'A');
    assert.equal(fetch.mock.callCount(), 0);
});

test('custom API accepts HTTPS, plain text and JSON but not credentials or HTML', () => {
    assert.equal(customEndpoint('http://example.org'), null);
    assert.equal(customEndpoint('https://user:pass@example.org'), null);
    assert.equal(customEndpoint('javascript:alert(1)'), null);
    assert.equal(parseQuote('<html>error</html>'), null);
    assert.deepEqual(parseQuote(' hello '), { text: 'hello', source: '' });
    assert.deepEqual(parseQuote('{"data":{"content":"hello","author":"Ana"}}'), { text: 'hello', source: 'Ana' });
});

test('new presets default on and preserve saved switches and custom entries', () => {
    const old = { id: 'hitokoto', type: 'builtin', enabled: false };
    const items = withPresets([old, quoteItems[4]]);
    assert.deepEqual(items.map(item => item.enabled), [false, true, true, true, true, true]);
    assert.equal(items.at(-1), quoteItems[4]);
    items[1] = { ...items[1], enabled: false };
    assert.deepEqual(withPresets(items), items);
});

test('new providers use their own endpoints and attribution fields', async t => {
    const fetch = t.mock.method(globalThis, 'fetch');
    const fixtures = [
        ['jinrishici', 'https://v1.jinrishici.com/all.json', { content: 'A', origin: 'B', author: 'C' }, 'B C'],
        ['xygeng', 'https://api.xygeng.cn/openapi/one', { data: { content: 'A', origin: 'B', name: 'C' } }, 'B C'],
        ['dummyjson', 'https://dummyjson.com/quotes/random', { quote: 'A', author: 'C' }, 'C'],
        ['quotable', 'https://api.quotable.io/random', { content: 'A', author: 'C' }, 'C'],
    ];
    for (const [id, url, body, source] of fixtures) {
        fetch.mock.mockImplementation(async () => Response.json(body));
        const item = withPresets([]).find(entry => entry.id === id);
        assert.deepEqual(await loadQuote(signal, { quoteItems: [item] }), { text: 'A', source });
        assert.equal(fetch.mock.calls.at(-1).arguments[0], url);
    }
});

test('a TLS failure falls through to the next enabled preset', async t => {
    t.mock.method(globalThis, 'fetch', async url => {
        if (url.includes('quotable.io')) throw new TypeError('TLS');
        return Response.json({ quote: 'A', author: 'B' });
    });
    const items = withPresets([]).slice(-2).reverse();
    assert.deepEqual(await loadQuote(signal, { quoteItems: items }, () => 0), { text: 'A', source: 'B' });
});

test('Hitokoto filters apply to both mirrors and reset to the original URL', () => {
    const urls = presetUrls({ id: 'hitokoto', filters: { types: ['a', 'l'], min: '5', max: '80' } });
    assert.equal(urls.length, 2);
    for (const url of urls) assert.equal(new URL(url).search, '?c=a&c=l&min_length=5&max_length=80');
    assert.equal(presetUrls({ id: 'hitokoto', filters: {} })[0], 'https://v1.hitokoto.cn/');
});

test('poetry categories are limited to two path segments on the preset host', () => {
    const endpoint = category => presetUrls({ id: 'jinrishici', filters: { category } })[0];
    assert.equal(endpoint('shuqing/libie'), 'https://v1.jinrishici.com/shuqing/libie.json');
    assert.equal(endpoint('siji'), 'https://v1.jinrishici.com/siji.json');
    assert.equal(endpoint('//example.org'), 'https://v1.jinrishici.com/all.json');
});

test('Quotable uses camel case and escapes user filters', () => {
    const filters = { min: '10', max: '100', tags: 'life|wisdom', author: 'Mark Twain&x=y' };
    const url = new URL(presetUrls({ id: 'quotable', filters })[0]);
    assert.deepEqual(Object.fromEntries(url.searchParams), {
        minLength: '10', maxLength: '100', author: filters.author, tags: filters.tags,
    });
});

test('poetry filters remain available offline and every category resolves to its own endpoint', async t => {
    t.mock.method(globalThis, 'fetch', async () => { throw Error('offline'); });
    const { poetryCategories, extraCategories } = await import('../quotes/poetry-categories.js');
    const paths = poetryCategories.map(([, path]) => path);
    assert.equal(new Set(paths).size, 80);
    assert.equal(paths.filter(path => !path.includes('/')).length, 11);
    for (const category of paths) {
        assert.equal(presetUrls({ id: 'jinrishici', filters: { category } })[0],
            'https://v1.jinrishici.com/' + category + '.json');
    }
    assert.deepEqual(await extraCategories(), []);
});

test('poetry refresh only adds new valid paths once', async t => {
    t.mock.method(globalThis, 'fetch', async () => Response.json({ list: [
        { All: 'https://v1.jinrishici.com/all' }, { Known: 'https://v1.jinrishici.com/siji' },
        { Bad: 'invalid' }, { New: 'https://v1.jinrishici.com/new' }, { Again: 'https://v1.jinrishici.com/new' },
    ] }));
    const { extraCategories } = await import('../quotes/poetry-categories.js?refresh');
    assert.deepEqual(await extraCategories(), [['New', 'new']]);
});

test('poetry chooses exactly one selected category per request', async t => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ content: 'A' }));
    const item = { id: 'jinrishici', type: 'builtin', enabled: true, filters: { category: ['siji', 'shuqing/libie'] } };
    for (const draw of [0, 0.99]) await loadQuote(signal, { quoteItems: [item] }, () => draw);
    assert.deepEqual(fetch.mock.calls.map(call => call.arguments[0]), [
        'https://v1.jinrishici.com/siji.json', 'https://v1.jinrishici.com/shuqing/libie.json',
    ]);
});
