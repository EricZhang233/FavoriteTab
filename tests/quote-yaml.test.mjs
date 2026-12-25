import test from 'node:test';
import assert from 'node:assert/strict';
import { exportQuotes, planImport, prepareImport } from '../quotes/quote-yaml.js';

const builtin = { type: 'builtin', id: 'hitokoto', enabled: false };
const source = { type: 'api', id: 'internal-a', url: 'https://example.org/api?a=1&b=2', enabled: true };
const quote = { type: 'custom', id: 'internal-b', text: '一言: 第一行\n# 第二行', author: '', enabled: false };

test('YAML round trip keeps multiline text and enabled flags and preset settings without internal IDs', () => {
    const yaml = exportQuotes([builtin, source, quote]);
    assert.doesNotMatch(yaml, /internal-|builtin|^version:/m);
    const plan = planImport(yaml, [builtin]);
    assert.equal(plan.next[0], builtin);
    assert.equal(plan.added, 2);
    assert.deepEqual(plan.origins, ['https://example.org/*']);
    assert.equal(exportQuotes(plan.next), yaml);
    assert.equal(planImport(yaml, plan.next).skipped, 3);
});

test('merge toggles existing entries without dropping unrelated ones or touching preset', () => {
    const plan = planImport(`# FavoriteTab Quotes
sources:
  - url: https://example.org/api?a=1&b=2
    enabled: false
  - https://example.org/api?a=1&b=2
quotes:
  - hello
  - text: hello
    author: Alice
  - text: hello
    author:
`, [builtin, source, quote]);
    assert.equal(plan.updated, 1);
    assert.equal(plan.skipped, 2);
    assert.equal(plan.added, 2);
    assert.deepEqual(plan.origins, []);
    assert.deepEqual(plan.next.slice(0, 3), [builtin, { ...source, enabled: false }, quote]);
    assert.equal(source.enabled, true);
});

test('invalid entries reject the whole file and do not change the current list', () => {
    const original = [builtin, source];
    for (const value of ['sources: [http://example.org]', 'quotes: [valid, false]',
        'quotes: [{text: test, enabled: "false"}]', 'sources: [', 'version: 2\nquotes: []',
        'quotes: [{text: abc, type: builtin}]', 'quotes: []\nquotes: []']) {
        assert.throws(() => planImport('# FavoriteTab Quotes\n' + value, original));
    }
    assert.deepEqual(original, [builtin, source]);
});

test('a single section imports without changing the other section', () => {
    const onlyQuotes = planImport('# FavoriteTab Quotes\nquotes: [Hello]', [builtin, source]);
    assert.deepEqual(onlyQuotes.next.slice(0, 2), [builtin, source]);
    assert.equal(onlyQuotes.next[2].text, 'Hello');
    const onlySources = planImport('# FavoriteTab Quotes\nsources: [https://example.org/api]', [builtin, quote]);
    assert.deepEqual(onlySources.next.slice(0, 2), [builtin, quote]);
    assert.equal(onlySources.next[2].url, 'https://example.org/api');
});

test('templates and exports share a recognizable first line', () => {
    for (const hint of ['', 'Sample']) {
        const file = exportQuotes([quote], hint);
        assert.equal(file.split('\n')[0], '# FavoriteTab Quotes');
        assert.equal(planImport(file, []).added, 1);
    }
});

test('require the exact quote header on line one and reject legacy version fields', () => {
    for (const prefix of ['', '# Other\n', '\n# FavoriteTab Quotes\n']) {
        assert.throws(() => planImport(prefix + 'quotes: [Hello]', []), /header/);
    }
    assert.throws(() => planImport('# FavoriteTab Quotes\nversion: 1\nquotes: [Hello]', []));
    assert.equal(planImport('# FavoriteTab Quotes\r\nquotes: [Hello]', []).added, 1);
});

test('all preset settings survive a round trip without adding site permissions', () => {
    const saved = [
        { ...builtin, filters: { types: ['d', 'i'], min: '5', max: '55' } },
        { ...builtin, id: 'jinrishici', filters: { category: 'shuqing/libie' } },
        { ...builtin, id: 'xygeng' },
        { ...builtin, id: 'dummyjson' },
        { ...builtin, id: 'quotable', filters: { author: 'Mark Twain', tags: 'life|art', min: '10' } },
    ];
    const file = exportQuotes(saved);
    const plan = planImport(file, saved.map(({ id }) => ({ ...builtin, id, enabled: true })));
    assert.deepEqual(plan.next, saved);
    assert.equal(plan.updated, 5);
    assert.deepEqual(plan.origins, []);
    assert.equal(planImport(file, plan.next).skipped, 5);
});

test('preset-only imports can change a switch, replace filters or reset them', () => {
    const current = [{ ...builtin, filters: { types: ['a'] } }, source, quote];
    const load = fields => planImport('# FavoriteTab Quotes\npresets:\n  hitokoto: ' + fields, current);
    assert.deepEqual(load('{enabled: true}').next[0].filters, current[0].filters);
    assert.deepEqual(load('{filters: {max: 45}}').next, [{ ...builtin, filters: { max: '45' } }, source, quote]);
    assert.deepEqual(load('{filters: {}}').changedPresets, ['hitokoto']);
    assert.deepEqual(load('{filters: {}}').next[0].filters, {});
});

test('reject invalid preset settings before applying any changes', () => {
    for (const value of ['unknown: {}', 'hitokoto: {enabled: 1}', 'hitokoto: {filters: {types: [z]}}',
        'hitokoto: {filters: {min: 50}}', 'jinrishici: {filters: {category: ../x}}',
        'dummyjson: {filters: {max: 10}}', 'quotable: {filters: {author: 1}}']) {
        assert.throws(() => planImport('# FavoriteTab Quotes\npresets:\n  ' + value, [builtin]), /presets/);
    }
});

test('section preview keeps unrelated entries and limits requested permissions', () => {
    const file = exportQuotes([{ ...builtin, enabled: true }, source, { ...quote, text: 'new' }]);
    const original = [builtin, quote];
    const archive = prepareImport(file, original);
    assert.deepEqual(archive.counts, { presets: 1, sources: 1, quotes: 1 });
    assert.equal(archive.preview(['sources']).conflicts, false);
    assert.deepEqual(archive.preview(['sources']).origins, ['https://example.org/*']);
    const replace = archive.preview(['quotes'], 'replace');
    assert.equal(replace.conflicts, true);
    assert.equal(replace.removed, 1);
    assert.equal(replace.next[0], builtin);
    assert.equal(replace.next[1].text, 'new');
    assert.deepEqual(replace.origins, []);
    const merge = archive.preview(['quotes'], 'merge');
    assert.equal(merge.removed, 0);
    assert.equal(merge.next[1], quote);
    assert.equal(merge.next.length, 3);
    assert.deepEqual(original, [builtin, quote]);
});

test('merge keeps switches, fills missing filters and skips duplicate custom entries', () => {
    const old = { ...builtin, filters: { min: '3' } };
    const file = exportQuotes([{ ...builtin, enabled: true, filters: { min: '5', max: '50' } },
        source, { ...quote, enabled: true }]);
    const archive = prepareImport(file, [old, { ...source, enabled: false }, quote]);
    const sections = Object.keys(archive.counts);
    const merged = archive.preview(sections, 'merge');
    assert.deepEqual(merged.next[0], { ...builtin, filters: { min: '3', max: '50' } });
    assert.equal(merged.skipped, 2);
    assert.deepEqual(merged.origins, []);
    const replaced = archive.preview(sections, 'replace');
    assert.equal(replaced.updated, 3);
    assert.deepEqual(replaced.origins, ['https://example.org/*']);
    assert.equal(replaced.next[2].id, quote.id);
});

test('only explicitly selected empty lists can clear local entries in replace mode', () => {
    const archive = prepareImport('# FavoriteTab Quotes\nquotes: []', [source, quote]);
    assert.equal(archive.preview([], 'replace').removed, 0);
    assert.equal(archive.preview(['quotes'], 'merge').removed, 0);
    assert.deepEqual(archive.preview(['quotes'], 'replace').next, [source]);
});

test('custom title and homepage round trip and merge by endpoint', () => {
    const named = { ...source, title: 'Example', home: 'https://example.net/' };
    const file = exportQuotes([named]);
    const archive = prepareImport(file, [source]);
    const merged = archive.preview(['sources'], 'merge');
    assert.deepEqual(merged.next, [named]);
    assert.equal(merged.updated, 1);
    assert.deepEqual(merged.origins, []);
    assert.equal(planImport(file, [named]).skipped, 1);
    const old = { ...named, title: 'Local' };
    const change = prepareImport(file, [old]);
    assert.deepEqual(change.preview(['sources'], 'merge').next, [old]);
    assert.deepEqual(change.preview(['sources'], 'replace').next, [named]);
    assert.equal(planImport(exportQuotes([source]), [named]).next[0].home, '');
});

test('only web homepages without credentials and plain titles are accepted', () => {
    for (const field of ['home: javascript:alert(1)', 'home: https://a:b@example.com', 'title: 42']) {
        assert.throws(() => planImport('# FavoriteTab Quotes\nsources:\n  - url: https://example.com\n    ' + field, []));
    }
});

test('poetry multi-selection round trips and rejects invalid paths', () => {
    const item = { ...builtin, id: 'jinrishici', filters: { category: ['siji', 'shuqing/libie'] } };
    const file = exportQuotes([item]);
    assert.deepEqual(planImport(file, []).next, [item]);
    assert.throws(() => planImport(file.replace('siji', '../bad'), []), /presets/);
});
