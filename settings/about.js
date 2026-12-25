export function compareVersions(local, remote) {
    const parts = value => {
        if (!/^\d+(?:\.\d+){0,3}$/.test(value)) throw Error('Invalid version');
        return value.split('.').map(Number);
    };
    const a = parts(local), b = parts(remote);
    for (let i = 0; i < 4; i++) {
        const delta = (a[i] ?? 0) - (b[i] ?? 0);
        if (delta) return Math.sign(delta);
    }
    return 0;
}

export function setupAbout(get, version, tr) {
    const store = get('about-store-link');
    const id = store.pathname.split('/').pop();
    const button = get('check-update');
    let status = () => tr('尚未检查更新', 'Not checked yet');
    const render = () => { get('update-state').textContent = status(); };
    button.onclick = async () => {
        button.disabled = true;
        status = () => tr('正在检查…', 'Checking…');
        render();
        try {
            const response = await fetch(store.origin + '/addons/getproductdetailsbycrxid/' + id, {
                credentials: 'omit', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000),
            });
            if (!response.ok) throw Error('Store unavailable');
            const data = await response.json();
            if (data.crxId !== id || typeof data.version !== 'string') throw Error('Invalid listing');
            const diff = compareVersions(version, data.version);
            status = () => (diff < 0 ? tr('发现新版本', 'Update available') :
                diff > 0 ? tr('本地版本高于商店版本', 'Local version ahead of store') :
                    tr('已是最新版本', 'Up to date')) + ' · v' + data.version;
        } catch {
            status = () => tr('检查失败，请前往商店查看', 'Check failed. Visit the store.');
        } finally {
            button.disabled = false;
            render();
        }
    };
    return render;
}
