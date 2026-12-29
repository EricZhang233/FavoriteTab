import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const token = randomUUID();
let hostedEdge;
const server = createServer((req, res) => {
    if (req.headers.host !== '127.0.0.1:' + server.address().port) return res.writeHead(403).end();
    if (req.method === 'POST' && req.url === '/result/' + token) {
        let body = '';
        req.on('data', data => { body += data; });
        req.on('end', () => {
            console.log(body);
            res.end('OK');
            finish(body.startsWith('PASS') ? 0 : 1);
        });
        return;
    }
    try {
        const file = req.url.slice(1);
        if (!/^(?:(?:assets|background|shared|quotes|bookmarks|personalization(?:\/models)?|settings|history|newtab|developer|icons|vendor|tests\/browser)\/)?[\w.-]+\.(?:html|js|css|mjs|png|xml|bin|onnx|wasm)$/.test(file)) throw Error();
        const type = file.split('.').pop();
        const mime = { js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', html: 'text/html', png: 'image/png', xml: 'application/xml', bin: 'application/octet-stream', onnx: 'application/octet-stream', wasm: 'application/wasm' };
        let body = readFileSync(file);
        if (['newtab.html', 'newtab/welcome.html', 'settings.html'].includes(file)) {
            body = body.toString().replace('<head>', '<head><script src="/tests/browser/fixture.js"></script>');
        }
        res.writeHead(200, { 'Content-Type': mime[type] + (['png', 'bin', 'wasm', 'onnx'].includes(type) ? '' : ';charset=utf-8'),
            'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:" });
        res.end(body);
    } catch { res.writeHead(404).end(); }
});
function finish(code) {
    hostedEdge?.kill();
    clearTimeout(timeout);
    process.exitCode = code;
    server.close();
    server.closeIdleConnections();
}
const timeout = setTimeout(() => { console.error('Browser test timed out'); finish(1); }, 45000);
server.listen(0, '127.0.0.1', () => {
    const url = 'http://127.0.0.1:' + server.address().port + '/tests/browser/browser.html#' + token;
    const profile = process.env.EDGE_TEST_PROFILE;
    if (process.env.GITHUB_ACTIONS === 'true' && process.env.FAVORITETAB_TEST_RUNNER === 'github-hosted' && !profile) {
        hostedEdge = spawn(join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe'),
            ['--headless=new', '--no-first-run', '--disable-background-timer-throttling',
                '--window-size=1400,1000', '--user-data-dir=' + join(process.env.RUNNER_TEMP, 'test'), url],
            { stdio: 'ignore', windowsHide: true });
        hostedEdge.on('error', error => { console.error(error); finish(1); });
        return;
    }
    if (!profile) return console.log(url);
    const state = JSON.parse(readFileSync(join(process.env.LOCALAPPDATA, 'Microsoft/Edge/User Data/Local State'), 'utf8'));
    if (state.profile.info_cache[profile]?.name?.toLowerCase() !== 'test') throw Error('Use the test profile');
    spawn(join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe'),
        ['--profile-directory=' + profile, url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
});
