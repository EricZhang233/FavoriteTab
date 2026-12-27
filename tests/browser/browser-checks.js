const frame = document.querySelector('iframe');
const output = document.querySelector('pre');
const checks = [], errors = [];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const el = selector => frame.contentDocument.querySelector(selector);
window.addEventListener('message', event => {
    if (event.origin === location.origin && event.data) errors.push(String(event.data));
});
async function verify(label, condition, attempts = 80) {
    for (let i = 0; i < attempts; i++) {
        if (errors.length) throw Error(errors.join(' '));
        if (await condition()) { checks.push(label); return; }
        await wait(50);
    }
    throw Error(label);
}
try {
    frame.src = '/settings.html';
    await verify('General settings', () => el('#labelLang')?.textContent);
    const ui = frame.contentWindow;
    const probe = frame.contentDocument.createElement('span');
    probe.style.background = 'Canvas';
    el('body').append(probe);
    await verify('Browser background', () => ui.getComputedStyle(el('html')).backgroundColor === ui.getComputedStyle(probe).backgroundColor);
    if (!ui.matchMedia('(forced-colors: active)').matches) {
        const root = el('html');
        const buttons = [...frame.contentDocument.querySelectorAll('button.primary, #applyQuote, #check-update')];
        for (const scheme of ['light', 'dark']) {
            root.style.colorScheme = scheme;
            const black = 'rgb(0, 0, 0)', white = 'rgb(255, 255, 255)';
            await verify('Monochrome buttons ' + scheme, () => buttons.length >= 5 && buttons.every(button => {
                const style = ui.getComputedStyle(button);
                return style.backgroundColor === (scheme === 'light' ? black : white) &&
                    style.color === (scheme === 'light' ? white : black);
            }));
            await verify('Monochrome switch ' + scheme, () =>
                ui.getComputedStyle(el('#historyEnabled')).backgroundColor === (scheme === 'light' ? black : white) &&
                ui.getComputedStyle(el('#historyEnabled'), '::before').backgroundColor === (scheme === 'light' ? white : black));
            const icons = [...frame.contentDocument.querySelectorAll('nav svg')];
            await verify('Navigation colors ' + scheme, () =>
                new Set(icons.map(icon => ui.getComputedStyle(icon).color)).size === icons.length &&
                ui.getComputedStyle(el('nav a[aria-current]'), '::before').backgroundColor === ui.getComputedStyle(el('nav a[aria-current] svg')).color);
        }
        root.style.removeProperty('color-scheme');
    }
    probe.remove();
    const { readSettings } = await import('/shared/database.js');
    const { snapshot } = await import('/shared/database.js');
    const language = el('#userLang');
    await verify('Default browser language', () => language.value === 'auto');
    for (const mode of ['zh', 'en', 'auto']) {
        language.value = mode;
        language.dispatchEvent(new Event('change'));
        await verify('Language ' + mode, () => !language.disabled && language.value === mode &&
            frame.contentDocument.documentElement.lang === (mode === 'auto' ? 'zh' : mode));
        if ((await readSettings()).userLang !== mode) throw Error('Language persistence');
    }
    el('#historyEnabled').click();
    await wait(160);
    if ((await readSettings()).historyEnabled !== false) throw Error('Settings were not persisted');
    el('#historyEnabled').click();
    await wait(160);
    if (!(await readSettings()).historyEnabled) throw Error('History switch failed');
    checks.push('IndexedDB preferences');
    const { restoreWallpaperApiDefault } = await import('/personalization/wallpapers.js');
    await restoreWallpaperApiDefault('header');
    for (const page of ['personalization', 'bookmarks', 'sources', 'transfer', 'developer', 'about', 'general']) {
        el('nav a[href="#' + page + '"]').click();
        await verify(page, () => !el('#page-' + page).hidden && el('nav a[aria-current]').hash === '#' + page);
        const aligned = () => {
            const heading = el('h1');
            const left = heading.getBoundingClientRect().left + parseFloat(ui.getComputedStyle(heading).paddingLeft);
            const cards = [...el('#page-' + page).querySelectorAll('section')]
                .filter(card => card.getClientRects().length);
            return cards.length && cards.every(card => Math.abs(card.getBoundingClientRect().left - left) < 1);
        };
        await verify('Aligned desktop cards ' + page, aligned);
        if (page === 'personalization') {
            const pickerMode = el('#color-mode');
            for (const mode of ['light', 'dark', 'system']) {
                pickerMode.value = mode;
                pickerMode.dispatchEvent(new Event('change'));
                await verify('Color mode ' + mode, () => !pickerMode.disabled &&
                    el('html').style.colorScheme === (mode === 'system' ? 'light dark' : mode));
            }
            const { readWallpaper, saveWallpaper, readWallpaperApiDismissed } = await import('/personalization/wallpapers.js');
            const header = el('#page-personalization .pick').closest('section');
            await saveWallpaper('header', null);
            await verify('Header appearance grouped with wallpaper', () =>
                !header.contains(el('#header-height')) && ['#header-dim', '#header-ink', '#header-halo'].every(id =>
                    header.querySelector('.header-options').contains(el(id))));
            header.querySelector('.online').click();
            await verify('Default wallpaper API and refresh settings', () =>
                header.querySelector('.remote textarea').value === 'https://t.alcy.cc/pc' &&
                header.querySelector('.remote select').value === 'open');
            const address = header.querySelector('.remote textarea');
            address.value = '';
            address.dispatchEvent(new Event('input'));
            if (!(await readWallpaperApiDismissed('header'))) throw Error('Clearing the default API was not remembered');
            header.querySelector('.remote select').value = 'interval';
            header.querySelector('.remote select').dispatchEvent(new Event('change'));
            header.querySelector('.restore-api').click();
            await verify('Restore default wallpaper API', () => address.value === 'https://t.alcy.cc/pc' &&
                header.querySelector('.remote select').value === 'open' && header.querySelector('.interval').hidden);
            const savedAddress = address.value;
            address.value += 'x'.repeat(500);
            address.scrollIntoView({ block: 'center' });
            await wait(60);
            address.scrollLeft = 80;
            await verify('Horizontal API scrollbar overlays the input', () => {
                const thumb = el('.scroll-thumb.visible');
                return address.scrollLeft > 0 && thumb?.offsetHeight === 10 &&
                    Math.abs(thumb.getBoundingClientRect().bottom - address.getBoundingClientRect().bottom) < 3;
            });
            address.value = savedAddress;
            el('main').scrollTop = 0;
            if (await readWallpaperApiDismissed('header')) throw Error('Default API dismissal was not reset');
            const picker = header.querySelector('input[type=file]');
            const dt = new DataTransfer();
            dt.items.add(new File([await (await fetch('/assets/icon.png')).blob()], 'test.png', { type: 'image/png' }));
            picker.files = dt.files;
            picker.dispatchEvent(new Event('change'));
            await verify('Wallpaper preview', () => header.querySelector('img').naturalWidth > 0);
            await verify('Header controls in two columns', () => {
                const box = selector => header.querySelector(selector).closest('label').getBoundingClientRect();
                return box('.hydrogen').bottom <= box('#auto-frame').top &&
                    box('#auto-frame').bottom <= box('.zoom').top &&
                    box('.zoom').right < box('#header-ink').left &&
                    box('.zoom').top === box('#header-ink').top &&
                    box('#header-dim').top === box('#header-halo').top &&
                    box('.hydrogen').width > box('.zoom').width * 2;
            });
            header.querySelector('.hydrogen').click();
            const zoom = header.querySelector('.zoom');
            zoom.value = '150';
            zoom.dispatchEvent(new Event('input'));
            zoom.dispatchEvent(new Event('change'));
            await verify('Wallpaper adjustments saved silently', async () => !header.querySelector('.remove').hidden &&
                !header.querySelector('.apply, .cancel') && (await readWallpaper('header'))?.zoom === 1.5 &&
                header.querySelector('[role=status]').textContent === '');
            if ((await readWallpaper('header'))?.zoom !== 1.5) throw Error('Zoom not saved');
            if (header.querySelector('.reset-frame, .fetch') || !header.querySelector('h2 + .actions .remove')) throw Error('Wallpaper toolbar');
            const automatic = header.querySelector('#auto-frame');
            automatic.click();
            await verify('Automatic framing locks full image preview', () => !automatic.disabled && zoom.disabled &&
                header.querySelector('.picture').tabIndex === -1 && header.querySelector('.hint').offsetHeight > 0 &&
                frame.contentWindow.getComputedStyle(header.querySelector('.hint')).visibility === 'hidden' &&
                frame.contentWindow.getComputedStyle(header.querySelector('.picture img')).objectFit === 'contain' &&
                header.querySelector('.picture img').style.transform === 'none', 400);
            await verify('U2-NetP worker persists a 64x64 foreground mask', async () =>
                (await readWallpaper('header'))?.mask?.byteLength === 4096, 400);
            automatic.click();
            await verify('Manual framing restores saved zoom', () => !automatic.disabled && !zoom.disabled &&
                zoom.value === '150' && header.querySelector('.picture').tabIndex === 0 &&
                frame.contentWindow.getComputedStyle(header.querySelector('.hint')).visibility === 'visible');
            await verify('Local wallpapers do not show the default API', () => address.value === '');
            if (!(await readWallpaper('header'))?.hydrogen || await readWallpaper('page')) throw Error('Independent wallpapers');
            el('label[for="minimalMode"]').click();
            const minimal = el('[data-slot="minimal"]');
            await verify('Minimal mode has one independent wallpaper', () =>
                !el('#minimalMode').disabled && !minimal.hidden && header.hidden && el('[data-slot="page"]').hidden &&
                el('#header-height').offsetWidth && minimal.querySelector('.framing').hidden &&
                !minimal.querySelector('.hydrogen, [id$="-dim"], .header-preview'));
            const height = el('#header-height');
            height.value = '240';
            height.dispatchEvent(new Event('input'));
            height.dispatchEvent(new Event('change'));
            await verify('Height saves in immersive mode', () => !height.disabled);
            if ((await readSettings()).headerHeight !== 240) throw Error('Immersive card height was not saved');
            const local = minimal.querySelector('input[type=file]');
            const second = new DataTransfer();
            second.items.add(new File([await (await fetch('/assets/icon.png')).blob()], 'minimal.png', { type: 'image/png' }));
            local.files = second.files;
            local.dispatchEvent(new Event('change'));
            await verify('Minimal wallpaper controls', () => {
                const status = minimal.querySelector('[role=status]').textContent;
                if (status.includes('失败') || status.includes('无法')) throw Error(status);
                return el('#minimal-ink').offsetWidth && !minimal.querySelector('.apply, .cancel');
            });
            await verify('Minimal image saved', () => !minimal.querySelector('.remove').hidden);
            el('label[for="efficiencyMode"]').click();
            await verify('Normal mode restored', () => minimal.hidden && !header.hidden && height.offsetWidth && height.value === '240');
            height.value = height.min;
            height.dispatchEvent(new Event('input'));
            height.dispatchEvent(new Event('change'));
            await verify('Automatic card height restored', () => !height.disabled && height.value === height.min);
            if ((await readSettings()).headerHeight !== 0) throw Error('Automatic card height was not restored');
            if ((await readWallpaper('minimal')).zoom !== 1 || (await readWallpaper('header')).zoom !== 1.5) throw Error('Shared framing');
        }
        if (page === 'transfer') {
            const template = el('#template-toggle');
            const actionsVisible = () => template.getBoundingClientRect().left > el('#download').getBoundingClientRect().right && ['#copy', '#download'].every(id => el(id).offsetWidth &&
                Math.abs(el(id).getBoundingClientRect().top - template.getBoundingClientRect().top) < 8);
            await verify('Template collapsed by default', () => el('#sample').hidden && actionsVisible());
            const win = frame.contentWindow;
            const selectArchive = async (selector, name, content) => {
                const input = el(selector + ' input[type=file]');
                const files = new win.DataTransfer();
                files.items.add(new win.File([content], name));
                input.files = files.files;
                await input.onchange();
            };
            const { bookmarkHtml, parseBookmarks } = await import('/bookmarks/transfer.js');
            const source = [{ children: [{ title: 'Bar', children: [{ title: 'A & B', children: [
                { title: '<link>', url: 'https://example.org/?one=1&two=2' }
            ] }] }] }];
            const html = bookmarkHtml(source);
            const parsed = parseBookmarks(html);
            await verify('Netscape HTML preserves folders and escaped text', () =>
                parsed.items[0].children[0].title === 'A & B' &&
                parsed.items[0].children[0].children[0].title === '<link>');
            await selectArchive('#bookmark-transfer', 'bookmarks.html', html);
            await verify('Bookmark conflicts require a choice', () =>
                !el('#bookmark-transfer .browser-preview').hidden && el('#bookmark-transfer .browser-preview button').disabled);
            el('#bookmark-transfer [value=merge]').click();
            await verify('Bookmark merge preview', () => !el('#bookmark-transfer .browser-preview button').disabled);
            el('#bookmark-transfer .browser-preview button:last-child').click();
            await verify('Bookmark cancel leaves preview', () => el('#bookmark-transfer .browser-preview').hidden);
            await selectArchive('#history-transfer', 'history.json', JSON.stringify({
                format: 'FavoriteTab.history.v1', visits: [{ url: 'https://example.invalid/', lastVisitTime: 42 }]
            }));
            await verify('History import preview is additive', () =>
                !el('#history-transfer .browser-preview').hidden && !el('#history-transfer .browser-preview button').disabled &&
                !el('#history-transfer [value=replace]'));
            el('#history-transfer .browser-preview button:last-child').click();
            let copied, downloaded;
            Object.defineProperty(win.navigator, 'clipboard', { configurable: true, value: {
                writeText: async text => { copied = text; }
            } });
            const original = win.HTMLAnchorElement.prototype.click;
            let archiveBlob;
            const createUrl = win.URL.createObjectURL;
            win.URL.createObjectURL = blob => {
                if (blob.type.startsWith('application/zip')) archiveBlob = blob;
                return createUrl.call(win.URL, blob);
            };
            win.HTMLAnchorElement.prototype.click = function () {
                downloaded = this.download;
            };
            try {
                await el('#archive-transfer .setting-row button:last-child').onclick();
                if (!archiveBlob || !downloaded.endsWith('.zip')) throw Error('Archive export failed: ' + el('#archive-transfer [role=status]').textContent);
                await selectArchive('#archive-transfer', downloaded, archiveBlob);
                await verify('Full ZIP preview includes independent bookmark locations, history and wallpapers', () =>
                    !el('#archive-transfer .browser-preview').hidden &&
                    el('#archive-transfer .archive-roots input')?.checked && el('#archive-transfer [value=history]').checked &&
                    el('#archive-transfer [value=images]').checked && el('#archive-transfer .browser-preview button').disabled);
                el('#archive-transfer [value=merge]').click();
                await verify('Archive merge is selectable', () => !el('#archive-transfer .browser-preview button').disabled);
                for (const box of frame.contentDocument.querySelectorAll('#archive-transfer input[type=checkbox]:checked')) {
                    if (box.value !== 'history') box.click();
                }
                await verify('History alone has no replacement option', () => el('#archive-transfer fieldset:last-of-type').hidden);
                await el('#archive-transfer .browser-preview button').onclick();
                await verify('Additive history-only archive import', () => el('#archive-transfer .browser-preview').hidden &&
                    el('#archive-transfer [role=status]').textContent.includes('450'));
                el('#copy').click();
                el('#download').click();
                await verify('Copy and download while collapsed', () => copied === el('#sample').textContent &&
                    downloaded === 'FavoriteTab-template.yaml' && el('#sample').hidden);
            } finally {
                delete win.navigator.clipboard;
                win.URL.createObjectURL = createUrl;
                win.HTMLAnchorElement.prototype.click = original;
            }
            template.click();
            await verify('Template actions', () => el('#sample').textContent && !el('#sample').hidden && actionsVisible());
            el('nav a[href="#general"]').click();
            await verify('Leaving transfer resets template', () => el('#sample').hidden);
            el('nav a[href="#transfer"]').click();
            await verify('Return to collapsed template', () => !el('#page-transfer').hidden && el('#sample').hidden);
            template.click();
        }
        if (page === 'bookmarks') {
            el('#duplicates').click();
            await verify('Duplicate report', () => el('#duplicate-report article'));
        }
        if (page === 'sources') {
            el('#quote-list button').click();
            el('.selection-tools button').click();
            await verify('Hitokoto categories', () => frame.contentDocument.querySelectorAll('#filters input:checked').length === 12);
            el('#filters').close();
            el('#customOption').click();
            el('#quote-text').value = 'Fixture phrase';
            el('#applyQuote').click();
            await verify('Custom quote saved', () => el('#quote-list').textContent.includes('Fixture phrase'));
            el('#apiOption').click();
            await verify('Test request visible', () => el('#test-api').getClientRects().length);
            el('#cancelQuote').click();
        }
        if (page === 'about') await verify('Full-height settings pane', () =>
            el('main').getBoundingClientRect().top === 0 && !el('#page-about > p'));
        if (page === 'about') {
            el('#check-update').click();
            await verify('Store version check', () => el('#update-state').textContent.includes('v1.9.9'));
        }
        if (page === 'about') await verify('Edge Add-ons link', () => el('#about-store-link').href.endsWith('/dnakamdnleebbfhkollabgcgkkfgbklb'));
        if (page === 'about') await verify('Inline author and centered copyright', () => {
            const footer = el('#page-about footer');
            return ui.getComputedStyle(footer).textAlign === 'center' &&
                [footer, el('.about-brand small')].every(parent => {
                    const range = frame.contentDocument.createRange();
                    range.selectNodeContents(parent.firstChild);
                    const link = parent.querySelector('a');
                    return link.href === 'https://github.com/EricZhang233' &&
                        Math.abs(range.getBoundingClientRect().top - link.getBoundingClientRect().top) < 2;
                });
        });
        if (page === 'about') await verify('Repository and third-party credits', () =>
            el('.about-support a').href === 'https://github.com/EricZhang233/FavoriteTab' &&
            frame.contentDocument.querySelectorAll('.about-components a').length === 6 &&
            [...frame.contentDocument.querySelectorAll('.about-components a')].every(link =>
                link.target === el('.about-support a').target && link.hostname === 'github.com'));
        if (page === 'developer') {
            const panel = () => [...el('#dev-raw').children].find(d => d.firstChild.textContent === 'IndexedDB.settings');
            await verify('Database inspector', () => panel());
            panel().firstChild.click();
            await verify('Raw settings', () => panel().querySelector('pre').textContent.includes('Fixture phrase'));
        }
        if (page === 'developer') await verify('Storage diagnostics', () => el('#dev-storage').textContent.includes('IndexedDB'));
        if (page === 'developer') await verify('Wallpaper cache diagnostics', () =>
            el('#dev-wallpaper-stats').textContent.includes('头图') && el('#dev-wallpaper-capacity').max === 60 &&
            el('#dev-clear-wallpapers')?.textContent.trim());
        if (page === 'developer') {
            const models = el('#dev-models');
            models.parentElement.open = true;
            await verify('Framing model diagnostics include inference and runtime', () =>
                models.textContent.includes('u2netp.onnx') && models.textContent.includes('WASM') &&
                models.textContent.includes('ms · n=1'));
            el('#dev-wallpaper-details').open = true;
            await verify('Cached analysis available', () => el('#dev-wallpaper-list details'));
            el('#dev-wallpaper-list details').open = true;
            await verify('Foreground and scene previews read cached maps', () =>
                el('#dev-wallpaper-list .framing-maps')?.querySelectorAll('canvas').length === 2 &&
                el('#dev-wallpaper-list').textContent.includes('analysis.inferenceMs'));
            const main = el('main');
            const width = main.clientWidth;
            main.scrollTop = 150;
            await verify('Floating settings scrollbar reserves no gutter', () => {
                const thumb = el('.scroll-thumb.visible');
                return thumb && ui.getComputedStyle(thumb).position === 'fixed' && thumb.offsetWidth === 10 &&
                    main.clientWidth === width && width === main.offsetWidth && ui.getComputedStyle(main).scrollbarGutter === 'auto';
            });
            const list = el('#dev-wallpaper-list');
            list.scrollIntoView({ block: 'center' });
            await wait(60);
            list.scrollTop = 60;
            await verify('Nested diagnostic scrollbar floats inside the list', () => {
                const thumb = el('.scroll-thumb.visible');
                return list.scrollTop > 0 && thumb && list.offsetWidth === list.clientWidth &&
                    Math.abs(thumb.getBoundingClientRect().right - list.getBoundingClientRect().right) < 1;
            });
            main.scrollTop = 0;
        }
        frame.width = '380';
        await wait(90);
        await verify('Mobile width ' + page, () => el('main').scrollWidth <= el('main').clientWidth + 1);
        await verify('Aligned compact cards ' + page, aligned);
        if (page === 'personalization') await verify('Stacked header controls', () =>
            el('#header-ink').getBoundingClientRect().top > el('#header-dim').getBoundingClientRect().bottom);
        await verify('Compact action placement ' + page, () =>
            [...el('#page-' + page).querySelectorAll('.setting-row')].every(row =>
                row.lastElementChild.getBoundingClientRect().top >= row.firstElementChild.getBoundingClientRect().bottom));
        if (page === 'general') {
            const toggle = el('#nav-toggle');
            const captionVisible = () => {
                const caption = el('#settings-caption');
                const rect = caption.getBoundingClientRect();
                return rect.left >= toggle.getBoundingClientRect().right && rect.width > 60 &&
                    rect.right <= frame.contentWindow.innerWidth && caption.textContent === frame.contentDocument.title;
            };
            await verify('Compact settings title', captionVisible);
            toggle.click();
            await verify('Left drawer', () => captionVisible() && el('main').inert && el('#sidebar').getBoundingClientRect().left === 0 &&
                el('nav a:last-child').offsetTop > el('nav a:first-child').offsetTop);
            const drawer = el('#sidebar');
            const motion = frame.contentWindow.matchMedia('(prefers-reduced-motion: no-preference)').matches;
            const closed = async label => {
                if (motion) {
                    const slide = drawer.getAnimations().find(a => a.transitionProperty === 'transform');
                    if (!slide) throw Error('Missing closing animation: ' + label);
                    slide.pause();
                    slide.currentTime = slide.effect.getTiming().duration / 2;
                    const rect = drawer.getBoundingClientRect();
                    if (rect.left >= 0 || rect.right <= 0 || frame.contentWindow.getComputedStyle(drawer).visibility !== 'visible')
                        throw Error('Drawer hidden mid-transition');
                    slide.play();
                }
                await verify(label, () => frame.contentWindow.getComputedStyle(drawer).visibility === 'hidden');
            };
            el('nav a[href="#about"]').click();
            await closed('Slide out on selection');
            await verify('Drawer selection', () => !el('main').inert && !el('#page-about').hidden);
            toggle.click();
            await verify('Reopen drawer', () => drawer.getBoundingClientRect().left === 0);
            el('#nav-dismiss').click();
            await closed('Slide out on outside click');
            toggle.click();
            await verify('Open before Escape', () => drawer.getBoundingClientRect().left === 0);
            frame.contentDocument.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
            await closed('Slide out on Escape');
            await verify('Dismiss navigation', () => toggle.getAttribute('aria-expanded') === 'false');
            toggle.click();
        }
        frame.width = '1100';
    }
    await verify('Restore desktop sidebar', () => !el('main').inert && el('#sidebar').offsetWidth > 0);
    const { quoteQueue } = await import('/quotes/quote-queue.js');
    const { defaultQuotes } = await import('/quotes/hitokoto.js');
    const queue = quoteQueue(defaultQuotes, new AbortController().signal, (await readSettings()).quoteRevision);
    await queue.append(defaultQuotes[0], { text: 'A\nB\nC\nD\nE' });
    await queue.append(defaultQuotes[0], { text: 'A\nB\nC\nD' });
    frame.src = '/newtab.html';
    await verify('First use shows welcome with saved preferences', () => el('#welcome:not([hidden])') && el('#historyEnabled').checked && el('#efficiencyMode').checked);
    await verify('Welcome points to browser search without a mock field', () =>
        el('#search-note small')?.textContent.includes('地址栏') && !el('#search-note :is(input, button, kbd)') &&
        el('#search-note .browser-guide rect[stroke="currentColor"]'));
    const welcomeLanguage = el('#welcome-language');
    await verify('Welcome language picker', () => welcomeLanguage?.value === 'auto' &&
        el('#welcome section > .row:first-child #welcome-language') === welcomeLanguage);
    welcomeLanguage.value = 'en';
    welcomeLanguage.dispatchEvent(new Event('change'));
    await verify('Welcome language switches to English', () => !welcomeLanguage.disabled && el('html').lang === 'en' &&
        el('#welcome h1').textContent === 'Make your new tab your own' &&
        el('#search-note small').textContent.includes('address bar') && !el('#welcome-skip').disabled);
    if ((await readSettings()).userLang !== 'en') throw Error('Welcome language was not saved');
    welcomeLanguage.value = 'auto';
    welcomeLanguage.dispatchEvent(new Event('change'));
    await verify('Welcome language follows browser', () => !welcomeLanguage.disabled && el('html').lang === 'zh-CN');
    const start = performance.now();
    el('#welcome-skip').click();
    await verify('Skip five lines and display four', () => el('#hitokoto-text')?.textContent === 'A\nB\nC\nD');
    await verify('Bookmarks and history', () => el('.bookmark-tile') && el('#history a'));
    await verify('Header image covers quote footer', () => {
        const image = el('#hitokoto-container > .wallpaper-layer');
        const background = el('body.hydrogen > .hydrogen-background img');
        return image && background && background.src === image.firstChild.src &&
            frame.contentWindow.getComputedStyle(background).filter.startsWith('blur(') &&
            !background.style.transform && image.firstChild.style.transform === 'scale(1.5)' &&
            !el('body > .wallpaper-layer:not(.hydrogen-background)') && image.offsetHeight === el('#hitokoto-container').clientHeight &&
            image.getBoundingClientRect().bottom >= el('.quote-footer').getBoundingClientRect().bottom;
    });
    const view = frame.contentWindow;
    if (!view.matchMedia('(forced-colors: active), (prefers-reduced-transparency: reduce)').matches) {
        await verify('Translucent cards with a clear quote header', () =>
            ['#bookmarks > .bookmark-tile', '#history-groups section', '#history > header'].every(selector =>
                view.getComputedStyle(el(selector)).backdropFilter.includes('blur(')) &&
            view.getComputedStyle(el('#hitokoto-container')).backdropFilter === 'none');
    }
    checks.push('Ready including history ' + Math.round(performance.now() - start) + ' ms');
    const metrics = await frame.contentWindow.chrome.storage.session.get({});
    checks.push('Bookmarks ready ' + metrics.bookmarkMetrics.ready + ' ms, render ' + metrics.bookmarkMetrics.ms + ' ms');
    await verify('Bounded history', () => frame.contentDocument.querySelectorAll('#history a').length < 200);
    await wait(150);
    if ((await snapshot()).quoteRecent.length !== 1) throw Error('Displayed history');
    if ((await snapshot()).quoteRecent[0].sourceId !== defaultQuotes[0].id) throw Error('Wrong source attribution');
    for (let n = 100; n <= 106; n++) el('[data-id="' + n + '"]').click();
    await wait(400);
    for (const width of [1100, 380]) {
        frame.width = String(width);
        await wait(200);
        await verify('Seven aligned folder levels at ' + width, () => {
            const first = el('.bookmark-tile').getBoundingClientRect();
            const panels = [...frame.contentDocument.querySelectorAll('.folder-panel')];
            return panels.length === 7 && panels.every(panel => {
                const tile = panel.querySelector('.bookmark-tile').getBoundingClientRect();
                return Math.abs(tile.left - first.left) < 1 && Math.abs(tile.width - first.width) < 1;
            }) && el('body').scrollWidth <= width;
        });
    }
    el('[data-id="100"]').click();
    frame.width = '1100';
    await wait(400);
    frame.contentWindow.scrollTo(0, 0);
    el('#hitokoto-text').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await verify('Quote menu', () => el('#commands [data-action=save]'));
    el('#commands').hidePopover();
    el('#bookmarks').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await verify('Background sort action', () => el('#commands [data-action=sort]'));
    el('#commands').hidePopover();
    await verify('Settings entry', () => el('#settings-button').href.endsWith('/settings.html'));
    await verify('No horizontal overflow', () => el('body').scrollWidth <= 1100);
    frame.contentWindow.scrollTo(0, 2800);
    await wait(350);
    await verify('Scrolled history viewport', () => Array.from(frame.contentDocument.querySelectorAll('#history a')).some(link => {
        const rect = link.getBoundingClientRect();
        return rect.bottom > 0 && rect.top < frame.contentWindow.innerHeight;
    }));
    await verify('Bounded after scrolling', () => frame.contentDocument.querySelectorAll('#history a').length < 200);
    const { writeSettings } = await import('/shared/database.js');
    await writeSettings({ headerHeight: 240 });
    await view.chrome.storage.session.set({ settingsChanged: { keys: ['headerHeight'] } });
    await verify('Efficient card follows configured height', () => {
        const card = el('#hitokoto-container');
        return !el('body').classList.contains('minimal') && card.classList.contains('tall') &&
            parseFloat(view.getComputedStyle(card).minHeight) === 240;
    });
    await writeSettings({ minimalMode: true, headerHeight: 240, minimalOutline: true });
    await view.chrome.storage.session.set({ settingsChanged: { keys: ['minimalMode', 'headerHeight'] } });
    await verify('Clear full-screen wallpaper and bottom quote', () => {
        const layer = el('body.minimal #hitokoto-container > .wallpaper-layer');
        const card = el('#hitokoto-container');
        const center = selector => {
            const rect = el(selector).getBoundingClientRect();
            return rect.top + rect.height / 2;
        };
        return layer && el('#scroll-rail').hidden && el('#collections').getBoundingClientRect().top >= view.innerHeight &&
            Math.abs(center('#settings-button') - center('.clock-link')) < 1 &&
            Math.abs(center('#settings-button') - center('#show-collections')) < 1 &&
            view.getComputedStyle(card, '::before').backgroundImage.includes('linear-gradient') &&
            view.getComputedStyle(layer, '::after').content === 'none' &&
            view.getComputedStyle(layer.firstChild).filter === 'none' &&
            layer.offsetHeight === view.innerHeight && layer.offsetWidth === view.innerWidth &&
            Math.abs(card.getBoundingClientRect().bottom - view.innerHeight) < 1 &&
            el('#settings-button').getBoundingClientRect().right <= el('.clock-link').getBoundingClientRect().left;
    });
    await verify('Immersive card follows configured height', () => {
        const card = el('#hitokoto-container');
        return card.classList.contains('tall') && card.style.getPropertyValue('--header-height') === '240px' &&
            parseFloat(view.getComputedStyle(card).minHeight) === 240;
    });
    const coverImage = el('#hitokoto-container .wallpaper-layer img');
    await verify('Full-screen text stays clear of halos', () =>
        view.getComputedStyle(el('#hitokoto-text')).textShadow === 'none' &&
        view.getComputedStyle(el('.quote-footer')).textShadow === 'none');
    view.scrollTo(0, 20);
    await new Promise(resolve => setTimeout(resolve, 300));
    await verify('Small scroll stays in place', () => Math.abs(view.scrollY - 20) < 1 && el('#scroll-rail').hidden);
    const checkCoverEdge = () => {
        const card = el('#hitokoto-container');
        const edge = coverImage.parentElement.getBoundingClientRect().top;
        const expected = 20 * Number(card.style.getPropertyValue('--collapse'));
        if (Math.abs(edge - expected) > 1) throw Error('Unexpected cover edge ' + edge + ' vs ' + expected);
    };
    checkCoverEdge();
    view.scrollTo(0, 120);
    await verify('Scroll expands collections with same wallpaper', () => {
        checkCoverEdge();
        const card = el('#hitokoto-container');
        return Math.abs(card.getBoundingClientRect().top - 20) < 2 &&
            (el('#scroll-rail').hidden || Math.abs(el('#scroll-rail > div').getBoundingClientRect().top - el('#scroll-rail').getBoundingClientRect().top) < 1) &&
            card.querySelector('img') === coverImage &&
            view.getComputedStyle(el('#hitokoto-text')).textShadow !== 'none' &&
            view.getComputedStyle(card, '::before').opacity === '0' &&
            view.getComputedStyle(el('.hydrogen-background img')).filter.includes('blur') &&
            el('#settings-button').getBoundingClientRect().left > view.innerWidth / 2 &&
            el('#bookmarks').getBoundingClientRect().top < view.innerHeight;
    });
    view.scrollBy(0, -120);
    await new Promise(resolve => view.requestAnimationFrame(() => view.requestAnimationFrame(resolve)));
    await verify('Return to minimal cover', () => {
        checkCoverEdge();
        return view.scrollY === 0;
    });
    await writeSettings({ minimalMode: false, headerHeight: 0 });
    await view.chrome.storage.session.set({ settingsChanged: { keys: ['minimalMode', 'headerHeight'] } });
    await verify('Restore header and hydrogen background', () => el('body.hydrogen .hydrogen-background') && el('#bookmarks').offsetHeight);
    await verify('No asynchronous errors', () => true);
    output.textContent = 'PASS · ' + checks.join(' · ');
} catch (error) {
    output.textContent = 'FAIL · ' + error + ' · ' + errors.join(' ') + ' after ' + checks.join(', ');
}
await fetch('/result/' + location.hash.slice(1), { method: 'POST', body: output.textContent });
