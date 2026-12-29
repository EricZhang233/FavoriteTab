import { pulse, result, transaction } from '../shared/database.js';
import { clearWallpapers, fingerprint } from './wallpaper-queue.js';
import { sceneScores, subjectProfile, subjectScore } from './scene.js';
import { confirmedPortrait } from './anime-faces.js';
import { analyzeInWorker } from './analysis-client.js';
import { pageTasks } from '../shared/page-tasks.js';
import { backgroundPool } from '../background/task-pool.js';

export const framingVersion = 4;
export const slots = ['header', 'page', 'minimal'];
export const centered = { x: .5, y: .5, zoom: 1 };
const limit = 20 * 1024 * 1024;
const clamp = n => Math.max(0, Math.min(1, n));

export function frameSize(image, width, height) {
    const scale = Math.max(width / image.width, height / image.height) * image.zoom;
    return { width: image.width * scale, height: image.height * scale };
}

export function pan(image, width, height, dx, dy) {
    const size = frameSize(image, width, height);
    const move = (p, delta, extra) => extra < .01 ? p : clamp(p - delta / extra);
    return { x: move(image.x, dx, size.width - width), y: move(image.y, dy, size.height - height) };
}

export async function detectHeader(blob) {
    let result;
    await pageTasks('analysis', [blob], async image => { result = await detect(image); });
    return result;
}

async function detect(blob) {
    let worker, timer;
    try {
        worker = new Worker(new URL('../background/compute-worker.js', import.meta.url), { type: 'module' });
        return await new Promise(resolve => {
            timer = setTimeout(() => resolve(null), 18000);
            worker.onmessage = event => resolve(event.data);
            worker.onerror = () => resolve(null);
            worker.postMessage({ type: 'portrait', blob });
        });
    } catch {
        return null;
    } finally {
        clearTimeout(timer);
        worker?.terminate();
    }
}

export function focusY(image, width, height) {
    if (!image.autoFocus || image.manualY || !width || !height) return image.y;
    const size = frameSize(image, width, height);
    const band = height / size.height;
    if (band >= .99999) return image.y;
    const left = image.x * (size.width - width);
    const scene = sceneScores(image.scene, left / size.width, width / size.width, band);
    const subject = subjectProfile(image.mask, left / size.width, width / size.width);
    const light = Number.isFinite(image.lightY);
    const candidates = (image.faces ?? []).filter(face => face.x * size.width >= left && face.x * size.width <= left + width &&
        Number.isFinite(face.y) && face.h > 0);
    const faces = [];
    for (const face of candidates) {
        const match = faces.find(other => other.model !== face.model && !other.agreement &&
            Math.min(other.h, face.h) > .5 * Math.max(other.h, face.h) &&
            Math.hypot((other.x - face.x) * size.width / size.height, other.y - face.y) < Math.min(other.h, face.h) * .42);
        if (!match) faces.push({ ...face });
        else {
            match.agreement = true;
            match.y = (match.y + face.y) / 2;
            match.h = (match.h + face.h) / 2;
            match.body = Math.max(match.body ?? 0, face.body ?? 0);
        }
    }
    const group = faces.filter(face => face.paired && face.votes >= 2);
    const groupSize = group.length >= 2 && group.some(face => face.votes >= 4)
        ? Math.max(...group.map(face => face.h)) : 0;
    const unsupported = face => groupSize > 0 && face.h > groupSize * 1.8 &&
        !face.confirmed && face.votes <= 3 && face.body < .12;
    const confidence = faces.map(face => {
        if (face.agreement) return 1.25;
        const votes = face.votes ?? 0;
        const evidence = face.model === 'pico' ? clamp((face.score ?? 0) / 18) * clamp(votes / 4) :
            confirmedPortrait(face) ? .95 : clamp(votes / 6) ** 2 + (face.confirmed ? .18 : 0);
        const support = (face.paired ? .18 : 0) + (face.body ?? 0) * .3 * Math.min(1, votes / 5);
        return (evidence + support) * (face.scattered || unsupported(face) ? .12 : 1);
    });
    const largest = Math.max(...faces.map((face, i) => face.h * Math.min(1, confidence[i] * 2)));
    const weights = faces.map((face, i) => {
        const x = (face.x * size.width - left) / width;
        const edge = Math.min(x, 1 - x);
        const half = (face.w * size.width || face.h * size.height) / (2 * width);
        const coverage = clamp(.5 + edge / (2 * half));
        const centrality = .2 + .8 * clamp(edge / .28) ** 2;
        const prominence = .45 + .55 * clamp(face.h / largest) ** 2;
        const tilt = face.angle && !face.confirmed && !face.agreement && face.votes <= 2 ? .55 : 1;
        const row = Math.max(0, Math.min(63, Math.floor(face.y * 64)));
        const col = Math.max(0, Math.min(63, Math.floor(face.x * 64)));
        const foreground = subject ? image.mask[row * 64 + col] / 255 : 1;
        return confidence[i] * prominence * centrality * coverage * tilt * (.68 + .32 * foreground);
    });
    let best = -Infinity, y = image.y;
    const eyes = faces.map(face => face.y - face.h * .07 * Math.cos((face.angle ?? 0) * Math.PI / 180));
    const targets = faces.map((face, i) => {
        const spare = Math.max(0, band / 2 - face.h * .95);
        const shift = Math.min(spare, face.h * .9) * (face.body ?? 0) * Math.cos((face.angle ?? 0) * Math.PI / 180);
        return eyes[i] + shift;
    });
    const strongest = Math.max(0, ...weights);
    if (!scene && !light && !subject && (!faces.length || (image.scene && strongest < .1))) return image.y;
    const offsets = new Set();
    const add = center => offsets.add(clamp((center - band / 2) / (1 - band)));
    for (const a of targets) for (const b of targets) add((a + b) / 2);
    if (light) add(image.lightY);
    if (subject) add(subject.center);
    if (scene || subject) for (let i = 0; i <= 128; i++) offsets.add(i / 128);
    for (const offset of offsets) {
        const center = offset * (1 - band) + band / 2;
        let score = scene ? .48 * scene[Math.round(offset * 128)] : 0;
        if (subject) score += (.25 + .62 * (1 - clamp(strongest))) * subjectScore(subject, center, band);
        if (light) score += (.18 + .85 * (1 - clamp(strongest))) *
            clamp(1 - Math.abs(center - image.lightY) / Math.max(.09, band * .6));
        let paired = 0;
        for (const [i, face] of faces.entries()) {
            const distance = Math.abs(eyes[i] - center);
            const margin = Math.min(band * .4, face.h * .55);
            const room = band / 2 - distance;
            const visible = .6 * clamp(room / margin) + .4 * clamp(room / (margin * .2));
            if (face.paired && face.votes >= 3 && weights[i] > .2) paired += clamp(room / (band * .08));
            score += weights[i] * visible * (1 - .5 * Math.abs(targets[i] - center) / band);
        }
        score += .55 * clamp(paired - 1);
        if (score > best) { best = score; y = offset; }
    }
    return y;
}

export function coverFrame(image, width, height) {
    const size = frameSize(image, width, height);
    return {
        ...size,
        left: (width - size.width) * image.x,
        top: (height - size.height) * focusY(image, width, height)
    };
}

export function coverPath(image, viewportWidth, viewportHeight, width, height) {
    return Array.from({ length: 6 }, (_, i) => coverFrame(image,
        viewportWidth + (width - viewportWidth) * i / 5,
        viewportHeight + (height - viewportHeight) * i / 5));
}

function curve(values, unit = 'px') {
    const terms = values.map((value, i) => {
        const weight = [1, 5, 10, 10, 5, 1][i];
        return value * weight + unit + ' * var(--collapse)'.repeat(i) + ' * (1 - var(--collapse))'.repeat(5 - i);
    });
    return 'calc(' + terms.join(' + ') + ')';
}

export function position(element, image, width, height, cover = false) {
    if (cover) {
        const frames = coverPath(image, innerWidth, innerHeight, width, height);
        const start = frames[0];
        const x = curve(frames.map(frame => frame.left));
        const y = curve(frames.map(frame => frame.top));
        const scale = curve(frames.map(frame => frame.width / start.width), '');
        Object.assign(element.style, {
            position: 'absolute', left: '0', top: '0',
            width: start.width + 'px', height: start.height + 'px',
            transformOrigin: '0 0',
            transform: `translate3d(${x}, ${y}, 0) scale(${scale})`
        });
        return;
    }
    const point = image.x * 100 + '% ' + focusY(image, width, height) * 100 + '%';
    element.style.objectPosition = point;
    element.style.transformOrigin = point;
    element.style.transform = 'scale(' + image.zoom + ')';
}

const upgrades = new Map();
export async function readWallpaper(slot, displayOnly = false) {
    const key = 'wallpaper:' + slot;
    const image = await transaction(['settings'], 'readonly', store => result(store.get(key)));
    if (slot === 'page' || !image?.autoFocus || image.framingVersion === framingVersion) return image;
    if (displayOnly) {
        void pulse('wallpaperDemand', { slot, token: crypto.randomUUID() });
        return { ...image, pendingFraming: true };
    }
    if (!upgrades.has(image.id)) {
        upgrades.set(image.id, upgradeFraming(slot, key, image).finally(() => upgrades.delete(image.id)));
    }
    return upgrades.get(image.id);
}

async function upgradeFraming(slot, key, image) {
    const analysis = typeof Worker === 'function' ? await detectHeader(image.blob)
        : await backgroundPool.submit('analysis', () => analyzeInWorker(image.blob, new AbortController().signal)).promise.catch(() => null);
    return transaction(['settings'], 'readwrite', async store => {
        const current = await result(store.get(key));
        if (current?.id !== image.id || current.framingVersion === framingVersion) return current;
        await clearWallpapers(store, slot);
        const fresh = { ...current, faces: analysis?.faces ?? [], scene: analysis?.scene, lightY: analysis?.lightY,
            mask: analysis?.mask, segmentMs: analysis?.segmentMs, segmentError: analysis?.segmentError, analysis: analysis?.analysis,
            framingVersion, queueId: crypto.randomUUID(), id: crypto.randomUUID() };
        store.put(fresh, key);
        return fresh;
    });
}

const dismissedKey = slot => 'wallpaper-api-dismissed:' + slot;
const pendingKey = slot => 'wallpaper-api-pending:' + slot;

export function readPendingApi(slot) {
    return transaction(['settings'], 'readonly', store => result(store.get(pendingKey(slot))));
}

export async function savePendingApi(slot, api, minutes = 0) {
    if (!slots.includes(slot)) throw Error('Unknown wallpaper');
    if (api) api = wallpaperApis(api).join('\n');
    await transaction(['settings'], 'readwrite', store => {
        if (api) store.put({ api, minutes }, pendingKey(slot));
        else store.delete(pendingKey(slot));
    });
}

export function readWallpaperApiDismissed(slot) {
    return transaction(['settings'], 'readonly', async store =>
        (await result(store.get(dismissedKey(slot)))) === true);
}

async function setApiDismissed(slot, dismissed) {
    if (!slots.includes(slot)) throw Error('Unknown wallpaper');
    await transaction(['settings'], 'readwrite', store => {
        if (dismissed) store.put(true, dismissedKey(slot));
        else store.delete(dismissedKey(slot));
    });
    await pulse('wallpaperDefaultChanged', { slot, dismissed, token: crypto.randomUUID() });
}

export function dismissWallpaperApi(slot) {
    return setApiDismissed(slot, true);
}

export function restoreWallpaperApiDefault(slot) {
    return setApiDismissed(slot, false);
}

async function persistWallpaper(slot, image, expected, dismissed = false, replace = false, id = crypto.randomUUID()) {
    if (!slots.includes(slot)) throw Error('Unknown wallpaper');
    const key = 'wallpaper:' + slot;
    const hash = image?.api ? await fingerprint(image.blob) : null;
    const saved = await transaction(['settings'], 'readwrite', async store => {
        const previous = await result(store.get(key));
        if (expected !== undefined && (previous?.id ?? null) !== expected) return false;
        if (!image || replace) store.delete(pendingKey(slot));
        const reset = !image?.api || previous?.api !== image.api || previous.autoFocus !== image.autoFocus ||
            (slot !== 'page' && image.autoFocus && previous.framingVersion !== framingVersion);
        if (reset) await clearWallpapers(store, slot);
        const queueId = reset ? crypto.randomUUID() : previous.queueId;
        if (image) store.put({ ...image, hash, queueId, framingVersion, id, updated: Date.now() }, key);
        else store.delete(key);
        if (dismissed) store.put(true, dismissedKey(slot));
        return true;
    });
    if (!saved) return false;
    await pulse('wallpaperChanged', { slot, token: crypto.randomUUID() });
    return true;
}

export function saveWallpaper(slot, image, expected, replace = false, id) {
    return persistWallpaper(slot, image, expected, false, replace, id);
}

export function removeWallpaper(slot, expected) {
    return persistWallpaper(slot, null, expected, true);
}

export function nextRefresh(image, opening, now = Date.now()) {
    if (!image?.api) return null;
    if (!image.minutes) return opening ? 0 : null;
    return Math.max(0, image.updated + image.minutes * 60000 - now);
}

function endpoint(value, base) {
    if (typeof value !== 'string' || !value.trim()) throw Error('Missing URL');
    const url = new URL(value, base);
    if (url.protocol !== 'https:' || url.username || url.password) throw Error('Expected HTTPS');
    return url.href;
}

async function download(url, signal, max) {
    const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' });
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > max) {
        await response.body?.cancel();
        throw Error('Image unavailable');
    }
    const parts = [];
    let total = 0;
    const reader = response.body.getReader();
    while (true) {
        const { done, value: chunk } = await reader.read();
        if (done) break;
        total += chunk.length;
        if (total > max) {
            await reader.cancel();
            throw Error('Response too large');
        }
        parts.push(chunk);
    }
    return { blob: new Blob(parts, { type: response.headers.get('content-type') || '' }), url: response.url || url };
}

export function wallpaperApis(value) {
    const urls = new Set();
    for (const [index, line] of value.split(/\r\n?|\n/).entries()) {
        if (!line.trim()) continue;
        try {
            const url = new URL(endpoint(line.trim()));
            url.hash = '';
            urls.add(url.href);
        } catch {
            throw Object.assign(new Error('Expected HTTPS'), { line: index + 1 });
        }
    }
    if (!urls.size) throw new Error('Missing URL');
    return [...urls];
}

export async function fetchWallpaper(api, signal) {
    const urls = wallpaperApis(api);
    const first = await download(urls[Math.floor(Math.random() * urls.length)], signal, limit);
    if (!first.blob.type.includes('json') && !first.blob.type.startsWith('text/')) return first.blob;
    if (first.blob.size > 1024 * 1024) throw Error('Unexpected response');
    const text = (await first.blob.text()).trim();
    let value;
    try { value = JSON.parse(text); } catch { value = endpoint(text); }
    value = value?.data ?? value?.images ?? value;
    if (Array.isArray(value)) value = value[0];
    const link = value?.url ?? value?.image ?? value?.imgurl ?? value;
    return (await download(endpoint(link, first.url), signal, limit)).blob;
}

export async function prepareWallpaper(file) {
    if (!file.size || file.size > limit) throw Error('Invalid file size');
    const bitmap = await createImageBitmap(file);
    try {
        const ratio = Math.min(1, 4096 / Math.max(bitmap.width, bitmap.height));
        const width = Math.max(1, Math.round(bitmap.width * ratio));
        const height = Math.max(1, Math.round(bitmap.height * ratio));
        const canvas = new OffscreenCanvas(width, height);
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(bitmap, 0, 0, width, height);
        const blob = await canvas.convertToBlob({ type: 'image/webp', quality: .94 });
        return { blob, width, height, ...centered };
    } finally {
        bitmap.close();
    }
}
