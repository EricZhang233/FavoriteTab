import { tr, notify, report as reportError } from '../shared/actions.js';
import { removeBookmark } from './bookmark-changes.js';
import { bookmarkMessages } from '../settings/optionlang.js';

export function bookmarkLinks(tree) {
    const links = [];
    function walk(nodes, path) {
        for (const node of nodes) {
            if (node.url) links.push({ ...node, path });
            else if (node.children) walk(node.children, [...path, node.title].filter(Boolean));
        }
    }
    walk(tree, []);
    return links;
}

export function duplicates(links) {
    const groups = new Map();
    for (const link of links) {
        if (!groups.has(link.url)) groups.set(link.url, []);
        groups.get(link.url).push(link);
    }
    return [...groups.values()].filter(group => group.length > 1);
}

export function checkable(value) {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.port &&
        /\.[a-z]{2,}$/i.test(url.hostname) &&
        !/\.(local|internal|lan|localhost|home|test|invalid|corp|intranet)$/i.test(url.hostname);
}

export async function checkLink(url, signal, request = fetch) {
    const options = {
        redirect: 'follow', credentials: 'omit', referrerPolicy: 'no-referrer',
        signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
    };
    let response = await request(url, { ...options, method: 'HEAD' });
    if ([405, 501].includes(response.status)) {
        response = await request(url, { ...options, method: 'GET' });
        await response.body?.cancel().catch(() => {});
    }
    return response.ok ? null : response.status;
}

export function scanConcurrency(count, cores = navigator.hardwareConcurrency) {
    return Math.min(count, Number.isInteger(cores) && cores > 0 ? cores : 3);
}

export function setupBookmarkTools(getSettings) {
    const get = id => document.getElementById(id);
    const copy = () => bookmarkMessages[getSettings().userLang];
    const duplicateReport = get('duplicate-report');
    const issues = new Map();
    let checked = false, busy = false, revision = 0;

    async function refreshReports() {
        const current = ++revision;
        try {
            const links = bookmarkLinks(await chrome.bookmarks.getTree());
            if (current !== revision) return;
            if (checked) {
                const groups = duplicates(links);
                duplicateReport.textContent = tr('重复组数 ', 'Duplicate groups ') + groups.length;
                for (const group of groups) report(duplicateReport, group[0].url, group);
            }
            if (issues.size) {
                output.replaceChildren();
                const groups = new Map();
                for (const link of links) {
                    if (!issues.has(link.url)) continue;
                    if (!groups.has(link.url)) groups.set(link.url, []);
                    groups.get(link.url).push(link);
                }
                for (const [url, group] of groups) report(output, issues.get(url) + ' · ' + url, group);
                updateProgress(groups.size);
            }
        } catch (error) {
            reportError(error, tr('读取收藏失败', 'Could not read bookmarks'));
        }
    }

    function deleteButton(link, duplicate) {
        const control = document.createElement('button');
        control.type = 'button';
        control.disabled = !!(link.unmodifiable || link.folderType || !link.id);
        control.title = control.disabled ? copy().readOnly : copy().remove;
        control.setAttribute('aria-label', [control.title, ...link.path, link.title || link.url].join(' / '));
        control.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg>';
        control.onclick = async () => {
            if (busy || !control.isConnected) return;
            busy = control.disabled = true;
            try {
                const undo = await removeBookmark(link, { requireDuplicate: duplicate });
                notify(copy().removed, undo, async runUndo => {
                    if (busy) throw Error('Busy');
                    busy = true;
                    try { await runUndo(); } finally { busy = false; await refreshReports(); }
                });
            } catch (error) {
                reportError(error, copy().failed);
            } finally {
                await refreshReports();
                busy = control.disabled = false;
            }
        };
        return control;
    }
    function report(container, title, links) {
        const row = document.createElement('article');
        const url = links[0].url;
        const safe = /^https?:\/\//i.test(url);
        const heading = document.createElement(safe ? 'a' : 'strong');
        if (safe) {
            heading.href = url;
            heading.rel = 'noopener noreferrer';
            heading.target = '_blank';
        }
        heading.textContent = title;
        row.append(heading);
        for (const link of links) {
            const el = document.createElement('span');
            el.textContent = [...link.path, link.title || link.url].join(' / ');
            const item = document.createElement('div');
            item.append(el, deleteButton(link, container === duplicateReport));
            row.append(item);
        }
        container.append(row);
    }

    get('duplicates').onclick = () => {
        checked = true;
        return refreshReports();
    };

    const button = get('check-links');
    const status = get('check-status');
    const output = get('link-report');
    let scan, pending, updateProgress;
    button.onclick = async () => {
        if (busy) return;
        if (scan) return scan.abort();
        if (!pending) {
            issues.clear();
            output.replaceChildren();
            try {
                const links = bookmarkLinks(await chrome.bookmarks.getTree());
                const targets = new Set(links.filter(item => checkable(item.url)).map(item => item.url));
                if (!targets.size) {
                    status.textContent = tr('没有符合条件的网址', 'No eligible URLs');
                    return;
                }
                pending = [...targets];
                button.textContent = tr('开始检查', 'Start checking');
                status.textContent = tr('待检查 ', 'Eligible ') + pending.length +
                    tr(' 个网址。', ' URLs.');
                return;
            } catch { status.textContent = tr('读取收藏失败', 'Could not read bookmarks'); return; }
        }
        scan = new AbortController();
        const { signal } = scan;
        const targets = pending;
        pending = null;
        button.textContent = tr('停止', 'Stop');
        let done = 0;
        const total = targets.length;
        updateProgress = (failed = issues.size) => {
            status.textContent = done + ' / ' + total + tr(' · 待复核 ', ' · Review ') + failed +
                (signal.aborted ? tr(' · 已停止', ' · Stopped') : '');
        };
        try {
            const live = new Map();
            for (const link of bookmarkLinks(await chrome.bookmarks.getTree())) {
                if (!live.has(link.url)) live.set(link.url, []);
                live.get(link.url).push(link);
            }
            const links = targets.filter(url => live.has(url));
            done = total - links.length;
            let cursor = 0;
            async function worker() {
                while (!signal.aborted && cursor < links.length) {
                    const url = links[cursor++];
                    let issue;
                    try {
                        const code = await checkLink(url, signal);
                        if (code !== null) issue = copy().unreachable + ' · HTTP ' + code;
                    } catch {
                        if (signal.aborted) return;
                        issue = copy().unreachable;
                    }
                    if (issue) {
                        issues.set(url, issue);
                        report(output, issue + ' · ' + url, live.get(url));
                    }
                    done++;
                    updateProgress();
                }
            }
            await Promise.all(Array.from({ length: scanConcurrency(links.length) }, worker));
            updateProgress();
        } catch { status.textContent = tr('检查失败，请检查站点权限。', 'Check failed. Review site access.'); }
        finally {
            scan = null;
            button.textContent = tr('检查链接', 'Check links');
            if (issues.size) await refreshReports();
        }
    };
}
