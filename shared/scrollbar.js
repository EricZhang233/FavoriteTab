const rail = document.createElement('div');
const thumb = document.createElement('div');
rail.id = 'scroll-rail';
rail.setAttribute('aria-hidden', 'true');
rail.append(thumb);
document.body.append(rail);
document.documentElement.classList.add('overlay-scroll');

let range, travel, offset, idle, grab;
let start = 0;

export function setScrollStart(value) {
    start = value;
    update();
}

function update() {
    const viewport = document.documentElement.clientHeight;
    const total = document.scrollingElement.scrollHeight - start;
    range = total - viewport;
    rail.hidden = range <= .5 || scrollY < start - .5;
    if (rail.hidden) return;
    const height = rail.clientHeight;
    const length = Math.min(height, Math.max(32, height * viewport / total));
    travel = height - length;
    offset = travel * Math.min(1, Math.max(0, (scrollY - start) / range));
    thumb.style.height = length + 'px';
    thumb.style.transform = 'translateY(' + offset + 'px)';
}

window.addEventListener('scroll', () => {
    update();
    rail.classList.add('scrolling');
    clearTimeout(idle);
    idle = setTimeout(() => rail.classList.remove('scrolling'), 900);
}, { passive: true });
window.addEventListener('resize', update);
new ResizeObserver(update).observe(document.body);
update();

function drag(event) {
    if (rail.hidden || grab === undefined || !travel) return;
    const y = event.clientY - rail.getBoundingClientRect().top - grab;
    window.scrollTo(0, start + range * Math.min(1, Math.max(0, y / travel)));
}

rail.onpointerdown = event => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    rail.setPointerCapture(event.pointerId);
    grab = event.target === thumb
        ? event.clientY - thumb.getBoundingClientRect().top
        : thumb.offsetHeight / 2;
    drag(event);
};
rail.onpointermove = drag;
rail.onlostpointercapture = () => { grab = undefined; };
