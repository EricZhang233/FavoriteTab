import { setupModePreview } from '../shared/home-mode.js';
import { saveSetting, localDefaults } from '../shared/settings.js';
import { messages } from '../shared/messages.js';

const panel = document.querySelector('#preferences');
setupModePreview(panel.querySelector('#minimalMode'));
const status = panel.querySelector('#status');
const controls = panel.querySelectorAll(':scope > label select, :scope > label input, .home-mode input');
let current;


export function renderPreferences(settings) {
    current = settings;
    const copy = messages[settings.userLang];
    for (const [id, text] of Object.entries(copy)) panel.querySelector('#' + id).textContent = text;
    panel.querySelector('#userLang').value = settings.languageMode;
    panel.querySelector('#openInNewTab').checked = settings.openInNewTab;
    panel.querySelector('#historyEnabled').checked = settings.historyEnabled;
    panel.querySelector('#minimalMode').checked = settings.minimalMode;
    panel.querySelector('#efficiencyMode').checked = !settings.minimalMode;
    panel.querySelector('#hitokotoSource').checked = settings.hitokotoSource !== 'off';
}


for (const control of controls) {
    control.onchange = async () => {
        let value = control.value;
        const mode = control.name === 'minimalMode';
        const group = mode ? control.closest('fieldset') : control;
        if (mode) value = control.value === 'true';
        if (control.id === 'historyEnabled') value = control.checked;
        if (control.id === 'openInNewTab') value = String(control.checked);
        if (control.id === 'hitokotoSource') value = control.checked ? localDefaults.hitokotoSource : 'off';
        status.textContent = '';
        group.disabled = true;
        try {
            await saveSetting(mode ? control.name : control.id, value);
        } catch {
            renderPreferences(current);
            status.textContent = current.userLang === 'zh' ? '设置保存失败' : 'Could not save settings';
        } finally {
            group.disabled = false;
        }
    };
}
