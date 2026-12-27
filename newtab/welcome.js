import { setupModePreview } from '../shared/home-mode.js';
import { welcomePending, finishWelcome } from './onboarding.js';
import { readSettings } from '../shared/database.js';
import { normalize, saveSetting } from '../shared/settings.js';
import { applyColorMode } from '../personalization/color-mode.js';

const form = document.querySelector('#welcome');
const immersive = form.querySelector('#immersiveMode');
const quotes = form.querySelector('#quotesEnabled');
const history = form.querySelector('#historyEnabled');
const language = form.querySelector('#welcome-language');
const error = form.querySelector('[role="alert"]');
const home = () => location.replace('../newtab.html');
const localized = [...document.querySelectorAll('[data-en]')].map(node => [node, node.textContent]);
let savedLanguage = 'auto';

function setLanguage(mode) {
    const english = normalize({ userLang: mode }).userLang === 'en';
    document.documentElement.lang = english ? 'en' : 'zh-CN';
    for (const [node, chinese] of localized) node.textContent = english ? node.dataset.en : chinese;
    document.title = document.querySelector('h1').textContent + ' · FavoriteTab';
}

setupModePreview(immersive);

function updateHint() {
    form.querySelector('#hint-immersive').hidden = !immersive.checked;
    form.querySelector('#hint-efficient').hidden = immersive.checked;
}

async function complete(choices) {
    if (language.disabled || form.inert) return;
    error.hidden = true;
    form.inert = true;
    try {
        await finishWelcome(choices);
        home();
    } catch {
        form.inert = false;
        error.hidden = false;
    }
}

form.addEventListener('change', updateHint);
window.addEventListener('languagechange', () => {
    if (language.value === 'auto') setLanguage('auto');
});
language.onchange = async () => {
    language.disabled = true;
    const buttons = form.querySelectorAll('footer button');
    for (const button of buttons) button.disabled = true;
    error.hidden = true;
    setLanguage(language.value);
    try {
        await saveSetting('userLang', language.value);
        savedLanguage = language.value;
    } catch {
        language.value = savedLanguage;
        setLanguage(savedLanguage);
        error.hidden = false;
    } finally {
        language.disabled = false;
        for (const button of buttons) button.disabled = false;
    }
};
form.addEventListener('submit', event => {
    event.preventDefault();
    complete({ immersive: immersive.checked, quotes: quotes.checked, history: history.checked });
});
form.querySelector('#welcome-skip').onclick = () => complete();
chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes.settingsChanged && !form.inert) {
        welcomePending().then(pending => { if (!pending) home(); }).catch(() => { error.hidden = false; });
    }
});

try {
    const [pending, preferences] = await Promise.all([welcomePending(), readSettings()]);
    if (!pending) home();
    else {
        const settings = normalize(preferences);
        applyColorMode(settings.colorMode);
        language.value = savedLanguage = settings.languageMode;
        setLanguage(settings.languageMode);
        immersive.checked = settings.minimalMode;
        form.querySelector('#efficiencyMode').checked = !settings.minimalMode;
        quotes.checked = settings.hitokotoSource !== 'off';
        history.checked = settings.historyEnabled;
        updateHint();
        form.hidden = false;
    }
} catch {
    setLanguage('auto');
    document.querySelector('#load-error').hidden = false;
}
