export function setupModePreview(immersive) {
    const preview = immersive.closest('.mode').querySelector('.cover');
    function playPreview() {
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        if (preview.getAnimations({ subtree: true }).some(animation => animation.pending || animation.playState === 'running')) return;
        const animate = (selector, start, end) => {
            preview.querySelector(selector).animate([start, end, end, start], {
                duration: 2100, easing: 'linear'
            });
        };
        const easing = 'cubic-bezier(.45,0,.2,1)';
        animate('.cover-photo', { clipPath: 'inset(0 round 0px)', easing },
            { clipPath: 'inset(9px 8% 51px round 4px)', easing });
        animate('.cover-quote', { transform: 'translateY(0)', easing },
            { transform: 'translateY(-46px)', easing });
        animate('.cover-grid', { transform: 'translateY(52px)', easing },
            { transform: 'translateY(0)', easing });
    }
    immersive.closest('.mode').addEventListener('pointerenter', event => {
        if (event.pointerType === 'mouse') playPreview();
    });
    immersive.addEventListener('change', () => {
        if (immersive.checked) playPreview();
    });
    const observer = new IntersectionObserver(entries => {
        if (!entries.some(entry => entry.isIntersecting)) return;
        observer.disconnect();
        playPreview();
    });
    observer.observe(preview);
}
