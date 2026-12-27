/*
models/facefinder.bin · https://github.com/nenadmarkus/pico
The MIT License

Copyright (c) 2013 Nenad Markus

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
*/

export function photoFaces(buffer, pixels, width, height) {
    const data = new DataView(buffer), offsets = new Int8Array(buffer);
    const depth = data.getInt32(8, true), trees = data.getInt32(12, true);
    if (depth !== 6 || trees !== 468 || buffer.byteLength !== 16 + trees * 512) throw Error('Invalid facefinder');
    const gray = new Uint8Array(width * height);
    for (let i = 0; i < gray.length; i++) {
        const p = i * 4;
        gray[i] = (pixels[p] * 77 + pixels[p + 1] * 150 + pixels[p + 2] * 29) >> 8;
    }
    function confidence(origin, size) {
        let sum = 0, margin;
        for (let base = 16; base < buffer.byteLength; base += 512) {
            let index = 0;
            for (let level = 0; level < depth; level++) {
                const pos = base + 4 * index;
                const a = origin + (offsets[pos] * size >> 8) * width + (offsets[pos + 1] * size >> 8);
                const b = origin + (offsets[pos + 2] * size >> 8) * width + (offsets[pos + 3] * size >> 8);
                index = 2 * index + 1 + Number(gray[a] <= gray[b]);
            }
            sum += data.getFloat32(base + 4 * index, true);
            margin = sum - data.getFloat32(base + 508, true);
            if (margin <= 0) return 0;
        }
        return margin;
    }
    const groups = [];
    for (let size = 24; size <= Math.min(width, height); size = Math.ceil(size * 1.16)) {
        const step = Math.max(2, Math.floor(size * .08)), edge = Math.ceil(size / 2);
        for (let y = edge; y <= height - edge; y += step) for (let x = edge; x <= width - edge; x += step) {
            const score = confidence(y * width + x, size);
            if (!score) continue;
            let group = groups.find(g => Math.hypot(x - g.x, y - g.y) < size * .32 && g.size > size * .55);
            if (!group) {
                group = { x, y, size, score: 0, votes: 0 };
                groups.push(group);
            }
            group.votes++;
            group.score += score;
            for (const [key, value] of [['x', x], ['y', y], ['size', size]]) group[key] += (value - group[key]) * score / group.score;
        }
    }
    return groups.filter(g => g.score >= 5 && g.votes >= 2).sort((a, b) => b.score - a.score).slice(0, 12)
        .map(g => ({ x: g.x / width, y: g.y / height, w: g.size / width, h: g.size / height,
            votes: g.votes, score: +g.score.toFixed(2), model: 'pico', angle: 0 }));
}

const cols = 48, rows = 64;
export function lightFocus(pixels, width, height) {
    let mass = 0, sum = 0, squares = 0;
    for (let x = 0; x < width; x++) {
        const weight = Math.sin(Math.PI * (x + .5) / width) ** 2;
        for (let y = 0; y < height; y++) {
            const i = (y * width + x) * 4;
            const light = (pixels[i] + 2 * pixels[i + 1] + pixels[i + 2]) / 4;
            if (light <= 230) continue;
            const value = (light - 230) / 25 * weight * pixels[i + 3] / 255;
            const position = (y + .5) / height;
            mass += value;
            sum += value * position;
            squares += value * position ** 2;
        }
    }
    if (mass < width * height * .012 || mass > width * height * .15) return null;
    const center = sum / mass;
    const spread = Math.sqrt(Math.max(0, squares / mass - center ** 2));
    if (center <= .2 || center >= .8 || spread >= .18) return null;
    return center - spread / 3;
}

export function sceneMap(pixels, width, height) {
    const map = new Float32Array(cols * rows), counts = new Uint32Array(map.length);
    function contrast(a, b) {
        return Math.abs(pixels[a] - pixels[b]) + Math.abs(pixels[a + 1] - pixels[b + 1]) + Math.abs(pixels[a + 2] - pixels[b + 2]);
    }
    const r = Math.max(1, Math.round(Math.min(width, height) / 40));
    for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
        const p = (y * width + x) * 4;
        const cell = Math.floor(y * rows / height) * cols + Math.floor(x * cols / width);
        const dx = Math.min(x, width - 1 - x, r) * 4, dy = Math.min(y, height - 1 - y, r) * width * 4;
        const edge = contrast(p - 4, p + 4) + contrast(p - width * 4, p + width * 4);
        const broad = contrast(p - dx, p + dx) + contrast(p - dy, p + dy);
        map[cell] += (Math.min(180, edge) + Math.min(360, broad) * .65) * pixels[p + 3] / 255;
        counts[cell]++;
    }
    return Uint8Array.from(map, (value, i) => Math.round(value / (counts[i] || 1) * .6));
}

export function scatteredDetections(faces) {
    if (faces.length < 4 || faces.some(face => face.votes >= 7 || face.score >= 9)) return false;
    const ys = faces.map(face => face.y);
    return Math.max(...ys) - Math.min(...ys) > .4 &&
        !faces.some(a => faces.filter(b => Math.abs(a.y - b.y) <= Math.max(.065, a.h)).length > faces.length * .6);
}

export function subjectProfile(mask, left, span) {
    if (mask?.length !== 4096) return null;
    const rows = new Float32Array(64);
    let mass = 0, moment = 0, peak = 0, total = 0;
    for (let x = 0; x < 64; x++) {
        const u = ((x + .5) / 64 - left) / span;
        if (u < 0 || u > 1) continue;
        const weight = .3 + .7 * Math.sin(Math.PI * u) ** 2;
        total += weight;
        for (let y = 0; y < 64; y++) {
            const value = mask[y * 64 + x] / 255;
            const strength = weight * value ** 2;
            rows[y] += strength;
            mass += strength;
            moment += strength * (y + .5) / 64;
            peak = Math.max(peak, value);
        }
    }
    const coverage = mass / (64 * total);
    if (!total || peak < .45 || coverage < .004 || coverage > .93) return null;
    const max = Math.max(...rows);
    const center = moment / mass;
    let spread = 0;
    for (let i = 0; i < 64; i++) spread += rows[i] * ((i + .5) / 64 - center) ** 2;
    return { rows, max, center: center - .4 * Math.sqrt(spread / mass), peak };
}

export function subjectScore(profile, center, band) {
    let score = 0, weight = 0;
    for (let i = 0; i < 64; i++) {
        const distance = Math.abs((i + .5) / 64 - center) / Math.max(.025, band / 2);
        if (distance >= 1) continue;
        score += profile.rows[i] * (1 - distance * distance);
        weight += 1 - distance * distance;
    }
    const alignment = Math.max(0, 1 - Math.abs(profile.center - center) / Math.max(.2, band));
    return profile.peak * (.6 * score / (profile.max * weight) + .4 * alignment);
}

export function sceneScores(map, left, span, band) {
    if (map?.length !== rows * cols) return null;
    const profile = new Float32Array(rows);
    for (let x = Math.floor(left * cols); x < Math.min(cols, Math.ceil((left + span) * cols)); x++) {
        const across = ((x + .5) / cols - left) / span;
        const weight = .35 + .65 * Math.sin(Math.PI * across) ** 2;
        for (let y = 0; y < rows; y++) profile[y] += weight * Math.sqrt(map[y * cols + x]);
    }
    const peak = Math.max(...profile);
    if (!peak) return null;
    const scores = new Float32Array(129);
    for (let i = 0; i <= 128; i++) {
        const center = band / 2 + (1 - band) * i / 128;
        let score = 0, weight = 0;
        for (let y = 0; y < rows; y++) {
            const d = Math.abs((y + .5) / rows - center) / Math.max(band / 2, .04);
            if (d >= 1) continue;
            score += profile[y] * (1 - d * d);
            weight += 1 - d * d;
        }
        scores[i] = score / weight;
    }
    const best = Math.max(...scores);
    if (!best) return null;
    for (let i = 0; i <= 128; i++) {
        const center = band / 2 + (1 - band) * i / 128;
        scores[i] = scores[i] / best - 1.9 * (center - .5) ** 2 - .26 * (i / 64 - 1) ** 6;
    }
    return scores;
}
