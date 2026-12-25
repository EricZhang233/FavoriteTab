export function dateWithWeekday(time, date, weekday) {
    const formatted = date.format(time);
    return date.formatToParts(time).some(part => part.type === 'weekday')
        ? formatted : formatted + ' ' + weekday.format(time);
}

export function clockFormat(locale) {
    const date = new Intl.DateTimeFormat(locale, { dateStyle: 'short' });
    const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short' });
    const time = new Intl.DateTimeFormat(locale, { timeStyle: 'medium' });
    return {
        locale: date.resolvedOptions().locale,
        format(now) {
            const parts = date.formatToParts(now);
            const day = weekday.format(now) + '.';
            const label = parts.some(part => part.type === 'weekday')
                ? parts.map(part => part.type === 'weekday' ? day : part.value).join('')
                : date.format(now) + ' ' + day;
            return label + ' ' + time.format(now);
        },
    };
}

export function startClock(element) {
    let timer, format;
    function tick() {
        const now = new Date();
        element.dateTime = now.toISOString();
        element.textContent = format.format(now);
        timer = setTimeout(tick, 1000 - Date.now() % 1000);
    }
    function resume() {
        clearTimeout(timer);
        if (document.hidden) return;
        format = clockFormat();
        element.lang = format.locale;
        tick();
    }
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('languagechange', resume);
    resume();
}
