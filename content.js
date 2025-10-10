// content.js - 划词翻译功能

let currentTooltip = null;
let isAutoTranslateEnabled = false; // 用于存储自动翻译开关的状态
let savedPanelSize = { width: 500, height: 480 }; // 面板默认尺寸，会被加载的尺寸覆盖
let savedPanelPos = null; // { left, top }
let lastSelectionText = '';
let pointerDownInsideTooltip = false;

// --- 新增控制参数 (用户确认需求) ---
// 1) 选区稳定延迟: 避免无意快速划过触发
const STABLE_DELAY_MS = 160;
// 2) 最大翻译长度: 超出则不创建 tooltip / 不发起翻译
const MAX_TRANSLATE_LENGTH = 25600;
// 3) 自动翻译速率限制: 每秒最多自动翻译次数
const MAX_AUTO_TRANSLATE_PER_SEC = 1; // 用户指定

// 与上述控制相关的运行态变量
let selectionStableTimer = null;
let lastSelectionSnapshot = '';
let lastMouseupEventData = null; // 仅保存需要的坐标
let autoTranslateTimestamps = []; // 过去 1 秒内已执行的自动翻译时间戳

// 新增：鼠标容错变量
let lastMousedownPosition = null; // { x, y, time }
const MIN_SELECTION_DISTANCE = 5; // 最小选区移动距离（像素），避免误触
const MAX_SELECTION_TIME = 2000; // 最大选区时间（毫秒），避免长时间拖拽

// --- 辅助函数：节流 ---
function throttle(func, limit) {
    let inThrottle;
    return function executedFunction(...args) {
        if (!inThrottle) {
            func.apply(this, args);
            inThrottle = true;
            setTimeout(() => inThrottle = false, limit);
        }
    };
}

// --- 辅助函数：防抖 ---
function debounce(func, wait) {
    let timeout;
    return function executedFunction(...args) {
        clearTimeout(timeout);
        timeout = setTimeout(() => {
            timeout = null;
            func.apply(this, args);
        }, wait);
    };
}

// 记录最近的鼠标位置 (可用于后续更智能的面板定位)
let lastMouse = { x: 0, y: 0, t: 0 };
document.addEventListener('mousemove', throttle((e) => {
    lastMouse.x = e.pageX;
    lastMouse.y = e.pageY;
    lastMouse.t = performance.now();
}, 50), { passive: true }); // 每50ms更新一次

const DEFAULT_SERVICE_TYPE = 'ollama';
const DEFAULT_SOURCE_LANG = 'zh';
const DEFAULT_TARGET_LANG = 'en';

const DEFAULT_OLLAMA_SETTINGS = {
    model: 'llama3:latest',
    apiEndpoint: 'http://localhost:11434',
    requestTemplate: '',
    extraHeaders: ''
};

const DEFAULT_OPENAI_SETTINGS = {
    model: 'gpt-4o-mini',
    apiEndpoint: 'https://api.openai.com/v1/chat/completions',
    apiKey: '',
    requestTemplate: '',
    extraHeaders: ''
};

const STORAGE_KEYS = [
    'serviceType',
    'sourceLang',
    'targetLang',
    'ollamaSettings',
    'openaiSettings',
    'model',
    'apiEndpoint',
    'apiKey',
    'requestTemplate',
    'extraHeaders'
];

const extensionAPI = (() => {
    if (typeof chrome !== 'undefined' && chrome) return chrome;
    if (typeof browser !== 'undefined' && browser) return browser;
    return null;
})();

function resolveStorageArea(preferred = 'sync') {
    if (!extensionAPI || !extensionAPI.storage) return null;
    if (preferred && extensionAPI.storage[preferred] && typeof extensionAPI.storage[preferred].get === 'function') {
        return extensionAPI.storage[preferred];
    }
    if (extensionAPI.storage.local && typeof extensionAPI.storage.local.get === 'function') {
        return extensionAPI.storage.local;
    }
    return null;
}

const deriveSettingsFromStorage = (raw = {}) => {
    const rawType = typeof raw.serviceType === 'string' ? raw.serviceType.toLowerCase() : DEFAULT_SERVICE_TYPE;
    const serviceType = (rawType === 'openai' || rawType === 'openapi') ? 'openai' : 'ollama';

    const storedOllama = (raw.ollamaSettings && typeof raw.ollamaSettings === 'object') ? raw.ollamaSettings : {};
    const storedOpenai = (raw.openaiSettings && typeof raw.openaiSettings === 'object') ? raw.openaiSettings : {};

    const ollama = Object.assign({}, DEFAULT_OLLAMA_SETTINGS, storedOllama);
    const openai = Object.assign({}, DEFAULT_OPENAI_SETTINGS, storedOpenai);

    if (raw.model) {
        if (serviceType === 'openai') {
            openai.model = raw.model;
        } else {
            ollama.model = raw.model;
        }
    }

    if (raw.apiEndpoint) {
        if (serviceType === 'openai') {
            openai.apiEndpoint = raw.apiEndpoint;
        } else {
            ollama.apiEndpoint = raw.apiEndpoint;
        }
    }

    if (raw.apiKey) {
        openai.apiKey = raw.apiKey;
    }

    if (raw.requestTemplate) {
        if (serviceType === 'openai') {
            openai.requestTemplate = raw.requestTemplate;
        } else {
            ollama.requestTemplate = raw.requestTemplate;
        }
    }

    if (raw.extraHeaders) {
        if (!openai.extraHeaders) {
            openai.extraHeaders = raw.extraHeaders;
        }
        if (serviceType === 'ollama' && !ollama.extraHeaders) {
            ollama.extraHeaders = raw.extraHeaders;
        }
    }

    const sourceLang = raw.sourceLang || DEFAULT_SOURCE_LANG;
    const targetLang = raw.targetLang || DEFAULT_TARGET_LANG;

    return {
        serviceType,
        sourceLang,
        targetLang,
        active: serviceType === 'openai' ? openai : ollama,
        ollama,
        openai
    };
};
// 安全的存储包装，支持 chrome.storage (sync/local) 并在非扩展环境回退到 localStorage
const STORAGE_PREFIX = 'etranslate:';
function storageGet(area, keys, callback) {
    const storageArea = resolveStorageArea(area);
    if (storageArea) {
        try {
            storageArea.get(keys, (res) => {
                const lastError = extensionAPI && extensionAPI.runtime && extensionAPI.runtime.lastError;
                if (lastError) {
                    console.warn('chrome.storage.' + (storageArea === extensionAPI.storage.local ? 'local' : area) + '.get 出错，回退到 localStorage:', lastError);
                    storageGetFallback(keys, callback);
                    return;
                }
                callback(res || {});
            });
            return;
        } catch (err) {
            console.warn('chrome.storage.' + (storageArea === extensionAPI.storage.local ? 'local' : area) + '.get 异常，回退到 localStorage:', err);
        }
    }

    storageGetFallback(keys, callback);
}

function storageSet(area, obj, callback) {
    const storageArea = resolveStorageArea(area);
    if (storageArea) {
        try {
            storageArea.set(obj, () => {
                const lastError = extensionAPI && extensionAPI.runtime && extensionAPI.runtime.lastError;
                if (lastError) {
                    console.warn('chrome.storage.' + (storageArea === extensionAPI.storage.local ? 'local' : area) + '.set 出错，回退到 localStorage:', lastError);
                    storageSetFallback(obj, callback);
                    return;
                }
                if (typeof callback === 'function') callback();
            });
            return;
        } catch (err) {
            console.warn('chrome.storage.' + (storageArea === extensionAPI.storage.local ? 'local' : area) + '.set 异常，回退到 localStorage:', err);
        }
    }

    storageSetFallback(obj, callback);
}

function storageGetFallback(keys, callback) {
    try {
        const result = {};
        if (typeof localStorage === 'undefined') {
            if (Array.isArray(keys)) {
                keys.forEach((key) => { result[key] = undefined; });
            } else if (typeof keys === 'object' && keys !== null) {
                Object.keys(keys).forEach((key) => { result[key] = keys[key]; });
            } else if (typeof keys === 'string') {
                result[keys] = undefined;
            }
            setTimeout(() => callback(result), 0);
            return;
        }

        const readKey = (key, defaultValue) => {
            try {
                const raw = localStorage.getItem(STORAGE_PREFIX + key);
                if (raw == null) return defaultValue;
                try { return JSON.parse(raw); } catch (e) { return raw; }
            } catch (err) {
                console.warn('localStorage 读取键失败:', key, err);
                return defaultValue;
            }
        };

        if (Array.isArray(keys)) {
            keys.forEach((key) => { result[key] = readKey(key, undefined); });
        } else if (typeof keys === 'string') {
            result[keys] = readKey(keys, undefined);
        } else if (keys && typeof keys === 'object') {
            Object.keys(keys).forEach((key) => { result[key] = readKey(key, keys[key]); });
        }

        setTimeout(() => callback(result), 0);
    } catch (err) {
        console.warn('localStorage 回退读取失败:', err);
        setTimeout(() => callback({}), 0);
    }
}

function storageSetFallback(obj, callback) {
    try {
        if (typeof localStorage !== 'undefined') {
            Object.keys(obj).forEach((key) => {
                try {
                    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(obj[key]));
                } catch (err) {
                    localStorage.setItem(STORAGE_PREFIX + key, String(obj[key]));
                }
            });
        }
    } catch (err) {
        console.warn('localStorage 回退写入失败:', err);
    } finally {
        if (typeof callback === 'function') setTimeout(callback, 0);
    }
}

const fetchActiveSettings = (callback) => {
    try {
        storageGet('sync', STORAGE_KEYS, (raw) => {
            try {
                callback(deriveSettingsFromStorage(raw || {}));
            } catch (innerErr) {
                console.warn('解析配置失败:', innerErr);
                callback(deriveSettingsFromStorage({}));
            }
        });
    } catch (err) {
        console.warn('读取配置失败:', err);
        callback(deriveSettingsFromStorage({}));
    }
};

// 缓存设置，避免频繁读取存储
let cachedSettings = null;
let settingsCacheTime = 0;
const SETTINGS_CACHE_DURATION = 5000; // 5秒缓存

const fetchActiveSettingsCached = (callback) => {
    const now = Date.now();
    if (cachedSettings && (now - settingsCacheTime) < SETTINGS_CACHE_DURATION) {
        callback(cachedSettings);
        return;
    }
    fetchActiveSettings((settings) => {
        cachedSettings = settings;
        settingsCacheTime = now;
        callback(settings);
    });
};

// --- 辅助函数：获取选中文本 ---
function getSelectedText() {
    try {
        const selection = window.getSelection();
        return selection ? selection.toString().trim() : '';
    } catch (e) {
        return '';
    }
}

// --- 辅助函数：检查是否在交互元素上 ---
function isInteractiveElement(target) {
    if (!target || !target.closest) return false;
    const interactiveSelector = 'a, button, input, textarea, select, [contenteditable="true"], [role="button"], [onclick]';
    return !!target.closest(interactiveSelector);
}

// --- 加载持久化数据 ---
// 加载自动翻译开关状态及用户调整过的面板尺寸/位置（使用安全包装）
storageGet('sync', ['isAutoTranslateEnabled', 'panelSize', 'panelPosition'], (result) => {
    try {
        isAutoTranslateEnabled = !!(result && result.isAutoTranslateEnabled);
    } catch (e) { /* ignore */ }
    try {
        if (result && result.panelSize && result.panelSize.width && result.panelSize.height) {
            savedPanelSize = result.panelSize;
        }
    } catch (e) { /* ignore */ }
    try {
        if (result && result.panelPosition && typeof result.panelPosition.left === 'number' && typeof result.panelPosition.top === 'number') {
            savedPanelPos = result.panelPosition;
        }
    } catch (e) { /* ignore */ }
});

// 使用防抖函数来保存面板尺寸，延迟500毫秒执行
const savePanelSizeDebounced = debounce((newSize) => {
    try {
        storageSet('sync', { panelSize: newSize }, () => {
            try {
                if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.lastError) {
                    console.warn('保存面板尺寸时出错:', chrome.runtime.lastError.message || chrome.runtime.lastError);
                }
            } catch (e) { /* ignore */ }
        });
    } catch (err) {
        console.warn('保存面板尺寸时出错 (sync):', err);
    }
}, 100);

// 保存面板位置（debounced）
const savePanelPosDebounced = debounce((pos) => {
    try {
        storageSet('sync', { panelPosition: pos });
    } catch (e) { /* ignore */ }
}, 200);

const storageChangeEvent = extensionAPI && extensionAPI.storage && extensionAPI.storage.onChanged;
if (storageChangeEvent && typeof storageChangeEvent.addListener === 'function') {
    storageChangeEvent.addListener((changes, area) => {
        if (!changes || !changes.isAutoTranslateEnabled) return;
        const newVal = !!changes.isAutoTranslateEnabled.newValue;
        isAutoTranslateEnabled = newVal;
        try {
            if (newVal && currentTooltip && currentTooltip.dataset.isExpanded !== 'true') {
                if (currentTooltip.icon && typeof currentTooltip.icon.click === 'function') {
                    currentTooltip.icon.click();
                } else if (currentTooltip.icon && typeof currentTooltip.icon.onclick === 'function') {
                    currentTooltip.icon.onclick();
                }
            }
        } catch (e) {
            console.warn('响应 isAutoTranslateEnabled 变化时出错:', e);
        }
    });
}

// 创建翻译结果显示的 tooltip
function createTooltip(selectedText, position, isExpanded = false) {
    removeTooltip(); // 移除任何已存在的 tooltip

    const tooltip = document.createElement('div');
    tooltip.id = 'etranslate-tooltip';
    tooltip.dataset.selectedText = selectedText; // 将选中文本存在 data 属性中

    // --- 核心UI元素 ---
    // 翻译图标 (一直显示)
    const icon = document.createElement('div');
    icon.id = 'etranslate-icon';
    icon.textContent = '译'; // 或者用 SVG 图标
    // 半透明图标，尽量不遮挡选中文本，同时保持可点击
    icon.style.cssText = `
        width: 32px;
        height: 32px;
        background: hsla(212, 72%, 59%, 0.5); /* 半透明背景 */
        color: rgba(255, 255, 255, 0.7);
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 16px;
        font-weight: bold;
        cursor: pointer;
        box-shadow: 0 4px 12px rgba(0,0,0,0.25);
        user-select: none;
        transition: transform 0.2s ease, opacity 0.15s ease;
        opacity: 0.95;
        border: 1px solid rgba(255,255,255,0.06);
    `;
    // ensure only the interactive children receive pointer events; container stays inert
    icon.style.pointerEvents = 'auto';
    icon.onmouseover = () => { icon.style.transform = 'scale(1.1)'; };
    icon.onmouseout = () => { icon.style.transform = 'scale(1.0)'; };
    tooltip.appendChild(icon);

    // 翻译面板 (默认隐藏)
    const panel = document.createElement('div');
    panel.id = 'etranslate-panel';
    // **修改点**: 将样式设置分开，并应用加载的尺寸
    panel.style.display = 'none'; /* 默认隐藏 */
    panel.style.position = 'absolute';
    panel.style.bottom = '40px'; /* 定位在图标上方 (展开前) */
    panel.style.left = '50%';
    panel.style.transform = 'translateX(-50%)';
    panel.style.width = `${savedPanelSize.width}px`; // 应用保存的宽度
    panel.style.height = `${savedPanelSize.height}px`; // 应用保存的高度
    panel.style.maxWidth = '90vw';
    panel.style.minWidth = '300px';
    panel.style.minHeight = '200px'; // 仍然保留最小尺寸限制
    panel.style.background = '#333';
    panel.style.color = 'white';
    panel.style.padding = '12px';
    panel.style.borderRadius = '6px';
    panel.style.boxShadow = '0 6px 16px rgba(0,0,0,0.35)';
    panel.style.textAlign = 'left';
    panel.style.resize = 'both'; // 允许用户调整大小
    panel.style.overflow = 'auto'; // 允许内部滚动，便于查看长翻译结果
    panel.style.flexDirection = 'column'; // **新增**: 垂直排列
    // panel should accept pointer events when visible
    panel.style.pointerEvents = 'auto';

    // --- 面板内部内容 ---
    // header row: title on left, info (model / target) on same line to save vertical space
    const headerRow = document.createElement('div');
    headerRow.style.cssText = 'display:flex; align-items:center; justify-content:space-between; gap:12px; margin-bottom:8px;';
    const title = document.createElement('div');
    title.textContent = '划词翻译';
    title.style.cssText = 'font-weight: 600; flex-shrink: 0;'; // prevent shrinking
    const infoRow = document.createElement('div');
    infoRow.textContent = '';
    infoRow.style.cssText = 'font-size:12px; color:#bbb; white-space:nowrap;';
    // expose to tooltip for startTranslation updates
    tooltip._infoRow = infoRow;
    headerRow.appendChild(title);
    headerRow.appendChild(infoRow);

    // 折叠的原文区域
    const details = document.createElement('details');
    details.style.cssText = 'margin-bottom: 10px; flex-shrink: 0;';
    const summary = document.createElement('summary');
    summary.textContent = '显示原文';
    summary.style.cssText = 'cursor: pointer; color: #bbb; font-size: 13px;';
    const originalTextDiv = document.createElement('div');
    originalTextDiv.textContent = selectedText;
    originalTextDiv.style.cssText = 'color: #ddd; background: rgba(255,255,255,0.08); padding: 6px; border-radius: 4px; margin-top: 6px; max-height: 80px; overflow-y: auto;';
    details.appendChild(summary);
    details.appendChild(originalTextDiv);

    const resultBlock = document.createElement('div');
    // **修改点**: 使用flex-grow让结果区域自动填充剩余空间
    resultBlock.style.cssText = 'flex-grow: 1; overflow-y: auto; white-space: pre-wrap; line-height: 1.5; padding: 4px; background: rgba(255,255,255,0.05); border-radius: 4px; margin: 8px 0;';

    // 折叠的 think 区域
    const thinkDetails = document.createElement('details');
    thinkDetails.style.cssText = 'margin-top:6px; flex-shrink: 0;';
    const thinkSummary = document.createElement('summary');
    thinkSummary.textContent = '内部信息 (think)';
    thinkSummary.style.cssText = 'cursor: pointer; color: #bbb; font-size: 12px;';
    const thinkPre = document.createElement('pre');
    thinkPre.style.cssText = 'max-height:120px; overflow:auto; background:rgba(255,255,255,0.03); color:#ddd; padding:6px; border-radius:4px; margin-top:6px; white-space:pre-wrap;';
    thinkPre.textContent = '';
    thinkDetails.appendChild(thinkSummary);
    thinkDetails.appendChild(thinkPre);

    // ... [thinkToolbar, copyBtn, downloadBtn 的代码保持不变] ...
    const thinkToolbar = document.createElement('div');
    thinkToolbar.style.cssText = 'display:flex; gap:6px; align-items:center; margin-bottom:6px;';
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button'; copyBtn.textContent = '复制'; copyBtn.dataset.etr = 'copy';
    copyBtn.style.cssText = 'padding:4px 8px; font-size:12px; border-radius:4px; background:#555; color:#fff; border:none; cursor:pointer;';
    copyBtn.disabled = true;
    const downloadBtn = document.createElement('button');
    downloadBtn.type = 'button'; downloadBtn.textContent = '下载日志'; downloadBtn.dataset.etr = 'download';
    downloadBtn.style.cssText = 'padding:4px 8px; font-size:12px; border-radius:4px; background:#666; color:#fff; border:none; cursor:pointer;';
    downloadBtn.disabled = true;
    thinkToolbar.appendChild(copyBtn); thinkToolbar.appendChild(downloadBtn);
    try { thinkDetails.insertBefore(thinkToolbar, thinkPre); } catch (e) { /* ignore */ }
    try { thinkPre._copyBtn = copyBtn; thinkPre._downloadBtn = downloadBtn; } catch (e) { }


    // 底部操作栏
    const actionBar = document.createElement('div');
    actionBar.style.cssText = 'display: flex; gap: 8px; align-items: center; margin-top: 10px; border-top: 1px solid #555; padding-top: 8px; flex-shrink: 0;';

    const statusSpan = document.createElement('span');
    statusSpan.style.cssText = 'flex: 1; font-size: 12px; color: #bbb;';

    const autoTranslateLabel = document.createElement('label');
    autoTranslateLabel.style.cssText = 'display: flex; align-items: center; gap: 6px; font-size: 12px; color: #bbb; cursor: pointer;';
    const autoTranslateCheckbox = document.createElement('input');
    autoTranslateCheckbox.type = 'checkbox';
    autoTranslateCheckbox.checked = isAutoTranslateEnabled;
    autoTranslateLabel.appendChild(autoTranslateCheckbox);
    autoTranslateLabel.appendChild(document.createTextNode('自动翻译'));

    actionBar.appendChild(statusSpan);
    actionBar.appendChild(autoTranslateLabel);

    panel.appendChild(headerRow);
    panel.appendChild(details);
    panel.appendChild(resultBlock);
    panel.appendChild(thinkDetails);
    panel.appendChild(actionBar);
    tooltip.appendChild(panel);

    // 整体 tooltip 的样式
    tooltip.style.cssText = `
        position: absolute;
        z-index: 10000;
        /* root 透明容器不拦截事件，内部子元素自行启用 */
        pointer-events: none;
    `;
    // 调整子元素 pointer-events
    icon.style.pointerEvents = 'auto';
    panel.style.pointerEvents = 'auto';
    document.body.appendChild(tooltip);

    // --- 初始图标定位（会做边界保护，防止图标超出视口） ---
    (function setIconPosition() {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const sx = window.scrollX || window.pageXOffset;
        const sy = window.scrollY || window.pageYOffset;
        const cursorX = position.pageX;
        const cursorY = position.pageY;

        // icon size ~32, keep margin
        const iconHalf = 16;
        let left = cursorX - iconHalf;
        let top = cursorY - iconHalf;

        // clamp within viewport + small padding
        const minLeft = sx + 8;
        const maxLeft = sx + vw - 40;
        const minTop = sy + 8;
        const maxTop = sy + vh - 40;

        if (left < minLeft) left = minLeft;
        if (left > maxLeft) left = maxLeft;
        if (top < minTop) top = minTop;
        if (top > maxTop) top = maxTop;

        // 如果当前页面存在选区，尽量避免把 icon 放在选区上方，尝试放到选区的右/左/上/下
        try {
            const sel = window.getSelection();
            if (sel && sel.rangeCount > 0) {
                const r = sel.getRangeAt(0);
                const cr = r.getBoundingClientRect();
                if (cr && (cr.width || cr.height)) {
                    const selRect = {
                        left: cr.left + sx,
                        top: cr.top + sy,
                        right: cr.right + sx,
                        bottom: cr.bottom + sy,
                        width: cr.width,
                        height: cr.height
                    };
                    const iconRect = { left, top, right: left + iconHalf * 2, bottom: top + iconHalf * 2 };
                    const overlap = !(iconRect.right < selRect.left || iconRect.left > selRect.right || iconRect.bottom < selRect.top || iconRect.top > selRect.bottom);
                    if (overlap) {
                        const gap = 8;
                        // 优先放在右侧
                        if (selRect.right + gap + iconHalf * 2 <= sx + vw - 10) {
                            left = selRect.right + gap;
                            top = Math.min(Math.max(selRect.top, sy + 8), sy + vh - iconHalf * 2 - 8);
                        }
                        // 否则左侧
                        else if (selRect.left - gap - iconHalf * 2 >= sx + 8) {
                            left = selRect.left - gap - iconHalf * 2;
                            top = Math.min(Math.max(selRect.top, sy + 8), sy + vh - iconHalf * 2 - 8);
                        }
                        // 否则上方
                        else if (selRect.top - gap - iconHalf * 2 >= sy + 8) {
                            top = selRect.top - gap - iconHalf * 2;
                            left = Math.min(Math.max(selRect.left, sx + 8), sx + vw - iconHalf * 2 - 8);
                        }
                        // 否则下方
                        else if (selRect.bottom + gap + iconHalf * 2 <= sy + vh - 8) {
                            top = selRect.bottom + gap;
                            left = Math.min(Math.max(selRect.left, sx + 8), sx + vw - iconHalf * 2 - 8);
                        }

                        // 最后再 clamp 一遍
                        left = Math.max(sx + 8, Math.min(left, sx + vw - iconHalf * 2 - 8));
                        top = Math.max(sy + 8, Math.min(top, sy + vh - iconHalf * 2 - 8));
                    }
                }
            }
        } catch (e) { /* ignore */ }

        tooltip.style.left = left + 'px';
        tooltip.style.top = top + 'px';
    })();

    // --- 附加属性和事件 ---
    tooltip.icon = icon;
    tooltip.panel = panel;
    tooltip.statusSpan = statusSpan;
    tooltip.resultBlock = resultBlock;
    tooltip.autoTranslateCheckbox = autoTranslateCheckbox;

    // expose headerRow for dragging
    tooltip._headerRow = headerRow;

    currentTooltip = tooltip;
    lastSelectionText = selectedText;

    // --- 展开/翻译逻辑 ---
    const expandAndTranslate = () => {
        if (tooltip.dataset.isExpanded === 'true') return;
        tooltip.dataset.isExpanded = 'true';

        // 显示面板并隐藏图标
        panel.style.display = 'flex'; // 改为flex
        icon.style.display = 'none';
        // panel 接收事件，父容器保持 pointer-events:none
        panel.style.pointerEvents = 'auto';
        icon.style.pointerEvents = 'none';

        // **修改点**: 移除旧的 transform 和 bottom 样式，以便精确定位
        panel.style.transform = 'none';
        panel.style.bottom = 'auto';
        panel.style.left = 'auto';

        // 重新定位面板，此逻辑仅在首次展开时运行
        const panelRect = panel.getBoundingClientRect(); // 获取应用了保存尺寸后的实际大小
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const sx = window.scrollX || window.pageXOffset;
        const sy = window.scrollY || window.pageYOffset;
        const cursorX = position.pageX;
        const cursorY = position.pageY;

        // 决定垂直位置
        let top;
        if (cursorY - sy + panelRect.height + 20 < vh) { // 检查下方是否有足够空间
            top = cursorY + 15;
        } else { // 否则放在上方
            top = cursorY - panelRect.height - 15;
        }
        // 确保不超出视口顶部和底部
        top = Math.max(sy + 10, Math.min(top, sy + vh - panelRect.height - 10));

        // 决定水平位置
        let left;
        if (cursorX - sx + panelRect.width + 20 < vw) { // 检查右侧是否有足够空间
            left = cursorX + 15;
        } else { // 否则放在左侧
            left = cursorX - panelRect.width - 15;
        }
        // 确保不超出视口左侧和右侧
        left = Math.max(sx + 10, Math.min(left, sx + vw - panelRect.width - 10));

        // 如果存在保存的位置，优先使用它（首次展开）
        if (savedPanelPos && typeof savedPanelPos.left === 'number' && typeof savedPanelPos.top === 'number') {
            tooltip.style.left = savedPanelPos.left + 'px';
            tooltip.style.top = savedPanelPos.top + 'px';
        } else {
            tooltip.style.left = left + 'px';
            tooltip.style.top = top + 'px';
        }


        // **修改点**: 重写 ResizeObserver 的回调函数
        const handleResize = (entries) => {
            if (!entries || !entries[0]) return;
            const newSize = entries[0].contentRect;
            // 更新全局变量，以便下次创建时使用
            savedPanelSize.width = newSize.width;
            savedPanelSize.height = newSize.height;
            // 使用防抖函数保存新尺寸，避免频繁写入
            savePanelSizeDebounced(savedPanelSize);

            // **核心**: 不再重新计算 left/top，让调整行为更自然
        };

        const resizeObserver = new ResizeObserver(handleResize);
        resizeObserver.observe(panel);
        tooltip._resizeObserver = resizeObserver; // 存储以便后续清理

        // --- 添加拖拽支持（通过 headerRow） ---
        let dragging = false;
        let dragStart = { x: 0, y: 0 };
        let startPos = { left: 0, top: 0 };

        const onPointerDown = (ev) => {
            try {
                if (ev.button && ev.button !== 0) return; // only left button
            } catch (e) { }
            dragging = true;
            dragStart = { x: ev.pageX, y: ev.pageY };
            const rect = tooltip.getBoundingClientRect();
            startPos = { left: rect.left + (window.scrollX || window.pageXOffset), top: rect.top + (window.scrollY || window.pageYOffset) };
            document.addEventListener('pointermove', onPointerMove, { passive: false });
            document.addEventListener('pointerup', onPointerUp, { passive: true });
            // prevent text selection while dragging
            ev.preventDefault();
        };

        const onPointerMove = (ev) => {
            if (!dragging) return;
            ev.preventDefault();
            const dx = ev.pageX - dragStart.x;
            const dy = ev.pageY - dragStart.y;
            let newLeft = startPos.left + dx;
            let newTop = startPos.top + dy;
            // clamp to viewport
            const vw2 = window.innerWidth;
            const vh2 = window.innerHeight;
            newLeft = Math.max(8 + (window.scrollX || window.pageXOffset), Math.min(newLeft, (window.scrollX || window.pageXOffset) + vw2 - 40));
            newTop = Math.max(8 + (window.scrollY || window.pageYOffset), Math.min(newTop, (window.scrollY || window.pageYOffset) + vh2 - 40));
            tooltip.style.left = newLeft + 'px';
            tooltip.style.top = newTop + 'px';
        };

        const onPointerUp = (ev) => {
            if (!dragging) return;
            dragging = false;
            document.removeEventListener('pointermove', onPointerMove);
            document.removeEventListener('pointerup', onPointerUp);
            // save position
            try {
                const rect = tooltip.getBoundingClientRect();
                const left = rect.left + (window.scrollX || window.pageXOffset);
                const top = rect.top + (window.scrollY || window.pageYOffset);
                savedPanelPos = { left, top };
                savePanelPosDebounced(savedPanelPos);
            } catch (e) { /* ignore */ }
        };

        try { headerRow.style.cursor = 'move'; headerRow.addEventListener('pointerdown', onPointerDown); tooltip._dragHandlers = { onPointerDown, onPointerMove, onPointerUp }; } catch (e) { /* ignore */ }

        // 开始翻译
        startTranslation(tooltip, { thinkPre, thinkDetails });
    };

    icon.onclick = expandAndTranslate;
    if (isExpanded) {
        expandAndTranslate();
    }
    autoTranslateCheckbox.onchange = (e) => {
        isAutoTranslateEnabled = e.target.checked;
        try {
            storageSet('sync', { isAutoTranslateEnabled });
        } catch (err) {
            storageSetFallback({ isAutoTranslateEnabled });
        }
    };

    // copy handler - prefer copying the visible translation (resultBlock) when present,
    // otherwise fallback to copying the internal 'think' text. Also expose a helper
    // on thinkPre so streaming code can update the button state.
    const updateCopyBtnState = () => {
        try {
            const hasResult = resultBlock && resultBlock.textContent && resultBlock.textContent.trim().length > 0;
            const hasThink = thinkPre && thinkPre.textContent && thinkPre.textContent.trim().length > 0;
            copyBtn.disabled = !(hasResult || hasThink);
        } catch (e) { /* ignore */ }
    };

    // attach helper for streaming code to call
    try { if (thinkPre) thinkPre._updateCopyBtn = updateCopyBtnState; } catch (e) { }

    copyBtn.addEventListener('click', async () => {
        let txt = '';
        try {
            if (resultBlock && resultBlock.textContent && resultBlock.textContent.trim().length > 0) {
                txt = resultBlock.textContent;
            } else if (thinkPre && thinkPre.textContent) {
                txt = thinkPre.textContent;
            }
        } catch (e) { txt = '' }

        if (!txt) return;
        try {
            if (navigator.clipboard && navigator.clipboard.writeText) {
                await navigator.clipboard.writeText(txt);
            } else {
                // fallback
                const ta = document.createElement('textarea');
                ta.value = txt;
                ta.style.position = 'fixed'; ta.style.left = '-9999px';
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                ta.remove();
            }
            statusSpan.textContent = '已复制到剪贴板';
            statusSpan.style.color = '#188038';
            setTimeout(() => { statusSpan.textContent = ''; statusSpan.style.color = '#bbb'; }, 1200);
        } catch (err) {
            statusSpan.textContent = '复制失败: ' + (err && err.message ? err.message : String(err));
            statusSpan.style.color = '#d93025';
            setTimeout(() => { statusSpan.textContent = ''; statusSpan.style.color = '#bbb'; }, 2000);
        }
    });

    // download handler
    downloadBtn.addEventListener('click', () => {
        const txt = (thinkPre && thinkPre.textContent) ? thinkPre.textContent : '';
        if (!txt) return;
        try {
            const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `etr-think-${Date.now()}.txt`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 2000);
            statusSpan.textContent = '已开始下载';
            statusSpan.style.color = '#188038';
            setTimeout(() => { statusSpan.textContent = ''; statusSpan.style.color = '#bbb'; }, 1200);
        } catch (err) {
            statusSpan.textContent = '下载失败: ' + (err && err.message ? err.message : String(err));
            statusSpan.style.color = '#d93025';
            setTimeout(() => { statusSpan.textContent = ''; statusSpan.style.color = '#bbb'; }, 2000);
        }
    });

    return tooltip;
}

// 移除 tooltip
function removeTooltip(options = {}) {
    const { clearSelection = false } = options;

    if (currentTooltip) {
        // 如果正在翻译，尝试中断（可选：断开端口）
        if (currentTooltip.isTranslating) {
            // 这里可以添加中断逻辑，但简单移除元素即可
            console.log('正在移除正在翻译的 tooltip');
        }
        // 清理ResizeObserver
        if (currentTooltip._resizeObserver) {
            currentTooltip._resizeObserver.disconnect();
        }
        // 清理拖拽事件
        try {
            if (currentTooltip._headerRow && currentTooltip._dragHandlers && currentTooltip._dragHandlers.onPointerDown) {
                currentTooltip._headerRow.removeEventListener('pointerdown', currentTooltip._dragHandlers.onPointerDown);
            }
        } catch (e) { /* ignore */ }
        currentTooltip.remove();
        currentTooltip = null;
    }

    pointerDownInsideTooltip = false;

    if (clearSelection) {
        try {
            const selection = window.getSelection();
            if (selection && typeof selection.removeAllRanges === 'function') {
                selection.removeAllRanges();
            }
        } catch (err) {
            console.warn('清除选择时出错:', err);
        }
        lastSelectionText = '';
    }
}

// 调用翻译：使用 long-lived port 来接收流式增量消息
function translateText(text, onPartial) {
    return new Promise((resolve, reject) => {
        // read current settings so content-initiated translations use latest model/apiBaseUrl
        fetchActiveSettingsCached((settings) => {
            // 安全地创建 long-lived port，如果 chrome.runtime 不可用则尝试 postMessage fallback
            let port = null;
            let settled = false;
            const createPort = () => {
                try {
                    if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.connect === 'function') {
                        return chrome.runtime.connect({ name: 'translate' });
                    }
                } catch (e) { /* ignore */ }
                return null;
            };
            port = createPort();

            const finalize = (handler) => {
                if (settled) return;
                settled = true;
                try { if (port && typeof port.disconnect === 'function') port.disconnect(); } catch (err) { console.warn('断开翻译端口时出错:', err); }
                handler();
            };

            if (port && port.onMessage && typeof port.onMessage.addListener === 'function') {
                port.onMessage.addListener((msg) => {
                    if (!msg) return;
                    if (msg.error) {
                        finalize(() => reject(new Error(msg.error)));
                        return;
                    }
                    if (msg.partial || msg.cumulative) {
                        const cumulative = msg.cumulative || msg.partial || '';
                        try { onPartial(cumulative, msg.partial || '', msg.think || null); } catch (callbackErr) { console.warn('处理翻译增量时出错:', callbackErr); }
                    }
                    if (msg.done) {
                        // resolve with both final visible text and any captured think buffer
                        finalize(() => resolve({ final: msg.final || '', think: msg.think || '' }));
                    }
                });
            } else {
                // runtime not available - fail fast
                finalize(() => reject(new Error('chrome.runtime unavailable')));
                return;
            }

            port.onDisconnect.addListener(() => {
                if (settled) return;
                settled = true;
                const message = chrome.runtime.lastError ? chrome.runtime.lastError.message : '翻译连接已关闭';
                reject(new Error(message));
            });

            const payload = { text };
            const active = settings.active || {};
            if (active.model) payload.model = active.model;
            if (active.apiEndpoint) payload.apiEndpoint = active.apiEndpoint;
            if (settings.targetLang) payload.targetLang = settings.targetLang;
            if (settings.sourceLang) payload.sourceLang = settings.sourceLang;
            if (settings.serviceType) payload.serviceType = settings.serviceType;
            if (active.apiKey) payload.apiKey = active.apiKey;
            if (active.requestTemplate) payload.requestTemplate = active.requestTemplate;
            if (active.extraHeaders) payload.extraHeaders = active.extraHeaders;

            try {
                port.postMessage(payload);
            } catch (err) {
                finalize(() => reject(err instanceof Error ? err : new Error(String(err))));
            }
        });
    });
}

// 启动一次翻译（可由创建 tooltip 后立刻调用，或由按钮触发）
async function startTranslation(tooltip, opts = {}) {
    const statusSpan = tooltip.statusSpan;
    const resultBlock = tooltip.resultBlock;
    const selectedText = tooltip.dataset.selectedText; // 从 data 属性获取
    const thinkPre = opts.thinkPre;
    const thinkDetails = opts.thinkDetails;

    if (tooltip.isTranslating) return;
    tooltip.isTranslating = true;

    // 检查 tooltip 是否仍存在
    if (!document.body.contains(tooltip)) {
        console.log('Tooltip 已移除，停止翻译');
        return;
    }

    statusSpan.textContent = '正在连接...';
    resultBlock.textContent = '';

    // throughput tracking
    let startTime = null;
    let lastUpdateTime = null;
    let totalChars = 0; // cumulative visible characters received
    const charsToTokens = (chars) => Math.max(1, Math.round(chars / 4)); // crude est: 4 chars ~= 1 token

    // read current model/target from storage and show in infoRow
    try {
        fetchActiveSettingsCached((settings) => {
            try {
                const modelName = (settings.active && settings.active.model) ? settings.active.model : '';
                const target = settings.targetLang || '';
                if (tooltip._infoRow) {
                    tooltip._infoRow.textContent = (modelName ? ('模型: ' + modelName) : '') + (modelName && target ? ' · ' : '') + (target ? ('翻译为: ' + target) : '');
                }
            } catch (e) { /* ignore */ }
        });
    } catch (e) { /* ignore */ }

    try {
        // ensure retry counter exists
        if (typeof tooltip._translateRetries !== 'number') tooltip._translateRetries = 0;

        const res = await translateText(selectedText, (cumulative, partial, think) => {
            // 再次检查 tooltip 是否仍存在
            if (!document.body.contains(tooltip)) return;
            resultBlock.textContent = cumulative || '';
            // throughput accounting
            try {
                const now = Date.now();
                if (startTime === null) {
                    startTime = now;
                    lastUpdateTime = now;
                    totalChars = (cumulative || '').length;
                } else {
                    // update totals
                    totalChars = (cumulative || '').length;
                }

                const elapsed = Math.max(0.001, (now - startTime) / 1000); // seconds
                const charsPerSec = Math.round(totalChars / elapsed);
                const estTokensPerSec = Math.round(charsToTokens(totalChars) / Math.max(0.001, elapsed));
                // show transient throughput in statusSpan
                statusSpan.textContent = `接收中 · ${charsPerSec} 字/秒 · 约 ${estTokensPerSec} t/s`;
                statusSpan.style.color = '#bbb';
                lastUpdateTime = now;
            } catch (e) { /* ignore throughput errors */ }
            // If available, update copy button state (prefer visible translation)
            try { if (thinkPre && thinkPre._updateCopyBtn) thinkPre._updateCopyBtn(); else updateCopyBtnState(); } catch (e) { }
            if (statusSpan.textContent === '正在连接...') {
                statusSpan.textContent = '接收数据中...';
            }
            if (typeof think === 'string' && thinkPre) {
                // append or replace think buffer; keep it small
                try {
                    const prev = thinkPre.textContent || '';
                    // if incoming think is longer than previous, replace; otherwise keep latest
                    thinkPre.textContent = think || '';
                    // enable/disable buttons based on content
                    try { if (thinkPre._copyBtn) thinkPre._copyBtn.disabled = !(think && think.trim().length > 0); } catch (e) { }
                    try { if (thinkPre._updateCopyBtn) thinkPre._updateCopyBtn(); } catch (e) { }
                    try { if (thinkPre._downloadBtn) thinkPre._downloadBtn.disabled = !(think && think.trim().length > 0); } catch (e) { }
                    // if think has content, keep details visible as collapsed by default
                    if (think && think.trim().length > 0 && thinkDetails && !thinkDetails.hasAttribute('open')) {
                        // make the think details visible so users can see internal info
                        try {
                            thinkDetails.setAttribute('open', '');
                        } catch (e) { }
                    }
                } catch (e) { /* ignore */ }
            }
        });

        // 检查 tooltip 是否仍存在
        if (!document.body.contains(tooltip)) return;

        const final = (res && typeof res === 'object') ? (res.final || '') : (res || '');
        const think = (res && typeof res === 'object') ? (res.think || '') : '';

        // Store think content on the tooltip for later inspection
        try { tooltip.dataset.think = think; } catch (e) { /* ignore if not allowed */ }
        // Show think in the collapsed pre if provided
        try {
            if (thinkPre) {
                thinkPre.textContent = think || '';
                try { if (thinkPre._copyBtn) thinkPre._copyBtn.disabled = !(think && think.trim().length > 0); } catch (e) { }
                try { if (thinkPre._updateCopyBtn) thinkPre._updateCopyBtn(); } catch (e) { }
                try { if (thinkPre._downloadBtn) thinkPre._downloadBtn.disabled = !(think && think.trim().length > 0); } catch (e) { }
            }
        } catch (e) { }

        // reset retry counter on success
        try { tooltip._translateRetries = 0; } catch (e) { /* ignore */ }

        resultBlock.textContent = final || resultBlock.textContent || '无翻译内容';
        try { if (thinkPre && thinkPre._updateCopyBtn) thinkPre._updateCopyBtn(); else updateCopyBtnState(); } catch (e) { }
        // final throughput summary
        try {
            const now = Date.now();
            const elapsed = Math.max(0.001, ((now - (startTime || now)) / 1000));
            const chars = totalChars || (final ? final.length : 0);
            const charsPerSec = Math.round(chars / elapsed);
            const estTokens = charsToTokens(chars);
            const estTokensPerSec = Math.round(estTokens / elapsed);
            statusSpan.textContent = `完成 · ${charsPerSec} 字/秒 · 平均 ${estTokensPerSec} t/s (${estTokens} t)`;
            statusSpan.style.color = '#188038';
        } catch (e) {
            statusSpan.textContent = '翻译完成';
            statusSpan.style.color = '#188038';
        }
    } catch (error) {
        // 检查 tooltip 是否仍存在
        if (!document.body.contains(tooltip)) return;
        console.error('翻译过程错误:', error);
        const msg = (error && error.message) ? error.message : String(error || '');

        // 自动重试一次或两次，以应对 service worker 被短暂终止（Extension context invalidated）等情况
        const isTransient = /Extension context invalidated/i.test(msg) || /翻译连接已关闭/i.test(msg);
        if (isTransient && tooltip._translateRetries < 2) {
            tooltip._translateRetries = (tooltip._translateRetries || 0) + 1;
            statusSpan.textContent = '临时错误，正在重试... (' + tooltip._translateRetries + ')';
            // small backoff before retry
            setTimeout(() => {
                try { startTranslation(tooltip, opts); } catch (e) { console.warn('重试启动失败:', e); }
            }, 600 * tooltip._translateRetries);
        } else {
            resultBlock.textContent = '翻译失败: ' + msg;
            statusSpan.textContent = '错误';
        }
    } finally {
        if (document.body.contains(tooltip)) {
            tooltip.isTranslating = false;
        }
    }
}

// 监听鼠标释放事件（划词结束）
document.addEventListener('mouseup', async function (event) {
    const startedInsideTooltip = pointerDownInsideTooltip;
    pointerDownInsideTooltip = false;

    if (startedInsideTooltip) {
        return;
    }

    // 避免在 tooltip 内部选择或点击时触发新的 tooltip
    if (event.target && event.target.closest && event.target.closest('#etranslate-tooltip')) {
        return;
    }

    // 如果鼠标释放发生在交互元素上（链接、按钮、输入框、可编辑区域），不要创建 tooltip
    if (isInteractiveElement(event.target)) {
        return;
    }

    // 新增：只处理左键释放
    if (event.button !== 0) {
        return;
    }

    // 新增：检查鼠标移动距离，避免误触
    if (lastMousedownPosition) {
        const dx = event.pageX - lastMousedownPosition.x;
        const dy = event.pageY - lastMousedownPosition.y;
        const distance = Math.sqrt(dx * dx + dy * dy);
        if (distance < MIN_SELECTION_DISTANCE) {
            return;
        }
        // 检查选区时间，避免长时间拖拽
        const duration = performance.now() - lastMousedownPosition.time;
        if (duration > MAX_SELECTION_TIME) {
            return;
        }
    }

    // 新增：避免在 iframe 内触发
    try {
        if (window !== window.top) {
            return; // 在 iframe 内，不触发
        }
    } catch (e) { /* ignore */ }

    const selectedText = getSelectedText();
    const isSelectionCollapsed = !window.getSelection() || window.getSelection().isCollapsed;

    const hasValidText = !isSelectionCollapsed && selectedText.length >= 2 && /[\w\u4e00-\u9fff]/.test(selectedText);

    if (!hasValidText) {
        removeTooltip({ clearSelection: true });
        return;
    }

    // 长度限制
    if (selectedText.length > MAX_TRANSLATE_LENGTH) {
        // 超长直接不显示 tooltip（可改为轻提示）
        removeTooltip({ clearSelection: false });
        return;
    }

    // 选区稳定延迟：等待 STABLE_DELAY_MS 内 selection 未变化
    clearTimeout(selectionStableTimer);
    lastSelectionSnapshot = selectedText;
    // 保存事件必要数据（避免闭包中引用被释放）
    lastMouseupEventData = { pageX: event.pageX, pageY: event.pageY };

    selectionStableTimer = setTimeout(() => {
        try {
            const cur = getSelectedText();
            if (cur !== lastSelectionSnapshot) return; // 选区已变，放弃

            // 自动翻译速率限制：仅针对自动展开逻辑
            let allowAutoExpand = isAutoTranslateEnabled;
            if (allowAutoExpand) {
                const now = Date.now();
                autoTranslateTimestamps = autoTranslateTimestamps.filter(ts => now - ts < 1000);
                if (autoTranslateTimestamps.length >= MAX_AUTO_TRANSLATE_PER_SEC) {
                    // 超出速率限制，降级为仅显示图标不自动展开
                    allowAutoExpand = false;
                } else {
                    autoTranslateTimestamps.push(now);
                }
            }
            createTooltip(selectedText, lastMouseupEventData, allowAutoExpand);
        } catch (e) { /* ignore */ }
    }, STABLE_DELAY_MS);
});

document.addEventListener('mousedown', function (event) {
    pointerDownInsideTooltip = !!(event.target && event.target.closest && event.target.closest('#etranslate-tooltip'));
    // 记录 mousedown 位置，用于容错检查
    lastMousedownPosition = { x: event.pageX, y: event.pageY, time: performance.now() };
    // If it's a right-click (button === 2), do not remove the tooltip or clear the selection,
    // so native context menu / copy will work as expected. Only remove on left-clicks outside the tooltip.
    if (event.button === 2) {
        return;
    }
    if (pointerDownInsideTooltip) {
        return;
    }
    // Do not clear the user's selection when dismissing the tooltip on mousedown,
    // to avoid interfering with normal click/focus behavior on the page.
    removeTooltip({ clearSelection: false });
});

// 监听键盘事件，按 ESC 键移除 tooltip
document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
        removeTooltip({ clearSelection: true });
    }
});

// 页面卸载时清理
window.addEventListener('beforeunload', () => {
    removeTooltip({ clearSelection: false });
    if (selectionStableTimer) {
        clearTimeout(selectionStableTimer);
    }
});
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    try {
        if (!msg || msg.action !== 'etr_copy') return;
        const type = msg.type || 'translation';

        // helper to copy text
        const doCopy = async (txt) => {
            if (!txt) return false;
            try {
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    await navigator.clipboard.writeText(txt);
                } else {
                    const ta = document.createElement('textarea');
                    ta.value = txt;
                    ta.style.position = 'fixed'; ta.style.left = '-9999px';
                    document.body.appendChild(ta);
                    ta.select();
                    document.execCommand('copy');
                    ta.remove();
                }
                return true;
            } catch (e) {
                return false;
            }
        };

        if (type === 'translation') {
            // prefer visible translation in tooltip, fall back to selection
            let txt = '';
            if (currentTooltip && currentTooltip.resultBlock && currentTooltip.resultBlock.textContent && currentTooltip.resultBlock.textContent.trim().length > 0) {
                txt = currentTooltip.resultBlock.textContent;
            } else {
                const sel = window.getSelection();
                txt = sel ? sel.toString() : '';
            }
            doCopy(txt).then((ok) => sendResponse({ ok })).catch(() => sendResponse({ ok: false }));
            return true; // indicate async
        }

        if (type === 'original') {
            const sel = window.getSelection();
            const txt = sel ? sel.toString() : '';
            doCopy(txt).then((ok) => sendResponse({ ok })).catch(() => sendResponse({ ok: false }));
            return true;
        }
    } catch (e) {
        // ignore
    }
});