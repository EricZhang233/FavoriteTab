import { poetryCategories, extraCategories } from './poetry-categories.js';
import { sourceText as strings } from '../shared/messages.js';

const dialog = document.getElementById('filters');
const form = dialog.querySelector('form');
const fields = dialog.querySelector('#filter-fields');
const status = dialog.querySelector('[role=status]');
const [reset, cancel, submit] = form.querySelectorAll('button');
cancel.onclick = () => dialog.close();

function selectionTools(group, tr) {
    const bar = document.createElement('span');
    bar.className = 'selection-tools';
    for (const [label, invert] of [[tr(...strings.all), false], [tr(...strings.invert), true]]) {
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
    legend.textContent = tr(...strings.poetry);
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
    dialog.querySelector('h2').textContent = title + tr(...strings.settings);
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
            legend.textContent = tr(...strings.categories);
            const grid = document.createElement('div');
            const names = tr(...strings.names);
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
            field(tr(...strings.author), 'author', 'text', 'Mark Twain');
            field(tr(...strings.tags), 'tags', 'text', 'wisdom|life');
        }
        field(tr(...strings.min), 'min', 'number', '0');
        field(tr(...strings.max), 'max', 'number', ht ? '30' : tr(...strings.unlimited));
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
            status.textContent = tr(...(ht ? strings.strict : strings.range));
            return;
        }
        submit.disabled = true;
        try {
            if (await save(filters)) dialog.close();
            else status.textContent = tr(...strings.save);
        } finally {
            submit.disabled = false;
        }
    };
    render(item.filters ?? {});
    dialog.showModal();
}
