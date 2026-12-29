import { cachedIcon, readIcon } from './icon-cache.js';

export function iconSize(cssPixels, ratio) {
    const required = Math.ceil(cssPixels * ratio);
    return [32, 64, 128, 256].find(size => size >= required) ?? 256;
}

export function iconSources(url, size = iconSize(30, globalThis.devicePixelRatio ?? 1)) {
    const icon = new URL(chrome.runtime.getURL('/_favicon/'));
    icon.searchParams.set('pageUrl', url.href);
    icon.searchParams.set('size', String(size));
    const sources = ['http:', 'https:'].includes(url.protocol) ? remoteSources(url.hostname, size) : [];
    return [...sources, icon.href];
}

function remoteSources(host, size) {
    return ['https://www.google.com/s2/favicons?sz=' + size + '&domain=' + host,
        'https://favicone.com/' + host + '?s=' + size];
}

export async function fetchSiteIcon(key, resolve = resolveRemote) {
    const split = key.indexOf(':');
    const size = key.slice(0, split);
    const sources = remoteSources(key.slice(split + 1), size);
    const references = remoteSources('favoritetab.invalid', size);
    for (const [index, source] of sources.entries()) {
        const icon = await resolve(source, references[index]);
        if (icon) return { src: icon, provider: new URL(source).hostname };
    }
    return null;
}

function pixels(image, size = 64) {
    const canvas = new OffscreenCanvas(size, size);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0, size, size);
    return context.getImageData(0, 0, size, size).data;
}

export function isPlaceholder(data, sample) {
    if (data.every((value, index) => index % 4 !== 3 || value === 0)) return true;
    if (data.length >= 16 && data.every(value => value >= 250)) return true;
    return !!sample && data.length === sample.length && data.every((value, i) => value === sample[i]);
}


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
    for (const { key, fetchIcon } of jobs.values()) {
        getIcon(key, fetchIcon).catch(error => console.warn('iconCacheResume', error.name));
    }
});

async function remoteImage(src, reference = false) {
    const response = await fetch(src, {
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(4000),
    });
    if (!response.ok && !reference) throw new Error('Missing favicon');
    const bitmap = await createImageBitmap(await response.blob());
    try {
        const data = pixels(bitmap);
        if (reference) return { data };
        const scale = Math.min(1, 256 / Math.max(bitmap.width, bitmap.height));
        const canvas = new OffscreenCanvas(Math.max(1, Math.round(bitmap.width * scale)), Math.max(1, Math.round(bitmap.height * scale)));
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        const blob = await canvas.convertToBlob();
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = '';
        for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
        return { data, src: 'data:image/png;base64,' + btoa(binary) };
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

async function getIcon(key, fetchIcon) {
    if (fetchIcon) return cachedIcon(key, fetchIcon);
    const hit = await readIcon(key);
    if (hit?.expires > Date.now()) return hit.src;
    const job = chrome.runtime.sendMessage({ type: 'siteIcon', key, refresh: !!hit?.src }).catch(() => null);
    if (hit?.src) return hit.src;
    const src = await job;
    return typeof src === 'string' ? src : null;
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
    const fetchIcon = resolve === resolveRemote ? null : () => fetchSiteIcon(key, resolve);
    loaders.set(image, { key, fetchIcon });
    const result = await getIcon(key, fetchIcon);
    if (!image.isConnected) return;
    if (!result) return showLocal();
    image.onerror = showLocal;
    image.src = result;
}
