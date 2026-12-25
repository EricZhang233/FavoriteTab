import test from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions } from '../settings/about.js';

test('store version comparison handles numeric ordering and optional components', () => {
    assert.equal(compareVersions('1.10', '1.9.9'), 1);
    assert.equal(compareVersions('2.0.0', '2.0.0.1'), -1);
    assert.equal(compareVersions('1.2', '1.2.0.0'), 0);
    assert.throws(() => compareVersions('1.2', 'invalid'));
});
