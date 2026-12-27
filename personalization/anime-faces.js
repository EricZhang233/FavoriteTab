import { photoFaces, sceneMap, scatteredDetections, lightFocus } from './scene.js';

let cascade, photoModel, cascadeBytes;
export async function analyzePortraits(blob, segment) {
    if (!cascade) {
        const response = await fetch(new URL('./models/lbpcascade_animeface.xml', import.meta.url));
        if (!response.ok) throw Error('Missing face model');
        const bytes = await response.arrayBuffer();
        cascadeBytes = bytes.byteLength;
        cascade = parseCascade(new TextDecoder().decode(bytes));
    }
    const image = await createImageBitmap(blob);
    try {
        if (!photoModel) {
            const response = await fetch(new URL('./models/facefinder.bin', import.meta.url));
            if (response.ok) photoModel = await response.arrayBuffer();
        }
        const frame = analyzeFrame(cascade, photoModel, image);
        frame.analysis.animeBytes = cascadeBytes;
        frame.analysis.picoBytes = photoModel?.byteLength ?? 0;
        if (segment) {
            const start = performance.now();
            try { frame.mask = await segment(image, frame.analysis); }
            catch (error) {
                frame.segmentError = error.name;
                console.warn('U2-NetP', error.name);
            }
            frame.segmentMs = Math.round(performance.now() - start);
        }
        return frame;
    }
    finally { image.close(); }
}

export function analyzeFrame(model, photoModel, image, makeCanvas = (w, h) => new OffscreenCanvas(w, h)) {
    const ratio = Math.min(1, 520 / Math.max(image.width, image.height));
    const w = Math.max(1, Math.round(image.width * ratio)), h = Math.max(1, Math.round(image.height * ratio));
    const ctx = makeCanvas(w, h).getContext('2d');
    ctx.drawImage(image, 0, 0, w, h);
    const pixels = ctx.getImageData(0, 0, w, h).data;
    const start = performance.now();
    const scene = sceneMap(pixels, w, h);
    const lightY = lightFocus(pixels, w, h);
    const photoStart = performance.now();
    const real = photoModel ? photoFaces(photoModel, pixels, w, h) : [];
    for (const face of real) face.body = bodyContrast(pixels, w, h, face);
    const animeStart = performance.now();
    const anime = scanPortraits(model, image, makeCanvas);
    const scattered = scatteredDetections(anime);
    const faces = anime.map(face => ({ ...face, model: 'anime', scattered })).concat(real);
    const analysis = { sceneMs: Math.round(photoStart - start), picoMs: photoModel ? Math.round(animeStart - photoStart) : null,
        animeMs: Math.round(performance.now() - animeStart), resolution: [w, h] };
    return { scene, faces, lightY, analysis };
}

export function confirmedPortrait(face) {
    return face.confirmed && face.votes >= 2 && face.h >= .18;
}

export function parseCascade(xml) {
    const rects = [...xml.matchAll(/<rect>([^<]+)</g)].map(m => m[1].trim().split(/\s+/).map(Number));
    const stages = [...xml.matchAll(/<stageThreshold>([^<]+)<\/stageThreshold>(.*?)<\/weakClassifiers>/gs)].map(m => ({
        threshold: Number(m[1]),
        tests: [...m[2].matchAll(/<internalNodes>([^<]+)<\/internalNodes>\s*<leafValues>([^<]+)</g)].map(t => {
            const values = t[1].trim().split(/\s+/).map(Number);
            const [yes, no] = t[2].trim().split(/\s+/).map(Number);
            const [x, y, w, h] = rects[values[2]];
            return { x, y, w, h, bits: new Int32Array(values.slice(3)), yes, no };
        }),
    }));
    if (stages.length !== 20 || stages.some(stage => !stage.tests.length)) throw Error('Invalid cascade');
    return stages;
}

function equalize(pixels) {
    const gray = new Uint8Array(pixels.length / 4);
    const counts = new Uint32Array(256);
    for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
        gray[i] = (pixels[p] * 77 + pixels[p + 1] * 150 + pixels[p + 2] * 29) >> 8;
        counts[gray[i]]++;
    }
    const first = counts.find(n => n);
    if (!first || first === gray.length) return null;
    let sum = 0;
    for (let i = 0; i < 256; i++) {
        sum += counts[i];
        counts[i] = Math.round(255 * Math.max(0, sum - first) / (gray.length - first));
    }
    for (let i = 0; i < gray.length; i++) gray[i] = counts[gray[i]];
    return gray;
}

function match(table, stride, origin, stages) {
    for (let index = 0; index < stages.length; index++) {
        const stage = stages[index];
        let score = 0;
        for (const t of stage.tests) {
            const p = origin + t.x + t.y * stride, dx = t.w, dy = t.h * stride;
            const a = table[p], b = table[p + dx], c = table[p + dx * 2], d = table[p + dx * 3];
            const e = table[p + dy], f = table[p + dy + dx], g = table[p + dy + dx * 2], h = table[p + dy + dx * 3];
            const i = table[p + 2 * dy], j = table[p + 2 * dy + dx], k = table[p + 2 * dy + dx * 2], l = table[p + 2 * dy + dx * 3];
            const m = table[p + 3 * dy], n = table[p + 3 * dy + dx], o = table[p + 3 * dy + dx * 2], q = table[p + 3 * dy + dx * 3];
            const center = f - g - j + k;
            const code = (a - b - e + f >= center) << 7 | (b - c - f + g >= center) << 6 |
                (c - d - g + h >= center) << 5 | (g - h - k + l >= center) << 4 |
                (k - l - o + q >= center) << 3 | (j - k - n + o >= center) << 2 |
                (i - j - m + n >= center) << 1 | (e - f - i + j >= center);
            score += (t.bits[code >> 5] & (1 << (code & 31))) ? t.yes : t.no;
        }
        if (score < stage.threshold) return index + 1 / (1 + stage.threshold - score);
    }
    return stages.length;
}

export function detectFaces(model, pixels, width, height) {
    const gray = equalize(pixels);
    if (!gray) return [];
    const groups = [];
    let best = 0, fallback;
    const table = new Int32Array((width + 1) * (height + 1));
    for (let scale = 1; scale * 24 <= Math.min(width, height); scale *= 1.12) {
        const w = Math.floor(width / scale), h = Math.floor(height / scale), stride = w + 1;
        table.fill(0, 0, stride);
        for (let y = 0; y < h; y++) {
            let sum = 0;
            const row = Math.floor((y + .5) * scale) * width;
            const start = (y + 1) * stride;
            table[start] = 0;
            for (let x = 0; x < w; x++) {
                sum += gray[row + Math.floor((x + .5) * scale)];
                table[start + x + 1] = sum + table[start + x + 1 - stride];
            }
        }
        for (let y = 0; y <= h - 24; y++) {
            for (let x = 0; x <= w - 24; x++) {
                const rank = match(table, stride, y * stride + x, model);
                if (rank < model.length) {
                    if (rank > best) {
                        best = rank;
                        fallback = { x: (x + 12) * scale, y: (y + 12) * scale, size: 24 * scale, count: 0 };
                    }
                    continue;
                }
                const cx = (x + 12) * scale, cy = (y + 12) * scale, size = 24 * scale;
                const group = groups.find(g => Math.abs(g.x - cx) < size * .25 && Math.abs(g.y - cy) < size * .25 && size < g.size * 1.65);
                if (!group) groups.push({ x: cx, y: cy, size, count: 1 });
                else {
                    group.count++;
                    group.x += (cx - group.x) / group.count;
                    group.y += (cy - group.y) / group.count;
                    group.size += (size - group.size) / group.count;
                }
            }
        }
    }
    if (!groups.length && fallback) groups.push(fallback);
    return groups.sort((a, b) => b.count - a.count).slice(0, 20)
        .map(g => ({ x: g.x / width, y: g.y / height, w: g.size / width, h: g.size / height, votes: g.count, rank: g.count ? model.length : best }));
}

export function selectFaces(faces) {
    const score = f => f.votes * (1 + (f.body ?? 0) * .6) + (f.paired ? 2 : 0);
    const sorted = [...faces].sort((a, b) => score(b) - score(a) || b.rank - a.rank || b.h - a.h);
    if (!sorted.length || score(sorted[0]) < 5) return sorted.slice(0, 1);
    return sorted.filter(f => f.votes >= 3 || (f.paired && f.votes >= 2));
}

function bodyContrast(pixels, width, height, face) {
    const span = face.h * height;
    const cx = face.x * width, cy = face.y * height;
    function sample(dx, dy) {
        const x = Math.round(cx + dx * span), y = Math.round(cy + dy * span);
        if (x < 1 || x >= width - 1 || y < 1 || y >= height - 1) return;
        const i = (y * width + x) * 4;
        if (!pixels[i + 3]) return;
        return [0, 1, 2].map(k => (pixels[i + k - 4] + pixels[i + k] + pixels[i + k + 4]) / 3);
    }
    let sum = 0, count = 0;
    for (let row = 0; row < 10; row++) {
        const dy = .65 + row * .18;
        const left = sample(-1.55, dy), right = sample(1.55, dy);
        if (!left || !right) continue;
        const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
        for (const dx of [-.35, 0, .35]) {
            const mid = sample(dx, dy);
            if (!mid) continue;
            const contrast = (distance(mid, left) + distance(mid, right) - distance(left, right)) / 2;
            sum += Math.min(1, contrast / 90);
            count++;
        }
    }
    return count >= 9 ? +(sum / count).toFixed(3) : 0;
}

function eyeCenter(pixels, width, height, face) {
    const size = face.h * height;
    const cx = face.x * width, cy = face.y * height;
    const centers = [];
    for (const side of [-1, 1]) {
        let mass = 0, sum = 0;
        for (let x = Math.round(cx + side * size * .22 - size * .13); x < cx + side * size * .22 + size * .13; x++) {
            for (let y = Math.round(cy - size * .22); y < cy + size * .1; y++) {
                const i = (y * width + x) * 4;
                const weight = Math.max(0, 100 - (pixels[i] + 2 * pixels[i + 1] + pixels[i + 2]) / 4);
                sum += weight * x;
                mass += weight;
            }
        }
        if (!mass) return face.x;
        centers.push(sum / mass);
    }
    return (centers[0] + centers[1]) / (2 * width);
}

function interior(face) {
    return face.x > .16 && face.x < .84 && face.y > .1 && face.y < .9;
}

export function scanPortraits(model, image, makeCanvas = (w, h) => new OffscreenCanvas(w, h)) {
    const faces = [];
    const longest = Math.max(image.width, image.height);
    const scans = [[0, 520], [90, 420], [-90, 420], [0, 960], [0, 960, true], [-30, 420], [30, 420]];
    const short = Math.min(image.width, image.height);
    if (short >= 180 && longest / short <= 3) {
        for (const [angle, height] of [[10, 114], [12, 114], [8, 140], [6, 178]]) {
            const resolution = Math.round(height * longest / short);
            for (const direction of [-1, 1]) {
                scans.push([angle * direction, resolution, false, true]);
                if (height === 178) scans.push([angle * direction, resolution, true, true]);
            }
        }
    }
    for (const [degrees, resolution, mirror, closeUp] of scans) {
        if (closeUp && faces.some(face => interior(face) && face.votes >= 3)) break;
        if (resolution === 960 && longest <= 520) continue;
        const ratio = Math.min(1, resolution / longest);
        const w = Math.max(1, Math.round(image.width * ratio)), h = Math.max(1, Math.round(image.height * ratio));
        const sideways = Math.abs(degrees) === 90;
        const cw = sideways ? h : w, ch = sideways ? w : h;
        const ctx = makeCanvas(cw, ch).getContext('2d');
        if (closeUp) ctx.imageSmoothingQuality = 'high';
        const angle = degrees * Math.PI / 180;
        ctx.translate(cw / 2, ch / 2);
        if (mirror) ctx.scale(-1, 1);
        ctx.rotate(angle);
        ctx.drawImage(image, -w / 2, -h / 2, w, h);
        const pixels = ctx.getImageData(0, 0, cw, ch).data;
        const candidates = detectFaces(model, pixels, cw, ch);
        if (!degrees && !candidates.length) continue;
        for (const face of candidates) {
            if (closeUp && (!face.votes || face.h * ch < Math.min(w, h) * .18)) continue;
            face.body = bodyContrast(pixels, cw, ch, face);
            if (mirror) face.x = 1 - face.x;
            const center = sideways ? eyeCenter(pixels, cw, ch, face) : face.x;
            const dx = (center - .5) * cw, dy = (face.y - .5) * ch;
            const size = face.h * ch;
            face.w = size / w;
            face.h = size / h;
            face.angle = degrees;
            const x = .5 + (dx * Math.cos(angle) + dy * Math.sin(angle)) / w;
            const y = .5 + (dy * Math.cos(angle) - dx * Math.sin(angle)) / h;
            if (x < 0 || x > 1 || y < 0 || y > 1) continue;
            const old = faces.find(f => Math.hypot((x - f.x) * w, (y - f.y) * h) < Math.max(face.w, f.w) * w * .42);
            if (!old) faces.push({ ...face, x, y });
            else {
                if (mirror && old.angle === 0 && !closeUp) old.confirmed = true;
                if (closeUp && old.votes && old.angle !== degrees &&
                    Math.abs(old.angle - degrees) <= 20 && Math.min(face.h, old.h) > Math.max(face.h, old.h) * .7) {
                    old.confirmed = true;
                }
                const votes = old.votes + face.votes;
                if (face.rank > old.rank || (face.rank === old.rank && face.votes > old.votes)) Object.assign(old, face, { x, y });
                old.votes = votes;
            }
        }
        if (degrees === -90 && faces.some(f => interior(f) && f.votes >= (f.angle ? 9 : 5))) {
            const likelySolo = faces.some(f => f.votes >= 5 && interior(f) &&
                (f.angle || f.h >= .3 || Math.abs(f.x - .5) < .1));
            if (likelySolo || faces.filter(f => f.votes >= 3).length >= 2) break;
        }
        if (mirror && faces.some(f => interior(f) && f.votes >= 5)) break;
    }
    for (const face of faces) {
        face.paired = face.votes >= 2 && faces.some(other => other !== face && other.votes >= 2 &&
            Math.abs(other.angle - face.angle) <= 30 &&
            Math.abs(other.x - face.x) > Math.max(other.w, face.w) &&
            Math.abs(other.y - face.y) < Math.max(other.h, face.h) &&
            Math.min(other.h, face.h) > Math.max(other.h, face.h) * .55);
    }
    return selectConfirmedFaces(faces);
}

export function selectConfirmedFaces(faces) {
    const supported = face => face.body >= .12 || (face.x > .16 && face.x < .84 && face.y > .15 && face.y < .85);
    const verified = faces.filter(face => face.confirmed && face.votes >= 3 && supported(face));
    const edgeOnly = verified.length && !verified.some(interior);
    if (verified.length) return selectFaces(faces.filter(face => verified.includes(face) || (face.votes >= 9 && supported(face)) ||
        (edgeOnly && interior(face) && face.votes >= 3 && Math.abs(face.angle ?? 0) <= 30) ||
        (face.paired && verified.some(other => Math.abs(other.angle - face.angle) <= 30 &&
            Math.abs(other.y - face.y) < Math.min(other.h, face.h)))));
    return selectFaces(faces);
}
