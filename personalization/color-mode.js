export const colorModes = ['system', 'light', 'dark'];

export function applyColorMode(mode) {
    document.documentElement.style.colorScheme = mode === 'system' ? 'light dark' : mode;
}
