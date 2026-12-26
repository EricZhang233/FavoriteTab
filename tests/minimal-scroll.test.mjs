import test from 'node:test';
import assert from 'node:assert/strict';
import { glide, scrollTarget } from '../personalization/minimal-scroll.js';

test('resting page transitions ease in and out symmetrically', () => {
    assert.ok(glide(.25, 0) < .12);
    assert.equal(glide(.5, 0), .5);
    assert.equal(glide(.75, 0), 1 - glide(.25, 0));
    assert.ok(1 - glide(.99, 0) < .00001);
});

test('glide carries incoming speed and slows to rest without overshoot', () => {
    for (const speed of [-2, 0, 1, 2, 10]) {
        assert.equal(glide(0, speed), 0);
        assert.equal(glide(1, speed), 1);
        for (let i = 1; i <= 100; i++) assert.ok(glide(i / 100, speed) >= glide((i - 1) / 100, speed));
        assert.ok(1 - glide(.999, speed) < .00001);
    }
    assert.ok(glide(.001, 2) > .0019);
});

test('minimal cover buffers motion from either resting position', () => {
    assert.equal(scrollTarget(89, 600, 750, false), 89);
    assert.equal(scrollTarget(90, 600, 750, false), 600);
    assert.equal(scrollTarget(511, 600, 750, true), 511);
    assert.equal(scrollTarget(510, 600, 750, true), 0);
    assert.equal(scrollTarget(1024, 600, 750, true), 1024);
});

test('cover buffer respects viewport limits and short travel', () => {
    assert.equal(scrollTarget(47, 200, 320, false), 47);
    assert.equal(scrollTarget(96, 1200, 1440, false), 1200);
    assert.equal(scrollTarget(30, 60, 320, false), 60);
    assert.equal(scrollTarget(0, 0, 100, true), 0);
});
