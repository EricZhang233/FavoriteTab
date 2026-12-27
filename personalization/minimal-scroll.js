export function scrollTarget(offset, end, height, expanded) {
    if (offset <= 0 || offset >= end) return offset;
    const buffer = Math.min(96, Math.max(48, height * .12), end / 2);
    return expanded ? (end - offset >= buffer ? 0 : offset) : (offset >= buffer ? end : offset);
}

export function glide(t, speed) {
    const slope = Math.max(0, Math.min(3, speed));
    const smooth = t ** 3 * (10 - 15 * t + 6 * t ** 2);
    return smooth + slope * t * (1 - t) ** 4;
}

export function setupMinimalScroll(card, setScrollStart, onTravel) {
    const body = document.body;
    const down = card.querySelector('#show-collections');
    let hint;
    let active = false, expanded = false, end = 0, frame = 0, lastTravel;
    let motion, held = false, lastTime = 0, wheelTarget;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    function draw(now = performance.now()) {
        frame = 0;
        if (!active) return;
        let y = Math.max(0, scrollY);
        const elapsed = now - lastTime;
        const velocity = elapsed > 0 && elapsed < 80 && lastTravel != null ? (y - lastTravel) / elapsed : 0;
        lastTime = now;
        if (motion && Math.abs(y - motion.last) > 1) motion = null;
        if (!held && !motion) {
            const target = wheelTarget ?? scrollTarget(y, end, innerHeight, expanded);
            wheelTarget = undefined;
            if (Math.abs(target - y) > .5) {
                const distance = target - y;
                const duration = Math.min(380, 180 + Math.abs(distance) * .24);
                motion = { start: now, from: y, distance, duration, speed: velocity * duration / distance };
            }
        }
        if (motion) {
            const t = reduced.matches ? 1 : Math.min(1, (now - motion.start) / motion.duration);
            y = motion.from + motion.distance * glide(t, motion.speed);
            window.scrollTo({ top: y, behavior: 'instant' });
            y = scrollY;
            motion.last = y;
            const remaining = Math.abs(motion.from + motion.distance - y);
            if (t < 1 && remaining > .5) frame = requestAnimationFrame(draw);
            else motion = null;
        }
        if (!motion && y >= end - .5) expanded = true;
        if (!motion && y <= .5) expanded = false;
        const travel = y >= end - .5 ? end : y;
        if (travel > 0 && hint?.playState === 'running') hint.cancel();
        if (lastTravel === travel) return;
        lastTravel = travel;
        const p = end ? travel / end : 1;
        const progress = reduced.matches ? Number(p >= .5) : p;
        card.style.setProperty('--collapse', progress);
        card.style.setProperty('--travel', travel + 'px');
        card.classList.toggle('cover-docked', travel >= end);
        card.classList.toggle('gear-right', progress >= .5);
        onTravel(progress);
    }
    function measure() {
        if (!active) return;
        const previous = end;
        const next = Math.max(0, innerHeight - card.getBoundingClientRect().height - 20);
        if (next === previous && lastTravel != null) return;
        motion = null;
        lastTravel = undefined;
        end = next;
        body.style.setProperty('--cover-travel', end + 'px');
        setScrollStart(end);
        if (expanded && previous && Math.abs(scrollY - previous) < 2) window.scrollTo(0, end);
        if (frame) cancelAnimationFrame(frame);
        draw();
    }
    function schedule() {
        if (active && !frame) frame = requestAnimationFrame(draw);
    }
    body.addEventListener('click', event => {
        if (!active || !end || motion || scrollY > 0 || event.defaultPrevented || !event.detail ||
            !event.target.matches('body, #hitokoto-container, .quote-footer') ||
            !window.getSelection()?.isCollapsed || hint?.playState === 'running') return;
        hint = down.querySelector('svg').animate(reduced.matches
            ? [{ opacity: 1 }, { opacity: .45 }, { opacity: 1 }]
            : [{ transform: 'translateY(0)' }, { transform: 'translateY(7px)' }, { transform: 'translateY(0)' }],
        { duration: 360, iterations: 2, easing: 'ease-in-out' });
    });
    down.addEventListener('click', () => {
        if (!active || !end) return;
        hint?.cancel();
        wheelTarget = end;
        motion = null;
        schedule();
    });
    window.addEventListener('scroll', schedule, { passive: true });
    function wheel(event) {
        if (held || !end || event.ctrlKey || event.shiftKey || !event.cancelable || event.defaultPrevented ||
            !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY) || scrollY > end + 1 ||
            event.target.closest('dialog, [popover]')) return;
        const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? innerHeight : 1);
        if (motion && motion.distance * delta > 0) {
            event.preventDefault();
            return;
        }
        if (motion) {
            expanded = motion.distance > 0;
            motion = null;
        }
        if (expanded !== (delta < 0)) return;
        const projected = Math.min(end, Math.max(0, scrollY + delta));
        const target = expanded ? 0 : end;
        if (scrollTarget(projected, end, innerHeight, expanded) !== target) return;
        event.preventDefault();
        wheelTarget = target;
        schedule();
    }
    window.addEventListener('pointerdown', event => {
        if (event.pointerType === 'touch' || event.target.closest('#scroll-rail')) {
            held = true;
            motion = null;
        }
    });
    function release() {
        held = false;
        schedule();
    }
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('blur', release);
    window.addEventListener('resize', measure);
    new ResizeObserver(measure).observe(card);
    return enabled => {
        hint?.cancel();
        active = enabled;
        lastTravel = undefined;
        wheelTarget = undefined;
        if (enabled) window.addEventListener('wheel', wheel, { passive: false });
        else window.removeEventListener('wheel', wheel);
        expanded = false;
        end = 0;
        motion = null;
        held = false;
        if (enabled) measure();
        else {
            body.style.removeProperty('--cover-travel');
            setScrollStart(0);
            card.classList.remove('gear-right', 'cover-docked');
            for (const key of ['--collapse', '--travel']) card.style.removeProperty(key);
        }
    };
}
