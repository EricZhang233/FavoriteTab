export const bookmarkMessages = {
    zh: {
        remove: '删除收藏', removed: '已删除收藏', failed: '未能删除，请核对最新收藏',
        undoStep: '撤销上一步', undoBatch: '撤销上一批', undoFailed: '撤销中断，请检查收藏是否已变更。',
        unreachable: '无法访问',
        readOnly: '只读收藏', compare: '按完整网址在本机比对。检查不会自动删除收藏。',
    },
    en: {
        remove: 'Delete bookmark', removed: 'Bookmark deleted', failed: 'Could not delete. Check the latest bookmarks.',
        undoStep: 'Undo last step', undoBatch: 'Undo batch', undoFailed: 'Undo stopped. Check for bookmark changes.',
        unreachable: 'Unreachable',
        readOnly: 'Read-only bookmark', compare: 'Compare complete URLs locally. The scan never deletes bookmarks automatically.',
    },
};

export const cacheMessages = {
    zh: {
        overflow: limit => '超过 ' + limit + ' 行，已丢弃',
        clear: '重置', clearing: '重置中…', removed: '已重置', failed: '重置失败，请重试',
        title: '图标缓存', details: '缓存明细 · 按到期时间排列', states: '有效 / 失败暂存 / 已过期',
        usage: '域名数 / 图标数据量', ttl: '有效期 / 失败重试', expiry: '下次到期',
        hits: '会话命中 / 失败缓存命中 / 未命中', rate: '会话命中率', sizes: '请求尺寸', providers: '图标来源',
        valid: '有效', negative: '失败暂存', expired: '已过期', unknown: '未记录',
    },
    en: {
        overflow: limit => 'Discarded over ' + limit + ' lines',
        clear: 'Reset', clearing: 'Resetting…', removed: 'Reset complete', failed: 'Reset failed. Try again.',
        title: 'Icon cache', details: 'Entries · earliest expiry first', states: 'Valid / negative / expired',
        usage: 'Hosts / icon data', ttl: 'TTL / failure retry', expiry: 'Next expiry',
        hits: 'Session hits / negative hits / misses', rate: 'Session hit rate', sizes: 'Requested sizes', providers: 'Icon providers',
        valid: 'Valid', negative: 'Negative', expired: 'Expired', unknown: 'Unknown',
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
