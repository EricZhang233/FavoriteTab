const frame = document.querySelector('iframe');
const output = document.querySelector('pre');
const checks = [], errors = [];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const el = selector => frame.contentDocument.querySelector(selector);
window.addEventListener('message', event => {
    if (event.origin === location.origin && event.data) errors.push(String(event.data));
});
async function verify(label, condition) {
    for (let i = 0; i < 80; i++) {
        if (errors.length) throw Error(errors.join(' '));
        if (condition()) { checks.push(label); return; }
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
    for (const page of ['bookmarks', 'sources', 'transfer', 'developer', 'about', 'general']) {
        el('nav a[href="#' + page + '"]').click();
        await verify(page, () => !el('#page-' + page).hidden && el('nav a[aria-current]').hash === '#' + page);
        if (page === 'transfer') {
            const template = el('#template-toggle');
            const actionsVisible = () => template.getBoundingClientRect().left > el('#download').getBoundingClientRect().right && ['#copy', '#download'].every(id => el(id).offsetWidth &&
                Math.abs(el(id).getBoundingClientRect().top - template.getBoundingClientRect().top) < 8);
            await verify('Template collapsed by default', () => el('#sample').hidden && actionsVisible());
            const win = frame.contentWindow;
            let copied, downloaded;
            Object.defineProperty(win.navigator, 'clipboard', { configurable: true, value: {
                writeText: async text => { copied = text; }
            } });
            const original = win.HTMLAnchorElement.prototype.click;
            win.HTMLAnchorElement.prototype.click = function () { downloaded = this.download; };
            try {
                el('#copy').click();
                el('#download').click();
                await verify('Copy and download while collapsed', () => copied === el('#sample').textContent &&
                    downloaded === 'FavoriteTab-template.yaml' && el('#sample').hidden);
            } finally {
                delete win.navigator.clipboard;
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
        if (page === 'developer') {
            const panel = () => [...el('#dev-raw').children].find(d => d.firstChild.textContent === 'IndexedDB.settings');
            await verify('Database inspector', () => panel());
            panel().firstChild.click();
            await verify('Raw settings', () => panel().querySelector('pre').textContent.includes('Fixture phrase'));
        }
        if (page === 'developer') await verify('Storage diagnostics', () => el('#dev-storage').textContent.includes('IndexedDB'));
        frame.width = '380';
        await wait(90);
        await verify('Mobile width ' + page, () => el('main').scrollWidth <= el('main').clientWidth + 1);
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
    const start = performance.now();
    frame.src = '/newtab.html';
    await verify('Skip five lines and display four', () => el('#hitokoto-text')?.textContent === 'A\nB\nC\nD');
    await verify('Bookmarks and history', () => el('.bookmark-tile') && el('#history a'));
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
    await verify('No asynchronous errors', () => true);
    output.textContent = 'PASS · ' + checks.join(' · ');
} catch (error) {
    output.textContent = 'FAIL · ' + error + ' · ' + errors.join(' ') + ' after ' + checks.join(', ');
}
await fetch('/result/' + location.hash.slice(1), { method: 'POST', body: output.textContent });
