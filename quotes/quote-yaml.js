import { dump, load, JSON_SCHEMA } from '../vendor/js-yaml.mjs';
import { customEndpoint, presets, sourceHome, validCategory } from './hitokoto.js';

export const quoteHeader = '# FavoriteTab Quotes';

export function exportQuotes(items, hint = '') {
    const builtins = {}, sources = [], quotes = [];
    for (const { type, id, filters, url, title, home, text, author, enabled } of items) {
        if (type === 'builtin') {
            builtins[id] = { enabled };
            if (Object.hasOwn(filterKeys, id)) builtins[id].filters = parseFilters(id, filters ?? {});
        }
        if (type === 'api') sources.push({ url, title: title || undefined, home: home || undefined, enabled });
        if (type === 'custom') quotes.push({ text, author: author || undefined, enabled });
    }
    const header = quoteHeader + '\n' + (hint ? '# ' + hint + '\n' : '');
    return header + dump({ presets: Object.keys(builtins).length ? builtins : undefined, sources, quotes }, { noRefs: true, lineWidth: -1 });
}

const filterKeys = {
    hitokoto: ['types', 'min', 'max'],
    jinrishici: ['category'],
    quotable: ['author', 'tags', 'min', 'max'],
};

function record(value) {
    return value && typeof value === 'object' && !Array.isArray(value);
}

function parseFilters(id, value) {
    const keys = filterKeys[id];
    const invalid = () => { throw Error('presets'); };
    if (!keys || !record(value) || Object.keys(value).some(key => !keys.includes(key))) invalid();
    const result = {};
    for (const key of keys) {
        if (!Object.hasOwn(value, key)) continue;
        const field = value[key];
        if (key === 'category') {
            const paths = [...new Set([].concat(field))];
            if (!paths.every(validCategory)) invalid();
            if (paths.length) result.category = paths.length === 1 ? paths[0] : paths;
        } else if (key === 'types') {
            if (!Array.isArray(field) || field.some(code => typeof code !== 'string' || !/^[a-l]$/.test(code))) invalid();
            if (field.length) result.types = [...new Set(field)];
        } else if (key === 'min' || key === 'max') {
            if (!['number', 'string'].includes(typeof field) || !/^\d+$/.test(field) ||
                !Number.isSafeInteger(Number(field)) || (key === 'max' && !Number(field))) invalid();
            result[key] = String(Number(field));
        } else {
            if (typeof field !== 'string' || !field.trim()) invalid();
            result[key] = field.trim();
        }
    }
    const min = Number(result.min ?? 0);
    const max = Number(result.max ?? (id === 'hitokoto' ? 30 : Infinity));
    if (id === 'hitokoto' ? min >= max || max > 1000 : min > max) invalid();
    return result;
}

function identity(item) {
    if (item.type === 'api') return JSON.stringify(['api', new URL(item.url).href]);
    return JSON.stringify([item.type, item.text, item.author || '']);
}

function parseEntry(section, value, index) {
    const api = section === 'sources';
    const field = api ? 'url' : 'text';
    const data = typeof value === 'string' ? { [field]: value } : value;
    const allowed = api ? ['url', 'title', 'home', 'enabled'] : ['text', 'author', 'enabled'];
    const invalid = () => { throw Error(section + '[' + (index + 1) + ']'); };
    if (!data || typeof data !== 'object' || Object.keys(data).some(key => !allowed.includes(key))) invalid();
    const { enabled = true } = data;
    if (typeof enabled !== 'boolean' || typeof data[field] !== 'string') invalid();
    if (api) {
        const url = customEndpoint(data.url.trim());
        if (!url) invalid();
        const { title = '', home = '' } = data;
        if (typeof title !== 'string' || title.trim().length > 120 || typeof home !== 'string') invalid();
        const entry = { type: 'api', url: url.href, enabled };
        if (title.trim()) entry.title = title.trim();
        if (home.trim()) {
            const parsed = sourceHome(home.trim());
            if (!parsed) invalid();
            entry.home = parsed.href;
        }
        return entry;
    }
    const text = data.text.trim();
    const author = data.author ?? '';
    if (!text || text.length > 500 || typeof author !== 'string' || author.trim().length > 120) invalid();
    return { type: 'custom', text, author: author.trim(), enabled };
}

function readImport(yaml) {
    if (yaml.split(/\r?\n/, 1)[0] !== quoteHeader) throw Error('header');
    const data = load(yaml, { schema: JSON_SCHEMA });
    if (!data || typeof data !== 'object' ||
        !('presets' in data || 'sources' in data || 'quotes' in data) ||
        Object.keys(data).some(key => !['presets', 'sources', 'quotes'].includes(key))) throw Error('YAML');
    return data;
}

export function planImport(yaml, current) {
    return buildPlan(readImport(yaml), current);
}

export function prepareImport(yaml, current) {
    const data = readImport(yaml);
    buildPlan(data, current);
    const counts = {};
    for (const key of Object.keys(data)) counts[key] = Object.keys(data[key]).length;
    function preview(sections, mode) {
        const selected = Object.fromEntries(Object.entries(data).filter(([key]) => sections.includes(key)));
        const types = new Set();
        if ('sources' in selected) types.add('api');
        if ('quotes' in selected) types.add('custom');
        const conflicts = current.some(item => types.has(item.type) ||
            (item.type === 'builtin' && Object.hasOwn(selected.presets ?? {}, item.id)));
        const plan = buildPlan(selected, current, mode === 'merge');
        let removed = 0;
        if (mode === 'replace') {
            const incoming = new Map(plan.next.filter(item => types.has(item.type)).map(item => [identity(item), item]));
            const retained = plan.next.filter(item => !types.has(item.type));
            const ordered = [];
            for (const key of plan.keys) {
                ordered.push(incoming.get(key));
            }
            removed = plan.next.length - retained.length - ordered.length;
            plan.next = [...retained, ...ordered];
        }
        return { ...plan, conflicts, removed };
    }
    return { counts, preview };
}

function buildPlan(data, current, merge = false) {
    const next = [...current];
    const known = new Map(current.map((item, i) => [identity(item), i]));
    const seen = new Set(), origins = new Set();
    let added = 0, updated = 0, skipped = 0;
    const changedPresets = [];
    if ('presets' in data) {
        if (!record(data.presets)) throw Error('presets');
        for (const [id, config] of Object.entries(data.presets)) {
            if (!Object.hasOwn(presets, id) || !record(config) ||
                Object.keys(config).some(key => !['enabled', 'filters'].includes(key)) ||
                ('enabled' in config && typeof config.enabled !== 'boolean')) throw Error('presets');
            const index = next.findIndex(item => item.type === 'builtin' && item.id === id);
            const old = next[index] ?? { type: 'builtin', id, enabled: true };
            const item = { ...old, enabled: merge && index >= 0 ? old.enabled : config.enabled ?? old.enabled };
            let changed = item.enabled !== old.enabled;
            if ('filters' in config) {
                item.filters = parseFilters(id, config.filters);
                if (merge && index >= 0) {
                    const combined = { ...item.filters, ...old.filters };
                    try { item.filters = parseFilters(id, combined); }
                    catch { item.filters = parseFilters(id, old.filters ?? {}); }
                }
                changed ||= JSON.stringify(item.filters) !== JSON.stringify(parseFilters(id, old.filters ?? {}));
            }
            if (index < 0) {
                next.push(item);
                added++;
            } else if (changed) {
                next[index] = item;
                updated++;
            } else {
                skipped++;
                continue;
            }
            changedPresets.push(id);
        }
    }
    for (const section of ['sources', 'quotes']) {
        if (!(section in data)) continue;
        if (!Array.isArray(data[section])) throw Error(section);
        for (const [i, value] of data[section].entries()) {
            const entry = parseEntry(section, value, i);
            const key = identity(entry);
            const index = known.get(key);
            const duplicate = seen.has(key);
            seen.add(key);
            const old = current[index];
            const metadata = {};
            if (old && entry.type === 'api') {
                for (const field of ['title', 'home']) {
                    const value = (merge && old[field]) || entry[field] || '';
                    if (value !== (old[field] || '')) metadata[field] = value;
                }
            }
            const enabled = merge && old ? old.enabled : entry.enabled;
            if (duplicate || (old && old.enabled === enabled && !Object.keys(metadata).length)) {
                skipped++;
                continue;
            }
            if (entry.type === 'api' && enabled && !old?.enabled) origins.add('https://' + new URL(entry.url).hostname + '/*');
            if (index === undefined) {
                next.push({ ...entry, id: crypto.randomUUID() });
                added++;
            } else {
                next[index] = { ...old, ...metadata, enabled };
                updated++;
            }
        }
    }
    return { next, keys: seen, added, updated, skipped, changedPresets, origins: [...origins] };
}
