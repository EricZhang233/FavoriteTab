import { tr, report } from '../shared/actions.js';
import { saveSetting } from '../shared/settings.js';
import { slots, centered, pan, position, focusY, detectHeader, readWallpaper, readWallpaperApiDismissed, dismissWallpaperApi, restoreWallpaperApiDefault, saveWallpaper, removeWallpaper, prepareWallpaper, fetchWallpaper } from './wallpapers.js';

const defaultWallpaperApi = 'https://t.alcy.cc/pc';

function editor(slot) {
    const minimal = slot === 'minimal';
    const header = slot !== 'page';
    const panel = document.getElementById('wallpaper-card').content.firstElementChild.cloneNode(true);
    document.getElementById('page-personalization').append(panel);
    panel.dataset.slot = slot;
    panel.hidden = minimal;
    const get = selector => panel.querySelector(selector);
    const file = get('[type=file]'), address = get('[type=url]'), interval = get('[type=number]');
    const mode = get('.remote select'), preview = get('.picture'), img = get('img');
    preview.classList.toggle('header-preview', slot === 'header');
    const zoom = get('.zoom'), hydrogen = get('.hydrogen');
    const height = document.getElementById('header-height');
    const status = get('[role=status]'), apply = get('.apply');
    let draft, saved, source, drag, busy = false, dirty = false, defaultDismissed = false, prefilled = false, revision = 0;
    if (header) get('.header-options').append(zoom.closest('label'), document.getElementById('header-appearance').content.cloneNode(true));
    else get('.header-options').remove();
    const auto = get('#auto-frame');
    if (minimal) {
        const label = (selector, cn, en) => {
            const node = get(selector);
            node.textContent = cn;
            node.dataset.en = en;
        };
        get('[for="header-dim"]').remove();
        label('label:has(#header-ink) > span', '文字颜色', 'Text color');
        label('label:has(#header-outline) > span', '文字描边', 'Text outline');
        hydrogen.closest('label').remove();
        for (const node of get('.header-options').querySelectorAll('[id], [for]')) {
            for (const attr of ['id', 'for']) {
                if (node.hasAttribute(attr)) node.setAttribute(attr, node.getAttribute(attr).replace(/^header-|^auto-/, 'minimal-'));
            }
        }
    }
    const mark = () => { dirty = true; status.textContent = ''; };
    const online = open => {
        get('.remote').hidden = !open;
        get('.online').setAttribute('aria-expanded', String(open));
    };
    function layout() {
        if (!draft) return;
        const h = slot === 'header' ? Math.max(120, height.valueAsNumber) : innerHeight;
        const ratio = slot === 'header' ? Math.max(1, innerWidth - 40) / h : innerWidth / h;
        preview.style.aspectRatio = String(ratio);
        preview.style.setProperty('--preview-width', Math.min(380, innerHeight * .46) * ratio + 'px');
        zoom.nextElementSibling.textContent = Math.round(draft.zoom * 100) + '%';
        position(img, draft, ratio * h, h);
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
        get('.framing').hidden = get('.wallpaper-tools').hidden = !draft;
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
            const [value, dismissed] = await Promise.all([readWallpaper(slot), readWallpaperApiDismissed(slot)]);
            if (revision !== id || busy || dirty) return;
            saved = value;
            defaultDismissed ||= dismissed;
            show(value);
        } catch { status.textContent = tr('无法读取壁纸。', 'Cannot read wallpaper.'); }
    }
    async function work(task) {
        if (busy) return;
        revision++;
        busy = true;
        panel.setAttribute('aria-busy', 'true');
        panel.querySelectorAll('input, select, button').forEach(el => el.disabled = true);
        try { await task(); }
        finally {
            busy = false;
            panel.removeAttribute('aria-busy');
            panel.querySelectorAll('input, select, button').forEach(el => el.disabled = false);
        }
    }
    function choose(local) {
        work(async () => {
            status.textContent = tr('正在读取图片…', 'Loading image…');
            try {
                const api = local ? '' : address.value.trim();
                const blob = local || await fetchWallpaper(api, AbortSignal.timeout(20000));
                const image = await prepareWallpaper(blob);
                if (header) {
                    image.autoFocus = api && !draft?.api ? true : draft?.autoFocus ?? !!api;
                    if (api && draft) Object.assign(image, { x: draft.x, y: draft.y, zoom: draft.zoom });
                    if (image.autoFocus) Object.assign(image, await detectHeader(image.blob));
                }
                const minutes = api && mode.value === 'interval' ? Number(interval.value) || 60 : 0;
                mark();
                show({ ...image, api, minutes, hydrogen: slot === 'header' && hydrogen.checked });
                status.textContent = tr('预览中，点击「应用」保存。', 'Preview only. Click Apply to save.');
            } catch {
                status.textContent = tr('无法读取图片，请检查格式、大小或接口地址。', 'Check the image format, size or API address.');
            }
        });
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
        const wasDismissed = defaultDismissed;
        address.value = defaultWallpaperApi;
        mode.value = 'open';
        get('.interval').hidden = true;
        prefilled = true;
        defaultDismissed = false;
        mark();
        void restoreWallpaperApiDefault(slot).catch(error => {
            defaultDismissed = wasDismissed;
            report(error);
        });
    };
    get('.fetch').onclick = () => choose();
    address.onkeydown = e => { if (e.key === 'Enter') choose(); };
    address.oninput = () => {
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
    interval.oninput = mark;
    mode.onchange = () => { get('.interval').hidden = mode.value !== 'interval'; mark(); };
    function adjust() {
        mark();
        draft.zoom = zoom.valueAsNumber / 100;
        draft.hydrogen = slot === 'header' && hydrogen.checked;
        layout();
    }
    zoom.oninput = hydrogen.onchange = adjust;
    if (header) auto.onchange = () => work(async () => {
        mark();
        if (!auto.checked) draft.y = focusY(draft, preview.clientWidth, preview.clientHeight);
        draft.autoFocus = auto.checked;
        draft.manualY = false;
        if (auto.checked && !draft.scene) Object.assign(draft, await detectHeader(draft.blob));
        layout();
    });
    if (header) height.addEventListener('input', layout);
    get('.reset-frame').onclick = () => {
        Object.assign(draft, centered);
        draft.manualY = false;
        zoom.value = 100;
        adjust();
    };
    function move(dx, dy) {
        if (!draft || busy) return;
        mark();
        if (header && draft.autoFocus && dy) {
            draft.y = focusY(draft, preview.clientWidth, preview.clientHeight);
            draft.manualY = true;
        }
        Object.assign(draft, pan(draft, preview.clientWidth, preview.clientHeight, dx, dy));
        layout();
    }
    preview.onpointerdown = event => {
        if (event.button || busy) return;
        preview.setPointerCapture(event.pointerId);
        drag = event;
    };
    preview.onpointermove = event => {
        if (drag?.pointerId !== event.pointerId) return;
        move(event.clientX - drag.clientX, event.clientY - drag.clientY);
        drag = event;
    };
    preview.onlostpointercapture = () => { drag = null; };
    preview.onkeydown = event => {
        const delta = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[event.key];
        if (delta) { event.preventDefault(); move(...delta); }
    };
    async function commit(value) {
        await work(async () => {
            try {
                if (value) await saveWallpaper(slot, value);
                else await removeWallpaper(slot);
                saved = value;
                if (!value) defaultDismissed = true;
                dirty = false;
                show(value);
                status.textContent = value ? tr('已应用', 'Applied') : tr('已移除', 'Removed');
            } catch { status.textContent = tr('保存失败，请检查存储空间。', 'Could not save. Check available storage.'); }
        });
    }
    apply.onclick = () => {
        if (address.value.trim() !== source) {
            online(true);
            status.textContent = tr('请先获取新地址的预览。', 'Preview the new address first.');
            return;
        }
        if (source && mode.value === 'interval' && (!interval.value || !interval.checkValidity() || !Number.isSafeInteger(interval.valueAsNumber))) {
            online(true);
            status.textContent = tr('请输入正整数分钟数。', 'Enter a positive whole number of minutes.');
            interval.focus();
            return;
        }
        commit({ ...draft, minutes: source && mode.value === 'interval' ? interval.valueAsNumber : 0 });
    };
    get('.remove').onclick = () => commit(null);
    get('.cancel').onclick = () => { dirty = false; status.textContent = ''; load(); };
    window.addEventListener('resize', layout);
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'session' && changes.wallpaperChanged?.newValue?.slot === slot && panel.offsetWidth) load();
    });
    return settings => {
        panel.hidden = minimal !== settings.minimalMode;
        if (panel.hidden) return;
        get('h2').textContent = minimal ? tr('壁纸', 'Wallpaper') : header ? tr('一言头图', 'Quote header') : tr('首页背景', 'Page background');
        preview.setAttribute('aria-label', get('h2').textContent + ' · ' + get('.hint').textContent);
        layout();
        load();
    };
}

function appearance(prefix) {
    const dim = document.getElementById(prefix + '-dim');
    const ink = document.getElementById(prefix + '-ink');
    const outline = document.getElementById(prefix + '-outline');
    const displayDim = () => {
        if (!dim) return;
        dim.nextElementSibling.textContent = dim.value + '%';
        dim.setAttribute('aria-valuetext', dim.value + '%');
        dim.closest('section').style.setProperty('--header-dim', dim.value + '%');
    };
    if (dim) dim.oninput = displayDim;
    let previous;
    for (const [input, key, field] of [[dim, prefix + 'Dim', 'valueAsNumber'], [ink, prefix + 'Ink', 'value'], [outline, prefix + 'Outline', 'checked']]) {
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
        outline.checked = settings[prefix + 'Outline'];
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
        const label = value() ? value() + ' px' : tr('自动', 'Auto');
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
