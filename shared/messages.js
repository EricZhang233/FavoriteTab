export const appearanceText = {
    color: ['文字颜色', 'Text color'], halo: ['卡片文字柔光', 'Card text halo'],
    retry: ['图片尚未更新，按 Ctrl + Enter 重试。', 'Image not updated. Press Ctrl + Enter to retry.'],
    read: ['无法读取壁纸。', 'Cannot read wallpaper.'], loading: ['正在读取图片…', 'Loading image…'],
    invalid: n => ['第 ' + n + ' 行需要有效的 HTTPS 地址。', 'Enter a valid HTTPS URL on line ' + n + '.'],
    image: ['无法读取图片，请检查格式、大小或接口地址。', 'Check the image format, size or API address.'],
    interval: ['请输入正整数分钟数。', 'Enter a positive whole number of minutes.'],
    conflict: ['壁纸已在其他页面更新，请重新调整。', 'Wallpaper changed in another tab. Please edit again.'],
    removed: ['已移除', 'Removed'], save: ['保存失败，请检查存储空间。', 'Could not save. Check available storage.'],
    minimal: ['壁纸', 'Wallpaper'], header: ['一言头图', 'Quote header'], page: ['首页背景', 'Page background'], auto: ['自动', 'Auto'],
};

export const updateText = {
    ready: ['尚未检查更新', 'Not checked yet'], busy: ['正在检查…', 'Checking…'],
    available: ['发现新版本', 'Update available'], ahead: ['本地版本高于商店版本', 'Local version ahead of store'],
    latest: ['已是最新版本', 'Up to date'], failed: ['检查失败，请前往商店查看', 'Check failed. Visit the store.'],
};

export const sourceText = {
    save: ['保存失败，请重试。', 'Could not save. Try again.'], settings: [' 设置', ' settings'],
    edit: ['编辑', 'Edit'], remove: ['删除', 'Remove'], confirm: ['删除这条一言或接口？', 'Remove this quote or API?'],
    enable: ['请至少启用一项。', 'Enable at least one entry.'],
    endpoint: ['请填写不含账号密码的 HTTPS 地址。', 'Enter an HTTPS URL without credentials.'],
    home: ['请填写不含账号密码的 HTTP 或 HTTPS 主页地址。', 'Enter an HTTP or HTTPS homepage without credentials.'],
    duplicate: ['此接口已添加。', 'This API is already listed.'], missing: ['请输入正文。', 'Enter a quote.'],
    invalid: ['请输入有效的 HTTPS 地址。', 'Enter a valid HTTPS address.'], testing: ['正在测试…', 'Testing…'],
    failed: ['请求失败或未识别到句子。', 'Request failed or no quote found.'],
    all: ['全选', 'Select all'], invert: ['反选', 'Invert selection'],
    poetry: ['诗词分类（可多选，不选则不限）', 'Categories (select any or leave blank for all)'],
    categories: ['句子类型（不选则不限）', 'Categories (none selects all)'],
    names: ['动画 漫画 游戏 文学 原创 网络 其他 影视 诗词 网易云 哲学 抖机灵', 'Anime Comics Games Literature Original Web Other Film Poetry NetEase Philosophy Humor'],
    author: ['作者（多位用 | 分隔）', 'Authors (separate with |)'], tags: ['标签（逗号表示同时满足，| 表示任选）', 'Tags (comma for all, | for any)'],
    min: ['最少字数', 'Min characters'], max: ['最多字数', 'Max characters'], unlimited: ['不限', 'No limit'],
    strict: ['最多字数须大于最少字数，留空默认为 30。', 'Maximum must exceed minimum. Default maximum is 30.'],
    range: ['最多字数不能小于最少字数。', 'Maximum cannot be below minimum.'],
};

export const homeMessages = {
    zh: {
        historyError: '历史记录加载失败', unavailable: '一言加载失败', copy: '复制一言', copied: '已复制',
        save: '收藏一言', exists: '已在本地句子中', saved: '已添加到本地句子', recentError: '未能保存一言显示记录',
        stale: '收藏刷新失败，仍显示上次结果', read: '无法读取收藏夹', settings: '设置', expand: '展开主页',
        error: '无法读取扩展设置，请重新加载扩展。',
    },
    en: {
        historyError: 'Could not load history', unavailable: 'Quote unavailable', copy: 'Copy quote', copied: 'Copied',
        save: 'Save quote', exists: 'Already saved', saved: 'Saved as a local quote', recentError: 'Could not save quote history',
        stale: 'Refresh failed. Showing previous bookmarks.', read: 'Cannot load bookmarks', settings: 'Settings', expand: 'Expand home page',
        error: 'Unable to read settings. Reload the extension.',
    },
};

export const historyMessages = {
    zh: {
        recent: '最近', today: '今天', yesterday: '昨天',
        title: '历史记录', retry: '读取失败，点击重试', loading: '正在加载…', more: '加载更多', empty: '暂无历史记录',
        saveError: '设置保存失败', hide: '隐藏历史记录', show: '显示历史记录',
    },
    en: {
        recent: 'Recent', today: 'Today', yesterday: 'Yesterday',
        title: 'History', retry: 'Retry loading history', loading: 'Loading…', more: 'Load more', empty: 'No history',
        saveError: 'Could not save settings', hide: 'Hide history', show: 'Show history',
    },
};

export const bookmarkMessages = {
    zh: {
        remove: '删除收藏', removed: '已删除收藏', failed: '未能删除，请核对最新收藏',
        undoStep: '撤销上一步', undoBatch: '撤销上一批', undoFailed: '撤销中断，请检查收藏是否已变更。',
        unreachable: '无法访问', unnamed: '未命名', empty: '空文件夹', updated: '收藏已更新',
        incomplete: '操作未完成，请检查当前收藏夹。', undone: '已撤销', operationFailed: '操作失败，请重试。',
        name: '名称', url: '网址', location: '位置', cancel: '取消', save: '保存', invalid: '请输入有效网址',
        edit: '编辑', delete: '删除', add: '添加收藏', folder: '新建文件夹', sort: '按名称排序',
        groups: '重复组数 ', readError: '读取收藏失败', noUrls: '没有符合条件的网址', start: '开始检查',
        eligible: n => '待检查 ' + n + ' 个网址。', stop: '停止', review: ' · 待复核 ', stopped: ' · 已停止',
        checkError: '检查失败，请检查站点权限。', check: '检查链接',
        readOnly: '只读收藏', compare: '按完整网址在本机比对。检查不会自动删除收藏。',
    },
    en: {
        remove: 'Delete bookmark', removed: 'Bookmark deleted', failed: 'Could not delete. Check the latest bookmarks.',
        undoStep: 'Undo last step', undoBatch: 'Undo batch', undoFailed: 'Undo stopped. Check for bookmark changes.',
        unreachable: 'Unreachable', unnamed: 'Untitled', empty: 'Empty folder', updated: 'Bookmarks updated',
        incomplete: 'Operation incomplete. Check your bookmarks.', undone: 'Undone', operationFailed: 'Operation failed. Try again.',
        name: 'Name', url: 'URL', location: 'Location', cancel: 'Cancel', save: 'Save', invalid: 'Enter a valid URL',
        edit: 'Edit', delete: 'Delete', add: 'Add bookmark', folder: 'New folder', sort: 'Sort by name',
        groups: 'Duplicate groups ', readError: 'Could not read bookmarks', noUrls: 'No eligible URLs', start: 'Start checking',
        eligible: n => 'Eligible ' + n + ' URLs.', stop: 'Stop', review: ' · Review ', stopped: ' · Stopped',
        checkError: 'Check failed. Review site access.', check: 'Check links',
        readOnly: 'Read-only bookmark', compare: 'Compare complete URLs locally. The scan never deletes bookmarks automatically.',
    },
};

export const cacheMessages = {
    zh: {
        overflow: limit => '超过 ' + limit + ' 行，已丢弃',
        clear: '重置', clearing: '重置中…', removed: '已重置', failed: '重置失败，请重试',
        title: '图标缓存', details: '缓存明细 · 按刷新时间排列', states: '有效 / 失败暂存 / 待刷新',
        usage: '域名数 / 图标数据量', ttl: '刷新周期 / 失败重试', expiry: '下次刷新',
        hits: '会话命中 / 失败缓存命中 / 未命中', rate: '会话命中率', sizes: '请求尺寸', providers: '图标来源',
        valid: '有效', negative: '失败暂存', expired: '待刷新', unknown: '未记录',
    },
    en: {
        overflow: limit => 'Discarded over ' + limit + ' lines',
        clear: 'Reset', clearing: 'Resetting…', removed: 'Reset complete', failed: 'Reset failed. Try again.',
        title: 'Icon cache', details: 'Entries · earliest refresh first', states: 'Valid / negative / due',
        usage: 'Hosts / icon data', ttl: 'Refresh / failure retry', expiry: 'Next refresh',
        hits: 'Session hits / negative hits / misses', rate: 'Session hit rate', sizes: 'Requested sizes', providers: 'Icon providers',
        valid: 'Valid', negative: 'Negative', expired: 'Due', unknown: 'Unknown',
    },
};

export const messages = {
    zh: {
        'settings-title': '新标签页',
        labelLang: '语言 / Language',
        labelOpen: '在新标签页打开链接',
        labelQuote: '一言',
        labelHistory: '历史记录',
    },
    en: {
        'settings-title': 'New tab',
        labelLang: '语言 / Language',
        labelOpen: 'Open links in a new tab',
        labelQuote: 'Daily quote',
        labelHistory: 'History',
    },
};

export const quoteMessages = {
    zh: {
        apiOption: '+ 添加源',
        customOption: '+ 添加句子',
        labelSourceTitle: '标题（可选）',
        labelEndpoint: '接口地址',
        labelHome: '主页（可选，用于获取图标）',
        apiHint: '支持 HTTPS 纯文本或 JSON（hitokoto、text、content）。',
        labelText: '正文',
        labelAuthor: '出处（可选）',
        applyQuote: '保存',
        cancelQuote: '取消',
    },
    en: {
        apiOption: '+ Add API',
        customOption: '+ Add quote',
        labelSourceTitle: 'Title (optional)',
        labelEndpoint: 'Endpoint URL',
        labelHome: 'Homepage (optional, used for the icon)',
        apiHint: 'HTTPS text or JSON with hitokoto, text or content.',
        labelText: 'Quote',
        labelAuthor: 'Source (optional)',
        applyQuote: 'Save',
        cancelQuote: 'Cancel',
    },
};
