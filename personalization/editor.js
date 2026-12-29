import { tr, report } from '../shared/actions.js';
import { appearanceText as strings } from '../shared/messages.js';
import { saveSetting } from '../shared/settings.js';
import { slots, wallpaperApis, readPendingApi, savePendingApi, pan, position, detectHeader, readWallpaper, readWallpaperApiDismissed, dismissWallpaperApi, restoreWallpaperApiDefault, saveWallpaper, removeWallpaper, prepareWallpaper, fetchWallpaper } from './wallpapers.js';

const defaultWallpaperApi = 'https://t.alcy.cc/pc';

function editor(slot) {
    const minimal = slot === 'minimal';
    const header = slot !== 'page';
    const panel = document.getElementById('wallpaper-card').content.firstElementChild.cloneNode(true);
    document.getElementById('page-personalization').append(panel);
    panel.dataset.slot = slot;
    panel.hidden = minimal;
    const get = selector => panel.querySelector(selector);
    const file = get('[type=file]'), address = get('textarea'), interval = get('[type=number]');
    const mode = get('.remote select'), preview = get('.picture'), img = get('img');
    preview.classList.toggle('header-preview', slot === 'header');
    const zoom = get('.zoom'), hydrogen = get('.hydrogen');
    const height = document.getElementById('header-height');
    const status = get('[role=status]');
    let writes = Promise.resolve(), serial = 0, moved = false;
    let draft, saved, source, drag, busy = false, dirty = false, defaultDismissed = false, prefilled = false, revision = 0;
    if (header) get('.header-options').append(zoom.closest('label'), document.getElementById('header-appearance').content.cloneNode(true));
    else get('.header-options').remove();
    const auto = get('#auto-frame');
    if (header) zoom.closest('label').before(auto.closest('label'));
    const locked = () => header && !!draft?.autoFocus;
    let request;
    if (minimal) {
        const label = (selector, cn, en) => {
            const node = get(selector);
            node.textContent = cn;
            node.dataset.en = en;
        };
        get('[for="header-dim"]').remove();
        label('label:has(#header-ink) > span', ...strings.color);
        label('label:has(#header-halo) > span', ...strings.halo);
        hydrogen.closest('label').remove();
        for (const node of get('.header-options').querySelectorAll('[id], [for]')) {
            for (const attr of ['id', 'for']) {
                if (node.hasAttribute(attr)) node.setAttribute(attr, node.getAttribute(attr).replace(/^header-|^auto-/, 'minimal-'));
            }
        }
    }
    const mark = () => { revision++; dirty = true; status.textContent = ''; };
    const online = open => {
        get('.remote').hidden = !open;
        get('.online').setAttribute('aria-expanded', String(open));
    };
    function layout() {
        if (!draft) return;
        const h = slot === 'header' ? Math.max(120, height.valueAsNumber) : innerHeight;
        const full = locked();
        const ratio = full ? draft.width / draft.height : slot === 'header' ? Math.max(1, innerWidth - 40) / h : innerWidth / h;
        preview.classList.toggle('full-image', full);
        preview.tabIndex = full ? -1 : 0;
        preview.setAttribute('aria-label', get('h2').textContent + (full ? '' : ' · ' + get('.hint').textContent));
        zoom.disabled = busy || full;
        preview.style.aspectRatio = String(ratio);
        preview.style.setProperty('--preview-width', Math.min(380, innerHeight * .46) * ratio + 'px');
        zoom.nextElementSibling.textContent = Math.round(draft.zoom * 100) + '%';
        if (full) {
            img.style.transform = 'none';
            img.style.objectPosition = 'center';
        } else position(img, draft, ratio * h, h);
        preview.parentElement.classList.toggle('hydrogen', !minimal && !!draft.hydrogen);
        preview.parentElement.style.setProperty('--original', draft.hydrogen ? 'url("' + img.src + '")' : 'none');
    }
    function show(image) {
        draft = image && { ...image };
        source = draft?.api || '';
        prefilled = !draft && !defaultDismissed;
        address.value = source || (prefilled ? defaultWallpaperApi : '');
        interval.value = draft?.minutes || 60;
        mode.value = draft?.minutes ? 'interval' : 'open';
        get('.interval').hidden = !draft?.minutes;
        online(!!source);
        get('.framing').hidden = !draft;
        get('.remove').hidden = !saved;
        if (img.src) URL.revokeObjectURL(img.src);
        img.removeAttribute('src');
        if (!draft) return;
        img.onload = layout;
        img.src = URL.createObjectURL(draft.blob);
        zoom.value = Math.round(draft.zoom * 100);
        hydrogen.checked = slot === 'header' && !!draft.hydrogen;
        if (header) auto.checked = draft.autoFocus ?? !!source;
        layout();
    }
    async function load() {
        if (busy || dirty) return;
        const id = ++revision;
        try {
            const [value, dismissed, pending] = await Promise.all([readWallpaper(slot), readWallpaperApiDismissed(slot), readPendingApi(slot)]);
            if (revision !== id || busy || dirty) return;
            saved = value;
            defaultDismissed = dismissed;
            show(value);
            if (pending) {
                prefilled = false;
                address.value = pending.api;
                interval.value = pending.minutes || 60;
                mode.value = pending.minutes ? 'interval' : 'open';
                get('.interval').hidden = !pending.minutes;
                online(true);
                status.textContent = tr(...strings.retry);
            }
        } catch { status.textContent = tr(...strings.read); }
    }
    async function work(task) {
        if (busy) return;
        revision++;
        busy = true;
        panel.setAttribute('aria-busy', 'true');
        panel.querySelectorAll('input, textarea, select, button').forEach(el => el.disabled = true);
        try { await task(); }
        finally {
            busy = false;
            panel.removeAttribute('aria-busy');
            panel.querySelectorAll('input, textarea, select, button').forEach(el => el.disabled = false);
            zoom.disabled = locked();
        }
    }
    function choose(local) {
        if (!local && !validInterval()) return;
        request?.abort();
        const controller = request = new AbortController();
        const run = async () => {
            status.textContent = tr(...strings.loading);
            try {
                const api = local ? '' : wallpaperApis(address.value).join('\n');
                if (api) await savePendingApi(slot, api, mode.value === 'interval' ? interval.valueAsNumber : 0);
                const blob = local || await fetchWallpaper(api, AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]));
                const image = await prepareWallpaper(blob);
                if (header) {
                    image.autoFocus = api && !draft?.api ? true : draft?.autoFocus ?? !!api;
                    if (api && draft) Object.assign(image, { x: draft.x, y: draft.y, zoom: draft.zoom });
                    if (image.autoFocus) Object.assign(image, await detectHeader(image.blob));
                }
                if (controller.signal.aborted) return;
                const minutes = api && mode.value === 'interval' ? Number(interval.value) || 60 : 0;
                await commit({ ...image, api, minutes, hydrogen: slot === 'header' && hydrogen.checked }, true);
            } catch (error) {
                if (error.line && !controller.signal.aborted) {
                    status.textContent = tr(...strings.invalid(error.line));
                    return;
                }
                if (!controller.signal.aborted) status.textContent = tr(...strings.image);
            }
        };
        if (local) work(run);
        else { mark(); void run(); }
    }
    get('.pick').onclick = () => file.click();
    file.onchange = () => {
        if (file.files[0]) choose(file.files[0]);
        file.value = '';
    };
    get('.online').onclick = () => {
        online(get('.remote').hidden);
        if (!get('.remote').hidden) address.focus();
    };
    get('.restore-api').onclick = () => {
        request?.abort();
        const wasDismissed = defaultDismissed;
        address.value = defaultWallpaperApi;
        mode.value = 'open';
        get('.interval').hidden = true;
        prefilled = true;
        defaultDismissed = false;
        mark();
        address.focus();
        void restoreWallpaperApiDefault(slot).catch(error => {
            defaultDismissed = wasDismissed;
            report(error);
        });
    };
    address.onblur = event => {
        if (busy || event.relatedTarget?.closest('.restore-api, .pick, .remove')) return;
        const api = address.value.trim();
        if (!api || (api === source && !prefilled)) {
            void savePendingApi(slot, '').catch(report);
            if (source) address.value = source;
            dirty = false;
            return;
        }
        choose();
    };
    address.onkeydown = e => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) {
            e.preventDefault();
            address.blur();
        }
    };
    address.oninput = () => {
        request?.abort();
        mark();
        if (prefilled && !address.value.trim()) {
            prefilled = false;
            defaultDismissed = true;
            void dismissWallpaperApi(slot).catch(error => {
                defaultDismissed = false;
                report(error);
            });
        }
    };
    function validInterval() {
        if (mode.value !== 'interval' || (interval.checkValidity() && Number.isSafeInteger(interval.valueAsNumber))) return true;
        status.textContent = tr(...strings.interval);
        return false;
    }
    function saveInterval() {
        mark();
        if (!validInterval()) return;
        if (address.value.trim() && address.value.trim() !== source) {
            choose();
            return;
        }
        if (!source) return;
        draft.minutes = mode.value === 'interval' ? interval.valueAsNumber : 0;
        commit(draft);
    }
    interval.oninput = mark;
    interval.onchange = saveInterval;
    mode.onchange = () => { get('.interval').hidden = mode.value !== 'interval'; saveInterval(); };
    function adjust() {
        mark();
        if (!locked()) draft.zoom = zoom.valueAsNumber / 100;
        draft.hydrogen = slot === 'header' && hydrogen.checked;
        layout();
    }
    zoom.oninput = adjust;
    zoom.onchange = hydrogen.onchange = () => { adjust(); commit(draft); };
    if (header) auto.onchange = () => work(async () => {
        mark();
        draft.autoFocus = auto.checked;
        draft.manualY = false;
        if (auto.checked && (!draft.scene || !draft.mask)) Object.assign(draft, await detectHeader(draft.blob));
        layout();
        await commit(draft);
    });
    if (header) height.addEventListener('input', layout);
    function move(dx, dy) {
        if (!draft || busy || locked()) return;
        mark();
        Object.assign(draft, pan(draft, preview.clientWidth, preview.clientHeight, dx, dy));
        layout();
    }
    preview.onpointerdown = event => {
        if (event.button || busy || locked()) return;
        preview.setPointerCapture(event.pointerId);
        drag = event;
    };
    preview.onpointermove = event => {
        if (drag?.pointerId !== event.pointerId) return;
        move(event.clientX - drag.clientX, event.clientY - drag.clientY);
        moved = true;
        drag = event;
    };
    preview.onlostpointercapture = () => {
        drag = null;
        if (moved) commit(draft);
        moved = false;
    };
    preview.onkeydown = event => {
        const delta = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[event.key];
        if (delta && !busy && draft && !locked()) { event.preventDefault(); move(...delta); commit(draft); }
    };
    function commit(image, replace = false) {
        const value = image && { ...image };
        const id = ++serial;
        const change = ++revision;
        dirty = true;
        status.textContent = '';
        writes = writes.then(async () => {
            if (id !== serial) return;
            try {
                const expected = saved?.id ?? null;
                if (value) value.id = crypto.randomUUID();
                const ok = value ? await saveWallpaper(slot, value, expected, replace, value.id)
                    : await removeWallpaper(slot, expected);
                if (!ok) {
                    dirty = false;
                    saved = await readWallpaper(slot);
                    show(saved);
                    status.textContent = tr(...strings.conflict);
                    return;
                }
                saved = value;
                if (id !== serial || change !== revision) return;
                if (!value) defaultDismissed = true;
                if (replace) show(value);
                dirty = !replace && (drag != null || address.value.trim() !== source);
                status.textContent = value ? '' : tr(...strings.removed);
            } catch {
                if (id !== serial || change !== revision) return;
                dirty = false;
                show(saved);
                status.textContent = tr(...strings.save);
            }
        });
        return writes;
    }
    get('.remove').onclick = () => {
        request?.abort();
        work(() => commit(null, true));
    };
    window.addEventListener('resize', layout);
    chrome.storage.onChanged.addListener((changes, area) => {
        const change = changes.wallpaperDefaultChanged?.newValue;
        if (area === 'session' && change?.slot === slot && !dirty && !busy && !draft) {
            defaultDismissed = change.dismissed;
            prefilled = !defaultDismissed;
            address.value = prefilled ? defaultWallpaperApi : '';
            mode.value = 'open';
            get('.interval').hidden = true;
        }
        if (area === 'session' && changes.wallpaperChanged?.newValue?.slot === slot && panel.offsetWidth) load();
    });
    return settings => {
        panel.hidden = minimal !== settings.minimalMode;
        if (panel.hidden) return;
        get('h2').textContent = tr(...strings[slot]);
        layout();
        load();
    };
}

function appearance(prefix) {
    const dim = document.getElementById(prefix + '-dim');
    const ink = document.getElementById(prefix + '-ink');
    const halo = document.getElementById(prefix + '-halo');
    const displayDim = () => {
        if (!dim) return;
        dim.nextElementSibling.textContent = dim.value + '%';
        dim.setAttribute('aria-valuetext', dim.value + '%');
        dim.closest('section').style.setProperty('--header-dim', dim.value + '%');
    };
    if (dim) dim.oninput = displayDim;
    let previous;
    for (const [input, key, field] of [[dim, prefix + 'Dim', 'valueAsNumber'], [ink, prefix + 'Ink', 'value'], [halo, prefix + 'Outline', 'checked']]) {
        if (!input) continue;
        input.onchange = async () => {
            input.disabled = true;
            try { await saveSetting(key, input[field]); }
            catch (error) {
                input[field] = previous[key];
                displayDim();
                report(error);
            } finally { input.disabled = false; }
        };
    }
    return settings => {
        previous = settings;
        if (dim) dim.value = settings[prefix + 'Dim'];
        ink.value = settings[prefix + 'Ink'];
        halo.checked = settings[prefix + 'Outline'];
        displayDim();
    };
}

export function setupPersonalization() {
    const colorMode = document.getElementById('color-mode');
    let savedMode;
    colorMode.onchange = async () => {
        colorMode.disabled = true;
        try {
            await saveSetting('colorMode', colorMode.value);
        } catch (error) {
            colorMode.value = savedMode;
            report(error);
        } finally { colorMode.disabled = false; }
    };
    const editors = slots.map(editor);
    const displays = ['header', 'minimal'].map(appearance);
    const height = document.getElementById('header-height');
    const value = () => height.value === height.min ? 0 : height.valueAsNumber;
    const displayHeight = () => {
        const label = value() ? value() + ' px' : tr(...strings.auto);
        height.nextElementSibling.textContent = label;
        height.setAttribute('aria-valuetext', label);
    };
    let savedHeight = 0;
    height.oninput = displayHeight;
    height.onchange = async () => {
        height.disabled = true;
        try {
            await saveSetting('headerHeight', value());
            savedHeight = value();
        } catch (error) {
            height.value = savedHeight || height.min;
            height.dispatchEvent(new Event('input'));
            report(error);
        } finally { height.disabled = false; }
    };
    const note = document.querySelector('[data-slot="page"] .paused');
    async function updateNote() {
        const header = await readWallpaper('header');
        note.hidden = !header?.hydrogen;
    }
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'session' && changes.wallpaperChanged?.newValue?.slot === 'header') updateNote().catch(console.warn);
    });
    return settings => {
        colorMode.value = savedMode = settings.colorMode;
        displays.forEach(show => show(settings));
        savedHeight = settings.headerHeight;
        height.value = savedHeight || height.min;
        displayHeight();
        editors.forEach(show => show(settings));
        if (!settings.minimalMode) updateNote().catch(console.warn);
    };
}
