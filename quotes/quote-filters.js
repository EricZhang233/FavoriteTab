import { poetryCategories, extraCategories } from './poetry-categories.js';

const dialog = document.getElementById('filters');
const form = dialog.querySelector('form');
const fields = dialog.querySelector('#filter-fields');
const status = dialog.querySelector('[role=status]');
const [reset, cancel, submit] = form.querySelectorAll('button');
cancel.onclick = () => dialog.close();

function selectionTools(group, tr) {
    const bar = document.createElement('span');
    bar.className = 'selection-tools';
    for (const [label, invert] of [[tr('全选', 'Select all'), false], [tr('反选', 'Invert selection'), true]]) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.onclick = () => {
            for (const box of group.querySelectorAll('input[type=checkbox]')) {
                box.checked = invert ? !box.checked : true;
            }
            group.dataset.selectNew = String(!invert || group.dataset.selectNew !== 'true');
        };
        bar.append(button);
    }
    return bar;
}

function fillCategories(current, tr) {
    const selected = new Set([].concat(current ?? []));
    selected.delete('all');
    const group = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = tr('诗词分类（可多选，不选则不限）', 'Categories (select any or leave blank for all)');
    const list = document.createElement('article');
    list.className = 'poetry';
    group.append(legend, selectionTools(group, tr), list);
    fields.append(group);
    const groups = new Map();
    const labels = new Map();
    function add(name, path) {
        if (labels.has(path)) {
            labels.get(path).lastChild.textContent = name.split('-').at(-1);
            return;
        }
        const [parent, child] = path.split('/');
        if (!groups.has(parent)) {
            const grid = document.createElement('div');
            groups.set(parent, grid);
            list.append(grid);
        }
        const label = document.createElement('label');
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.name = 'category';
        box.value = path;
        box.checked = selected.has(path) || group.dataset.selectNew === 'true';
        if (!child) label.className = 'poetry-parent';
        label.append(box, name.split('-').at(-1));
        groups.get(parent).append(label);
        labels.set(path, label);
    }
    for (const [name, path] of poetryCategories) add(name, path);
    for (const path of selected) if (!labels.has(path)) add(path, path);
    extraCategories().then(entries => {
        if (list.isConnected) for (const [name, path] of entries) add(name, path);
    });
}

export function openFilters(item, title, zh, save) {
    const tr = (cn, en) => zh ? cn : en;
    const ht = item.id === 'hitokoto';
    dialog.querySelector('h2').textContent = title + tr(' 设置', ' settings');
    function render(values) {
        fields.replaceChildren();
        status.textContent = '';
        function field(label, name, type = 'text', placeholder = '') {
            const wrapper = document.createElement('label');
            wrapper.textContent = label;
            const input = document.createElement(type === 'select' ? 'select' : 'input');
            input.name = name;
            if (type !== 'select') {
                input.type = type;
                input.value = values[name] ?? '';
                input.placeholder = placeholder;
            }
            if (type === 'number') {
                wrapper.className = 'length';
                input.min = name === 'min' ? 0 : 1;
                if (ht) input.max = name === 'min' ? 999 : 1000;
            }
            wrapper.append(input);
            fields.append(wrapper);
            return input;
        }
        if (item.id === 'jinrishici') {
            fillCategories(values.category, tr);
            return;
        }
        if (ht) {
            const group = document.createElement('fieldset');
            const legend = document.createElement('legend');
            legend.textContent = tr('句子类型（不选则不限）', 'Categories (none selects all)');
            const grid = document.createElement('div');
            const names = tr('动画 漫画 游戏 文学 原创 网络 其他 影视 诗词 网易云 哲学 抖机灵',
                'Anime Comics Games Literature Original Web Other Film Poetry NetEase Philosophy Humor');
            names.split(' ').forEach((name, i) => {
                const label = document.createElement('label');
                const box = document.createElement('input');
                box.type = 'checkbox';
                box.name = 'types';
                box.value = 'abcdefghijkl'[i];
                box.checked = values.types?.includes(box.value) ?? false;
                label.append(box, name);
                grid.append(label);
            });
            group.append(legend, selectionTools(group, tr), grid);
            fields.append(group);
        } else {
            field(tr('作者（多位用 | 分隔）', 'Authors (separate with |)'), 'author', 'text', 'Mark Twain');
            field(tr('标签（逗号表示同时满足，| 表示任选）', 'Tags (comma for all, | for any)'), 'tags', 'text', 'wisdom|life');
        }
        field(tr('最少字数', 'Min characters'), 'min', 'number', '0');
        field(tr('最多字数', 'Max characters'), 'max', 'number', ht ? '30' : tr('不限', 'No limit'));
    }
    reset.onclick = () => render({});
    form.onsubmit = async event => {
        event.preventDefault();
        const data = new FormData(form);
        const filters = {};
        for (const [key, value] of data) {
            if (key !== 'types' && key !== 'category' && value.trim()) filters[key] = value.trim();
        }
        const categories = data.getAll('category');
        if (categories.length) filters.category = categories.length === 1 ? categories[0] : categories;
        if (data.has('types')) filters.types = data.getAll('types');
        const min = Number(filters.min || 0);
        const max = Number(filters.max || (ht ? 30 : Infinity));
        if (ht ? min >= max : min > max) {
            status.textContent = ht ? tr('最多字数须大于最少字数，留空默认为 30。', 'Maximum must exceed minimum. Default maximum is 30.')
                : tr('最多字数不能小于最少字数。', 'Maximum cannot be below minimum.');
            return;
        }
        submit.disabled = true;
        try {
            if (await save(filters)) dialog.close();
            else status.textContent = tr('保存失败，请重试。', 'Could not save. Try again.');
        } finally {
            submit.disabled = false;
        }
    };
    render(item.filters ?? {});
    dialog.showModal();
}
