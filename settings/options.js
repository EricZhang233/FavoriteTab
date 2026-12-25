import { saveSetting, localDefaults } from '../shared/settings.js';
import { messages } from './optionlang.js';

const panel = document.querySelector('#preferences');
const status = panel.querySelector('#status');
const controls = panel.querySelectorAll(':scope > label select, :scope > label input');
let current;


export function renderPreferences(settings) {
    current = settings;
    const copy = messages[settings.userLang];
    for (const [id, text] of Object.entries(copy)) panel.querySelector('#' + id).textContent = text;
    panel.querySelector('#userLang').value = settings.languageMode;
    panel.querySelector('#openInNewTab').checked = settings.openInNewTab;
    panel.querySelector('#historyEnabled').checked = settings.historyEnabled;
    panel.querySelector('#hitokotoSource').checked = settings.hitokotoSource !== 'off';
}


for (const control of controls) {
    control.onchange = async () => {
        let value = control.value;
        if (control.id === 'historyEnabled') value = control.checked;
        if (control.id === 'openInNewTab') value = String(control.checked);
        if (control.id === 'hitokotoSource') value = control.checked ? localDefaults.hitokotoSource : 'off';
        status.textContent = '';
        control.disabled = true;
        try {
            await saveSetting(control.id, value);
        } catch {
            renderPreferences(current);
            status.textContent = current.userLang === 'zh' ? '设置保存失败' : 'Could not save settings';
        } finally {
            control.disabled = false;
        }
    };
}
