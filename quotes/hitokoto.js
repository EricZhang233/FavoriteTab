export const presets = {
    hitokoto: { home: 'https://hitokoto.cn/', name: 'Hitokoto', urls: ['https://v1.hitokoto.cn/', 'https://international.v1.hitokoto.cn/'] },
    jinrishici: { logo: 'https://www.jinrishici.com/img/icon-small.png', home: 'https://www.jinrishici.com/', name: '今日诗词', en: 'Jinrishici', urls: ['https://v1.jinrishici.com/all.json'] },
    xygeng: { logo: 'https://docs.xygeng.cn/logo.png', home: 'https://docs.xygeng.cn/', name: 'XY 一言', en: 'XY Quotes', urls: ['https://api.xygeng.cn/openapi/one'] },
    dummyjson: { home: 'https://dummyjson.com/', name: 'DummyJSON Quotes', urls: ['https://dummyjson.com/quotes/random'] },
    quotable: { home: 'https://github.com/lukePeavey/quotable', name: 'Quotable', urls: ['https://api.quotable.io/random'] },
};

export const defaultQuotes = Object.keys(presets).map(id => ({ id, type: 'builtin', enabled: true }));

export function initialQuotes(language) {
    const chinese = new Set(['hitokoto', 'jinrishici', 'xygeng']);
    return defaultQuotes.map(item => ({ ...item, enabled: chinese.has(item.id) === (language === 'zh') }));
}

export function sourceHome(value) {
    if (typeof value !== 'string' || !URL.canParse(value)) return null;
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url : null;
}

export function customEndpoint(value) {
    if (!URL.canParse(value)) return null;
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url : null;
}

export function parseQuote(body, type = '') {
    const raw = body.trim();
    if (!raw || /html/i.test(type) || raw.startsWith('<')) return null;
    let data = raw;
    if (/json/i.test(type) || /^[{[]/.test(raw)) {
        try { data = JSON.parse(raw); } catch { return null; }
    }
    if (typeof data === 'string') return data.trim() ? { text: data.trim(), source: '' } : null;
    if (!data || typeof data !== 'object') return null;
    const content = data.data ?? data;
    const clean = value => typeof value === 'string' && value.trim();
    const text = [content.hitokoto, content.text, content.content, content.quote].find(clean);
    if (!text) return null;
    const source = [content.from, content.source, content.origin, content.from_who, content.author,
        content.origin && content.name]
        .filter(clean).map(value => value.trim());
    return { text: text.trim(), source: [...new Set(source)].join(' ') };
}

export async function produceQuote(signal, config = {}, random = Math.random) {
    if (signal.aborted || config.hitokotoSource === 'off') return null;
    const items = (config.quoteItems ?? defaultQuotes).filter(item => item.enabled);
    const sources = items.filter(item => ['api', 'builtin'].includes(item.type) && globalThis.navigator?.onLine !== false);
    const quotes = items.filter(item => item.enabled && item.type === 'custom' && item.text?.trim());
    function pickQuote() {
        const item = quotes[Math.floor(random() * quotes.length)];
        return { item, quote: { text: item.text, source: item.author ?? '' } };
    }
    const sourceWeight = sources.length * 100;
    const totalWeight = sourceWeight + quotes.length * 3;
    if (quotes.length && (!sources.length || random() * totalWeight >= sourceWeight)) return pickQuote();
    while (sources.length && !signal.aborted) {
        const [item] = sources.splice(Math.floor(random() * sources.length), 1);
        const start = Date.now();
        const quote = await requestQuote(signal, item, random);
        if (!signal.aborted) config.onAttempt?.(item.id, Boolean(quote), Date.now() - start);
        if (quote && !signal.aborted) return { item, quote };
    }
    return !signal.aborted && quotes.length ? pickQuote() : null;
}

export async function requestQuote(signal, item, random = Math.random) {
    const custom = item.type === 'api';
    const urls = custom ? [customEndpoint(item.url)?.href] : presetUrls(item, random);
    for (const endpoint of urls) {
        if (!endpoint || signal.aborted) return null;
        try {
            const response = await fetch(endpoint, {
                credentials: 'omit',
                referrerPolicy: 'no-referrer',
                signal: AbortSignal.any([signal, AbortSignal.timeout(custom ? 6000 : 2500)]),
            });
            if (!response.ok) continue;
            const body = await response.text();
            if (!custom && item.id && !body.trimStart().startsWith('{')) continue;
            const quote = parseQuote(body, response.headers.get('content-type') ?? '');
            if (quote) return quote;
        } catch {
            // Keep the placeholder if no source is reachable.
        }
    }
    return null;
}
export function validCategory(path) {
    return typeof path === 'string' && /^[a-z]+(\/[a-z]+)?$/.test(path);
}

export function presetUrls({ id = 'hitokoto', filters = {} }, random = Math.random) {
    const urls = presets[id]?.urls ?? [];
    return urls.map(base => {
        const url = new URL(base);
        const params = url.searchParams;
        if (id === 'hitokoto') {
            for (const code of filters.types ?? []) {
                if (/^[a-l]$/.test(code)) params.append('c', code);
            }
            if (filters.min) params.set('min_length', filters.min);
            if (filters.max) params.set('max_length', filters.max);
        } else if (id === 'jinrishici') {
            const choices = [].concat(filters.category ?? []).filter(validCategory);
            if (choices.length) url.pathname = '/' + choices[Math.floor(random() * choices.length)] + '.json';
        } else if (id === 'quotable') {
            for (const [key, value] of Object.entries({
                minLength: filters.min, maxLength: filters.max, author: filters.author, tags: filters.tags,
            })) {
                if (value) params.set(key, value);
            }
        }
        return url.href;
    });
}
