import { zipFiles, unzipFiles } from '../shared/zip.js';
import { backupSettings, readBackup, restoreSettings } from './settings-backup.js';
import { readSettings } from '../shared/database.js';
import { syncKey } from '../shared/settings.js';
import { exportQuotes, prepareImport } from '../quotes/quote-yaml.js';
import { bookmarkHtml } from '../bookmarks/transfer.js';
import { historyArchive } from '../history/transfer.js';
import { slots, readWallpaper, readPendingApi, readWallpaperApiDismissed, wallpaperApis, detectHeader,
    saveWallpaper, savePendingApi, dismissWallpaperApi, restoreWallpaperApiDefault } from '../personalization/wallpapers.js';

const identifier = 'FavoriteTab.config.json';
const format = 'FavoriteTab.Configuration';
const mb = 1024 * 1024;
const allowed = new Map([[identifier, mb], ['settings.yaml', 16 * mb], ['bookmarks.html', 64 * mb],
    ['history.json', 192 * mb], ['wallpapers.json', mb], ...slots.map(slot => [slot + '.webp', 20 * mb])]);

export async function packConfiguration(files, appVersion) {
    const manifest = { format, version: 1, configVersion: 1, appVersion, exportedAt: new Date().toISOString(),
        files: [...files.keys()] };
    const entries = new Map(files);
    entries.set(identifier, JSON.stringify(manifest, null, 2));
    for (const [name, content] of entries) {
        if (!allowed.has(name) || new Blob([content]).size > allowed.get(name)) throw Error('size');
    }
    return zipFiles(entries);
}

export async function exportConfiguration(settings, progress) {
    const files = new Map([['settings.yaml', backupSettings(settings)],
        ['bookmarks.html', bookmarkHtml(await chrome.bookmarks.getTree())]]);
    const wallpapers = {};
    for (const slot of slots) {
        const image = await readWallpaper(slot);
        const data = wallpapers[slot] = { dismissed: await readWallpaperApiDismissed(slot), pending: await readPendingApi(slot) };
        if (!image) continue;
        const { blob, x, y, zoom, api, minutes, hydrogen, autoFocus } = image;
        data.image = { x, y, zoom, api, minutes, hydrogen, autoFocus };
        files.set(slot + '.webp', blob);
    }
    files.set('wallpapers.json', JSON.stringify(wallpapers));
    files.set('history.json', await historyArchive(chrome.history, progress));
    return packConfiguration(files, chrome.runtime.getManifest().version);
}

function source(data) {
    const minutes = data.minutes ?? 0;
    if (!Number.isSafeInteger(minutes) || minutes < 0) throw Error('interval');
    return { api: data.api ? wallpaperApis(data.api).join('\n') : '', minutes };
}

export async function readConfiguration(file) {
    const files = await unzipFiles(file, allowed);
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const text = name => decoder.decode(files.get(name));
    const meta = JSON.parse(text(identifier));
    if (meta.format !== format || meta.version !== 1 || meta.configVersion !== 1 ||
        !Array.isArray(meta.files) || meta.files.length !== files.size - 1 || new Set(meta.files).size !== meta.files.length ||
        !['settings.yaml', 'bookmarks.html', 'history.json', 'wallpapers.json'].every(name => files.has(name)) ||
        meta.files.some(name => name === identifier || !files.has(name)) ||
        typeof meta.appVersion !== 'string' || !Number.isFinite(Date.parse(meta.exportedAt))) throw Error('format');
    const settings = readBackup(text('settings.yaml'));
    const wallpapers = JSON.parse(text('wallpapers.json'));
    const images = {};
    for (const slot of slots) {
        const { image, dismissed, pending } = wallpapers[slot];
        const bytes = files.get(slot + '.webp');
        if (!!image !== !!bytes || typeof dismissed !== 'boolean') throw Error('image');
        const data = images[slot] = { dismissed, pending: pending && source(pending) };
        if (!image) continue;
        const { x, y, zoom, autoFocus, hydrogen } = image;
        if (![x, y, zoom].every(Number.isFinite) || x < 0 || x > 1 || y < 0 || y > 1 || zoom < 1 || zoom > 4 ||
            decoder.decode(bytes.subarray(0, 4)) !== 'RIFF' || decoder.decode(bytes.subarray(8, 12)) !== 'WEBP') throw Error('image');
        const blob = new Blob([bytes], { type: 'image/webp' });
        const bitmap = await createImageBitmap(blob);
        const { width, height } = bitmap;
        bitmap.close();
        if (Math.max(width, height) > 4096) throw Error('image');
        data.image = { blob, width, height, x, y, zoom, ...source(image),
            autoFocus: slot !== 'page' && autoFocus === true, hydrogen: slot === 'header' && hydrogen === true };
    }
    return { meta, settings, images, bookmarks: text('bookmarks.html'), history: text('history.json') };
}

export async function restorePreferences(settings, selected, merge, current) {
    const local = { ...settings.local };
    const sync = { ...settings.sync };
    const previous = await readSettings();
    if (!selected.has('settings') || merge) {
        for (const key of Object.keys(local)) {
            if (key !== 'quoteItems' && (!selected.has('settings') || Object.hasOwn(previous, key))) delete local[key];
        }
        if (!selected.has('settings') || Object.hasOwn(await chrome.storage.sync.get(syncKey), syncKey)) delete sync[syncKey];
    }
    if (!selected.has('quotes')) delete local.quoteItems;
    else if (merge) {
        const plan = prepareImport(exportQuotes(local.quoteItems), current.quoteItems);
        local.quoteItems = plan.preview(Object.keys(plan.counts), 'merge').next;
        if (JSON.stringify(local.quoteItems) === JSON.stringify(current.quoteItems)) delete local.quoteItems;
    }
    if (Object.keys(local).length || Object.keys(sync).length) await restoreSettings({ local, sync }, current.quoteRevision);
}

export async function restoreImages(images, merge) {
    for (const slot of slots) {
        const { image, pending, dismissed } = images[slot];
        const current = await readWallpaper(slot);
        if (merge && (current || await readPendingApi(slot) || await readWallpaperApiDismissed(slot))) continue;
        if (image?.autoFocus) Object.assign(image, await detectHeader(image.blob));
        if (!await saveWallpaper(slot, image, current?.id ?? null, true)) throw Error('changed');
        if (pending) await savePendingApi(slot, pending.api, pending.minutes);
        if (dismissed) await dismissWallpaperApi(slot);
        else await restoreWallpaperApiDefault(slot);
    }
}
