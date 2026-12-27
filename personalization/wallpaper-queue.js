import { pulse, result, transaction } from '../shared/database.js';

export const wallpaperLimit = 20;
const queueKey = slot => 'wallpaperQueue:' + slot;
const imageKey = (slot, hash) => ['wallpaper', slot, hash];
const list = async (store, slot) => await result(store.get(queueKey(slot))) ?? [];

export async function clearWallpapers(store, slot) {
    const hashes = await list(store, slot);
    for (const hash of hashes) store.delete(imageKey(slot, hash));
    store.delete(queueKey(slot));
    return hashes.length;
}

export function clearWallpaperQueues(slots) {
    return transaction(['settings'], 'readwrite', async store => {
        let removed = 0;
        for (const slot of slots) removed += await clearWallpapers(store, slot);
        return removed;
    });
}

export function wallpaperCount(slot) {
    return transaction(['settings'], 'readonly', async store => (await list(store, slot)).length);
}

function metadata(image) {
    const { blob, faces, scene, mask, ...fields } = image ?? {};
    return { ...fields, maskBytes: mask?.byteLength ?? 0, sceneBytes: scene?.byteLength ?? 0, bytes: blob?.size, mime: blob?.type, faces: faces?.length ?? 0, candidates: faces };
}

export function wallpaperSnapshot(slot) {
    return transaction(['settings'], 'readonly', async store => {
        const current = await result(store.get('wallpaper:' + slot));
        const hashes = await list(store, slot);
        const entries = await Promise.all(hashes.map(async hash => {
            const image = await result(store.get(imageKey(slot, hash)));
            return { ...metadata(image), hash };
        }));
        return { current: current && metadata(current), entries };
    });
}

export async function wallpaperEntries(slot) {
    return (await wallpaperSnapshot(slot)).entries;
}

export function wallpaperPreview(slot, entry, withMaps = false) {
    return transaction(['settings'], 'readonly', async store => {
        const key = entry.id ? 'wallpaper:' + slot : imageKey(slot, entry.hash);
        const image = await result(store.get(key));
        if (!image || (entry.id ? image.id !== entry.id : image.queuedAt !== entry.queuedAt)) return;
        return withMaps ? { blob: image.blob, mask: image.mask, scene: image.scene } : image.blob;
    });
}

export async function fingerprint(blob) {
    const bytes = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, '0')).join('');
}

export async function enqueueWallpaper(slot, source, fresh) {
    const hash = await fingerprint(fresh.blob);
    const added = await transaction(['settings'], 'readwrite', async store => {
        const current = await result(store.get('wallpaper:' + slot));
        if (!current?.api || current.api !== source.api || current.autoFocus !== source.autoFocus ||
            current.queueId !== source.queueId || current.hash === hash) return false;
        const queue = await list(store, slot);
        if (queue.length >= wallpaperLimit || queue.includes(hash)) return false;
        store.put({ ...fresh, queuedAt: Date.now() }, imageKey(slot, hash));
        store.put([...queue, hash], queueKey(slot));
        return true;
    });
    if (added) await pulse('wallpaperReady', { slot, token: crypto.randomUUID() });
    return added;
}

export async function takeWallpaper(slot, expected, sender, decode) {
    const key = 'wallpaper:' + slot;
    let next;
    for (let i = 0; i <= wallpaperLimit; i++) {
        const candidate = await transaction(['settings'], 'readonly', async store => {
            const [hash] = await list(store, slot);
            if (hash === undefined) return (await result(store.get(key)))?.id === expected ? null : undefined;
            return { hash, item: await result(store.get(imageKey(slot, hash))) };
        });
        if (!candidate) {
            next = candidate;
            break;
        }
        const { hash, item } = candidate;
        const { blob, width, height, faces, scene, lightY, mask, segmentMs, segmentError, analysis } = item ?? {};
        let valid = blob instanceof Blob && blob.size > 0 && Number.isInteger(width) && width > 0 &&
            Number.isInteger(height) && height > 0 && (faces == null || Array.isArray(faces) && faces.every(Boolean));
        if (valid && decode) {
            try { await decode(blob); }
            catch (error) {
                if (error.name !== 'EncodingError') throw error;
                valid = false;
            }
        }
        next = await transaction(['settings'], 'readwrite', async store => {
            const current = await result(store.get(key));
            if (!current?.api || current.id !== expected) return;
            const queue = await list(store, slot);
            if (queue[0] !== hash) return false;
            store.delete(imageKey(slot, hash));
            store.put(queue.slice(1), queueKey(slot));
            if (!valid) return false;
            const image = { ...current, blob, width, height, faces, scene, lightY, mask, segmentMs, segmentError, analysis,
                hash, manualY: false, updated: Date.now(), id: crypto.randomUUID() };
            store.put(image, key);
            return image;
        });
        if (next !== false) break;
        next = null;
    }
    if (next !== undefined) void pulse(next ? 'wallpaperChanged' : 'wallpaperDemand', { slot, sender, take: true, token: crypto.randomUUID() });
    return next;
}
