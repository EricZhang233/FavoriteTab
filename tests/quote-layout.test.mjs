import test from 'node:test';
import assert from 'node:assert/strict';
import { fitsQuote } from '../quotes/quote-layout.js';

const measure = text => Array.from(text).length;

test('accept four hard lines and reject five before the first layout report', () => {
    assert.equal(fitsQuote('甲\r\n乙\r\n丙\r\n丁'), true);
    assert.equal(fitsQuote('甲\n\n乙\n丙\n丁'), false);
    assert.equal(fitsQuote('甲\n乙'), true);
});

test('four-line budget counts wrapping, explicit breaks and word boundaries', () => {
    assert.equal(fitsQuote('一二三四五六七八九十甲乙', 3, measure), true);
    assert.equal(fitsQuote('一二三四五六七八九十甲乙丙', 3, measure), false);
    assert.equal(fitsQuote('一二三四\n五六七八', 3, measure), true);
    assert.equal(fitsQuote('一二三四\n五六七八\n九', 3, measure), false);
    assert.equal(fitsQuote('abc def ghi jkl mno', 6, measure), false);
    assert.equal(fitsQuote('abc def ghi jkl mno', 7, measure), true);
    assert.equal(fitsQuote('abcdefghijkl', 3, measure), true);
});
