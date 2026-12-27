export function textColor(pixels, dim, base, previous) {
    const linear = channel => {
        const value = channel * (100 - dim) / 25500;
        return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
    };
    let sum = 0;
    for (let i = 0; i < pixels.length; i += 4) {
        const alpha = pixels[i + 3] / 255;
        const channel = offset => linear(pixels[i + offset] * alpha + base * (1 - alpha));
        sum += .2126 * channel(0) + .7152 * channel(1) + .0722 * channel(2);
    }
    const threshold = Math.sqrt(.0525) - .05;
    const lightness = sum * 4 / pixels.length;
    if (previous && Math.abs(lightness - threshold) < .018) return previous;
    return lightness > threshold ? 'black' : 'white';
}

export function setupContrast(card) {
    const theme = matchMedia('(prefers-color-scheme: dark)');
    let settings, frame, ctx, lastProgress = -1;
    function paint() {
        frame = null;
        if (!settings) return;
        const img = card.querySelector('.wallpaper-layer img');
        if (!img) {
            delete card.dataset.ink;
            card.classList.remove('ink-transition');
            return;
        }
        card.classList.toggle('ink-transition', !!card.dataset.ink);
        if (!settings.minimalMode && settings.headerInk !== 'auto') {
            card.dataset.ink = settings.headerInk;
            return;
        }
        const rect = img.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const scale = Math.max(rect.width / img.naturalWidth, rect.height / img.naturalHeight);
        const [x, y] = getComputedStyle(img).objectPosition.split(' ').map(value => parseFloat(value) / 100);
        const left = rect.left + (rect.width - img.naturalWidth * scale) * x;
        const top = rect.top + (rect.height - img.naturalHeight * scale) * y;
        const box = card.getBoundingClientRect();
        ctx ??= new OffscreenCanvas(64, 16).getContext('2d', { willReadFrequently: true });
        ctx.clearRect(0, 0, 64, 16);
        ctx.drawImage(img, (box.left - left) / scale, (box.top - top) / scale,
            box.width / scale, box.height / scale, 0, 0, 64, 16);
        const dark = settings.colorMode === 'dark' || (settings.colorMode === 'system' && theme.matches);
        const moving = settings.minimalMode && lastProgress > 0 && lastProgress < 1;
        const ink = textColor(ctx.getImageData(0, 0, 64, 16).data, settings.headerDim, dark ? 42 : 255,
            moving && card.dataset.ink);
        const nextInk = settings.headerInk === 'auto' ? ink : settings.headerInk;
        if (card.dataset.ink !== nextInk) card.dataset.ink = nextInk;
        if (settings.minimalMode) card.style.setProperty('--quote-wash', ink === 'black' ? 'white' : 'black');
    }
    const schedule = () => { frame ??= requestAnimationFrame(paint); };
    const size = new ResizeObserver(schedule);
    size.observe(card);
    const content = new MutationObserver(schedule);
    content.observe(card, { childList: true });
    content.observe(document.body, { childList: true });
    theme.addEventListener('change', schedule);
    window.addEventListener('resize', schedule);
    function onTravel(progress) {
        if (progress === lastProgress) return;
        if (progress > 0 && progress < 1 && Math.abs(progress - lastProgress) < .04) return;
        lastProgress = progress;
        if (settings?.headerInk === 'auto' || progress === 0 || progress === 1) schedule();
    }
    function updateContrast(next) {
        settings = next;
        card.style.setProperty('--header-dim', next.headerDim + '%');
        card.classList.toggle('with-halo', next.headerOutline);
        schedule();
    }
    return { updateContrast, onTravel };
}
