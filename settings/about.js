import { updateText as strings } from '../shared/messages.js';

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
    let status = () => tr(...strings.ready);
    const render = () => { get('update-state').textContent = status(); };
    button.onclick = async () => {
        button.disabled = true;
        status = () => tr(...strings.busy);
        render();
        try {
            const response = await fetch(store.origin + '/addons/getproductdetailsbycrxid/' + id, {
                credentials: 'omit', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000),
            });
            if (!response.ok) throw Error('Store unavailable');
            const data = await response.json();
            if (data.crxId !== id || typeof data.version !== 'string') throw Error('Invalid listing');
            const diff = compareVersions(version, data.version);
            status = () => tr(...(diff < 0 ? strings.available : diff > 0 ? strings.ahead : strings.latest)) + ' · v' + data.version;
        } catch {
            status = () => tr(...strings.failed);
        } finally {
            button.disabled = false;
            render();
        }
    };
    return render;
}
