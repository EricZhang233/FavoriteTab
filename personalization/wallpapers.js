import { pulse, result, transaction } from '../shared/database.js';
import { clearWallpapers, fingerprint } from './wallpaper-queue.js';
import { sceneFocus } from './scene.js';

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
    let worker, timer;
    try {
        worker = new Worker(new URL('./face-worker.js', import.meta.url), { type: 'module' });
        return await new Promise(resolve => {
            timer = setTimeout(() => resolve(null), 5000);
            worker.onmessage = event => resolve(event.data);
            worker.onerror = () => resolve(null);
            worker.postMessage(blob);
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
    const faces = (image.faces ?? []).filter(face => face.x * size.width >= left && face.x * size.width <= left + width);
    if (image.scene && !faces.some(face => face.votes >= 3 || face.paired || face.score >= 9)) {
        return sceneFocus(image.scene, left / size.width, width / size.width, band, image.y, faces[0]);
    }
    if (!faces.length) return image.y;
    let best = -Infinity, y = image.y;
    const eyes = faces.map(face => face.y - face.h * .07 * Math.cos((face.angle ?? 0) * Math.PI / 180));
    const targets = faces.map((face, i) => {
        const spare = Math.max(0, band / 2 - face.h * .95);
        const shift = Math.min(spare, face.h * .9) * (face.body ?? 0) * Math.cos((face.angle ?? 0) * Math.PI / 180);
        return eyes[i] + shift;
    });
    for (const a of targets) for (const b of targets) {
        const offset = clamp(((a + b) / 2 - band / 2) / (1 - band));
        const center = offset * (1 - band) + band / 2;
        let score = 0;
        for (const [i, face] of faces.entries()) {
            const distance = Math.abs(eyes[i] - center);
            const weight = 1 + Math.min(.5, face.h) + Math.min(.35, face.votes / 40) + (face.body ?? 0) * .5 + (face.paired ? .3 : 0);
            const margin = Math.min(band * .22, face.h * .14);
            const visible = clamp((band / 2 - distance) / margin);
            score += weight * visible * (1 - .25 * Math.abs(targets[i] - center) / band);
        }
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

export function readWallpaper(slot) {
    return transaction(['settings'], 'readonly', store => result(store.get('wallpaper:' + slot)));
}

const dismissedKey = slot => 'wallpaper-api-dismissed:' + slot;

export function readWallpaperApiDismissed(slot) {
    return transaction(['settings'], 'readonly', async store =>
        (await result(store.get(dismissedKey(slot)))) === true);
}

export function dismissWallpaperApi(slot) {
    return transaction(['settings'], 'readwrite', store => {
        store.put(true, dismissedKey(slot));
    });
}

export function restoreWallpaperApiDefault(slot) {
    return transaction(['settings'], 'readwrite', store => {
        store.delete(dismissedKey(slot));
    });
}

async function persistWallpaper(slot, image, expected, dismissed = false) {
    if (!slots.includes(slot)) throw Error('Unknown wallpaper');
    const key = 'wallpaper:' + slot;
    const hash = image?.api ? await fingerprint(image.blob) : null;
    const saved = await transaction(['settings'], 'readwrite', async store => {
        const previous = await result(store.get(key));
        if (expected && previous?.id !== expected) return false;
        const reset = !image?.api || previous?.api !== image.api || previous.autoFocus !== image.autoFocus;
        if (reset) await clearWallpapers(store, slot);
        const queueId = reset ? crypto.randomUUID() : previous.queueId;
        if (image) store.put({ ...image, hash, queueId, id: crypto.randomUUID(), updated: Date.now() }, key);
        else store.delete(key);
        if (dismissed) store.put(true, dismissedKey(slot));
        return true;
    });
    if (!saved) return false;
    await pulse('wallpaperChanged', { slot, token: crypto.randomUUID() });
    return true;
}

export function saveWallpaper(slot, image, expected) {
    return persistWallpaper(slot, image, expected);
}

export function removeWallpaper(slot) {
    return persistWallpaper(slot, null, undefined, true);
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

export async function fetchWallpaper(api, signal) {
    const first = await download(endpoint(api), signal, limit);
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
