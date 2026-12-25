export const quoteLineLimit = 4;

export function fitsQuote(text, width, measure) {
    const lines = text.trim().split(/\r\n?|\n/);
    let remaining = quoteLineLimit - lines.length;
    if (remaining < 0) return false;
    if (!width || !measure) return true;
    for (const raw of lines) {
        let line = raw.trim().replace(/[ \t]+/g, ' ');
        while (measure(line) > width) {
            if (remaining === 0) return false;
            remaining--;
            line = nextLine(line, width, measure);
        }
    }
    return true;
}

function nextLine(line, width, measure) {
    const chars = Array.from(line);
    let lo = 0, hi = chars.length;
    while (lo + 1 < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (measure(chars.slice(0, mid).join('')) <= width) lo = mid;
        else hi = mid;
    }
    const word = c => /[a-z0-9]/i.test(c ?? '');
    if (word(chars[lo - 1]) && word(chars[lo])) {
        let start = lo, end = lo;
        while (word(chars[start - 1])) start--;
        while (word(chars[end])) end++;
        if (measure(chars.slice(start, end).join('')) <= width) lo = start;
    }
    return chars.slice(Math.max(1, lo)).join('').trimStart();
}

let context;
export function fitsBackground(text, layout) {
    if (!layout || typeof OffscreenCanvas === 'undefined') return fitsQuote(text);
    context ??= new OffscreenCanvas(1, 1).getContext('2d');
    context.font = layout.font;
    return fitsQuote(text, layout.width, value => context.measureText(value).width);
}
