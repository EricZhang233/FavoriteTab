import { cachedIcon } from './icon-cache.js';

export function iconSize(cssPixels, ratio) {
    const required = Math.ceil(cssPixels * ratio);
    return [32, 64, 128, 256].find(size => size >= required) ?? 256;
}

export function iconSources(url, size = iconSize(30, globalThis.devicePixelRatio ?? 1)) {
    const icon = new URL(chrome.runtime.getURL('/_favicon/'));
    icon.searchParams.set('pageUrl', url.href);
    icon.searchParams.set('size', String(size));
    const sources = [];
    if (['http:', 'https:'].includes(url.protocol)) {
        sources.push('https://www.google.com/s2/favicons?sz=' + size + '&domain=' + url.hostname);
        sources.push('https://favicone.com/' + url.hostname + '?s=' + size);
    }
    return [...sources, icon.href];
}

function pixels(image, size = 64) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0, size, size);
    return context.getImageData(0, 0, size, size).data;
}

export function isPlaceholder(data, sample) {
    if (data.every((value, index) => index % 4 !== 3 || value === 0)) return true;
    return !!sample && data.length === sample.length && data.every((value, i) => value === sample[i]);
}


// Favicone sometimes returns a resized monochrome folded sheet on a white tile.
export function isBlankSheet(data) {
    const size = Math.sqrt(data.length / 4);
    if (!Number.isInteger(size) || size < 16) return false;
    const ink = new Set();
    for (let p = 0; p < size * size; p++) {
        const offset = 4 * p;
        const r = data[offset], g = data[offset + 1], b = data[offset + 2];
        if (data[offset + 3] < 240 || Math.max(r, g, b) - Math.min(r, g, b) > 15) return false;
        if (r < 205) ink.add(p);
    }
    const at = (x, y) => ink.has(Math.floor(y * size) * size + Math.floor(x * size));
    function line(x, y, dx, dy, length) {
        for (let n = 0; n < length; n++) {
            if (!at((x + n * dx + 0.5) / 30, (y + n * dy + 0.5) / 30)) return false;
        }
        return true;
    }
    // Allow one pixel of resampling around each edge in the 30px tile.
    const near = check => [-1, 0, 1].some(check);
    for (const p of ink) {
        const x = (p % size + 0.5) * 30 / size;
        const y = (Math.floor(p / size) + 0.5) * 30 / size;
        if (x < 5 || x > 25 || y < 3 || y > 27) return false;
        if (x > 9 && x < 21 && y > 12 && y < 22) return false;
    }
    return near(d => line(7 + d, 8, 0, 1, 14)) &&
        near(d => line(23 + d, 12, 0, 1, 10)) &&
        near(d => line(9, 5 + d, 1, 0, 8)) &&
        near(d => line(9, 24 + d, 1, 0, 12)) &&
        near(d => line(18 + d, 7, 0, 1, 3)) &&
        near(d => line(19, 9 + d, 1, 0, 3)) && !at(22.5 / 30, 5.5 / 30);
}

const samples = new Map();
const loaders = new WeakMap();
if (globalThis.document) globalThis.chrome?.storage?.onChanged?.addListener((changes, area) => {
    if (area !== 'session' || !changes.iconCacheResume) return;
    samples.clear();
    const jobs = new Map();
    for (const image of document.images) {
        const loader = loaders.get(image);
        if (loader) jobs.set(loader.key, loader);
    }
    const pending = jobs.values();
    async function consume() {
        for (const { key, fetchIcon } of pending) {
            await cachedIcon(key, fetchIcon).catch(error => console.warn('iconCacheResume', error));
        }
    }
    for (let i = 0; i < Math.min(4, jobs.size); i++) void consume();
});

async function remoteImage(src, reference = false) {
    const response = await fetch(src, {
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(4000),
    });
    // Google can deliver a valid globe image with HTTP 404.
    if (!response.ok && !reference) throw new Error('Missing favicon');
    const bitmap = await createImageBitmap(await response.blob());
    try {
        // Only normalize the comparison image. Keep the display bitmap at native resolution.
        const data = pixels(bitmap);
        if (reference) return { data };
        const canvas = document.createElement('canvas');
        const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        return { data, src: canvas.toDataURL() };
    } finally {
        bitmap.close();
    }
}

export async function resolveRemote(src, sampleUrl, load = remoteImage) {
    try {
        const icon = await load(src);
        if (src.startsWith('https://favicone.com/') && isBlankSheet(icon.data)) return null;
        if (!samples.has(sampleUrl)) {
            samples.set(sampleUrl, load(sampleUrl, true).then(image => image.data).catch(() => null));
        }
        return isPlaceholder(icon.data, await samples.get(sampleUrl)) ? null : icon.src;
    } catch {
        return null;
    }
}

export async function loadIcon(image, url, {
    resolve = resolveRemote, required = 30 * (globalThis.devicePixelRatio ?? 1),
} = {}) {
    const size = iconSize(required, 1);
    const sources = iconSources(url, size);
    const local = sources.pop();

    function showLocal() {
        image.onerror = () => {
            image.onerror = null;
            image.src = 'assets/icon.png';
        };
        image.src = local;
    }

    await Promise.resolve();
    if (!image.isConnected) return;
    if (!sources.length) return showLocal();
    const key = size + ':' + url.hostname;
    const fetchIcon = async () => {
        const references = iconSources(new URL('https://favoritetab.invalid/'), size);
        for (const [index, source] of sources.entries()) {
            const icon = await resolve(source, references[index]);
            if (icon) return { src: icon, provider: new URL(source).hostname };
        }
        return null;
    };
    loaders.set(image, { key, fetchIcon });
    const result = await cachedIcon(key, fetchIcon);
    if (!image.isConnected) return;
    if (!result) return showLocal();
    image.onerror = showLocal;
    image.src = result;
}
