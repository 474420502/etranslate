// content.js - 划词翻译功能

let currentIcon = null;
let currentPanel = null;
let isAutoTranslateEnabled = false; // 用于存储自动翻译开关的状态
let enableSelectionTooltip = true; // 新增：是否在选中时显示 tooltip（允许仅右键触发翻译）
let lastSelectionText = '';
let pointerDownInsideUI = false;
let currentIconMeta = null;

// --- 新增控制参数 (用户确认需求) ---
// 1) 选区稳定延迟: 避免无意快速划过触发
let STABLE_DELAY_MS = 160;
// 2) 最大翻译长度: 超出则不创建 tooltip / 不发起翻译
const MAX_TRANSLATE_LENGTH = (typeof globalThis !== 'undefined' && globalThis.etr_constants && typeof globalThis.etr_constants.MAX_TRANSLATE_LENGTH === 'number') ? globalThis.etr_constants.MAX_TRANSLATE_LENGTH : 25600;
// 3) 自动翻译速率限制: 每秒最多自动翻译次数
const MAX_AUTO_TRANSLATE_PER_SEC = (typeof globalThis !== 'undefined' && globalThis.etr_constants && typeof globalThis.etr_constants.MAX_AUTO_TRANSLATE_PER_SEC === 'number') ? globalThis.etr_constants.MAX_AUTO_TRANSLATE_PER_SEC : 1; // 用户指定

// 与上述控制相关的运行态变量
let selectionStableTimer = null;
let lastSelectionSnapshot = '';
let lastMouseupEventData = null; // 仅保存需要的坐标
let autoTranslateTimestamps = []; // 过去 1 秒内已执行的自动翻译时间戳

// 新增：鼠标容错变量
let lastMousedownPosition = null; // { x, y, time }
let lastMousedownTarget = null; // 记录 mousedown 的目标元素
const MIN_SELECTION_DISTANCE = (typeof globalThis !== 'undefined' && globalThis.etr_constants && typeof globalThis.etr_constants.MIN_SELECTION_DISTANCE === 'number') ? globalThis.etr_constants.MIN_SELECTION_DISTANCE : 5; // 最小选区移动距离（像素），避免误触
const MAX_SELECTION_TIME = (typeof globalThis !== 'undefined' && globalThis.etr_constants && typeof globalThis.etr_constants.MAX_SELECTION_TIME === 'number') ? globalThis.etr_constants.MAX_SELECTION_TIME : 2000; // 最大选区时间（毫秒），避免长时间拖拽

// reuse utilities loaded from utils.js
let { throttle, debounce, getViewportState, clampToViewport, isRectFullyVisible, getSelectionRect, resolveAnchorPoint, lastMouse } = window.etr_utils || {};
// If utils not available for some reason, provide minimal fallbacks and then rebind
if (!throttle || !debounce) {
    window.etr_utils = window.etr_utils || {};
    window.etr_utils.throttle = window.etr_utils.throttle || function (fn, t) { let inThrottle; return function (...a) { if (!inThrottle) { fn.apply(this, a); inThrottle = true; setTimeout(() => inThrottle = false, t); } }; };
    window.etr_utils.debounce = window.etr_utils.debounce || function (fn, t) { let to; return function (...a) { clearTimeout(to); to = setTimeout(() => fn.apply(this, a), t); }; };
    // re-read bindings (do NOT bind getSelectedText/isInteractiveElement here —
    // they are defined as local functions in this file to avoid duplicate
    // identifier errors when utils also provides them)
    ({ throttle, debounce, getViewportState, clampToViewport, isRectFullyVisible, getSelectionRect, resolveAnchorPoint, lastMouse } = window.etr_utils);
}

// storage helpers loaded from storage.js
let {
    storageGet,
    storageSet,
    storageGetFallback,
    storageSetFallback,
    fetchActiveSettings,
    fetchActiveSettingsCached,
    deriveSettingsFromStorage
} = window.etr_storage || {};

// create a minimal extensionAPI reference for storage change events
const extensionAPI = (() => {
    if (typeof chrome !== 'undefined' && chrome) return chrome;
    if (typeof browser !== 'undefined' && browser) return browser;
    return null;
})();

// bare fallback if storage module did not load: install wrappers onto window.etr_storage and rebind
if (!storageGet || !storageSet) {
    window.etr_storage = window.etr_storage || {};
    window.etr_storage.storageGet = window.etr_storage.storageGet || function (area, keys, cb) {
        try {
            if (typeof chrome !== 'undefined' && chrome && chrome.storage && chrome.storage.sync) {
                chrome.storage.sync.get(keys, (res) => cb(res || {}));
                return;
            }
        } catch (e) { }
        // best-effort fallback (use shared_storage if available)
        try {
            if (window.etr_shared_storage && typeof window.etr_shared_storage.storageGetFallback === 'function') {
                return window.etr_shared_storage.storageGetFallback(keys, cb);
            }
        } catch (e) { }
        if (window.etr_storage.storageGetFallback) return window.etr_storage.storageGetFallback(keys, cb);
        setTimeout(() => cb({}), 0);
    };
    window.etr_storage.storageSet = window.etr_storage.storageSet || function (area, obj, cb) {
        try {
            if (typeof chrome !== 'undefined' && chrome && chrome.storage && chrome.storage.sync) {
                chrome.storage.sync.set(obj, () => { if (typeof cb === 'function') cb(); });
                return;
            }
        } catch (e) { }
        try {
            if (window.etr_shared_storage && typeof window.etr_shared_storage.storageSetFallback === 'function') {
                return window.etr_shared_storage.storageSetFallback(obj, cb);
            }
        } catch (e) { }
        if (window.etr_storage.storageSetFallback) return window.etr_storage.storageSetFallback(obj, cb);
        if (typeof cb === 'function') setTimeout(cb, 0);
    };
    // rebind locals
    ({ storageGet, storageSet, storageGetFallback, storageSetFallback, fetchActiveSettings, fetchActiveSettingsCached, deriveSettingsFromStorage } = window.etr_storage);
}

// --- 辅助函数：获取选中文本 ---
function getSelectedText() {
    if (window.etr_utils && typeof window.etr_utils.getSelectedText === 'function') {
        return window.etr_utils.getSelectedText();
    }
    try { const s = window.getSelection(); return s ? s.toString().trim() : ''; } catch (e) { return ''; }
}

// --- 辅助函数：检查是否在交互元素上 ---
function isInteractiveElement(target) {
    if (window.etr_utils && typeof window.etr_utils.isInteractiveElement === 'function') {
        return window.etr_utils.isInteractiveElement(target);
    }
    if (!target || !target.closest) return false;
    // Allow pages to opt-in to enable translation on otherwise interactive elements
    // by adding the attribute `data-etr-allow-selection` on the element or any ancestor,
    // or by adding the class `etr-allow-selection`.
    try {
        if (target.closest('[data-etr-allow-selection], .etr-allow-selection')) {
            return false;
        }
    } catch (e) { /* ignore */ }

    const interactiveSelector = 'a, button, input, textarea, select, [contenteditable="true"], [role="button"], [onclick]';
    return !!target.closest(interactiveSelector);
}

// --- 加载持久化数据 ---
// 加载自动翻译开关状态及是否启用选中 tooltip
storageGet('sync', ['isAutoTranslateEnabled', 'enableSelectionTooltip', 'selectionDelay'], (result) => {
    try { isAutoTranslateEnabled = !!(result && result.isAutoTranslateEnabled); } catch (e) { /* ignore */ }
    try { if (result && typeof result.enableSelectionTooltip !== 'undefined') enableSelectionTooltip = !!result.enableSelectionTooltip; } catch (e) { }
    try { if (result && typeof result.selectionDelay === 'number' && result.selectionDelay >= 0 && result.selectionDelay <= 2000) STABLE_DELAY_MS = result.selectionDelay; } catch (e) { }
});

// panel size/position persistence moved to ui/tooltip.js

// Lazy injection: only tag header/navbar elements when first needed (on mouseup inside them),
// to avoid modifying page DOM unnecessarily on load.
const LAZY_INJECTION_SELECTORS = ['#masthead', '.site-header', '.navbar'];
function lazyInjectHeaderIfNeeded(target) {
    try {
        if (!target || !target.closest) return;
        const header = target.closest(LAZY_INJECTION_SELECTORS.join(','));
        if (header && header.setAttribute && !header.hasAttribute('data-etr-allow-selection')) {
            try { header.setAttribute('data-etr-allow-selection', '1'); } catch (e) { }
        }
    } catch (e) { /* ignore */ }
}

const storageChangeEvent = extensionAPI && extensionAPI.storage && extensionAPI.storage.onChanged;
if (storageChangeEvent && typeof storageChangeEvent.addListener === 'function') {
    storageChangeEvent.addListener((changes, area) => {
        if (!changes) return;
        try {
            // handle auto-translate toggle (check property presence to allow false)
            if (Object.prototype.hasOwnProperty.call(changes, 'isAutoTranslateEnabled')) {
                const newVal = !!changes.isAutoTranslateEnabled.newValue;
                try { isAutoTranslateEnabled = newVal; } catch (e) { }
                if (newVal && currentIcon && !currentPanel) {
                    try {
                        if (typeof currentIcon._handleClick === 'function') {
                            currentIcon._handleClick();
                        } else if (currentIcon.element && typeof currentIcon.element.click === 'function') {
                            currentIcon.element.click();
                        }
                    } catch (e) { console.warn('响应 isAutoTranslateEnabled 变化时出错:', e); }
                }
            }
            if (Object.prototype.hasOwnProperty.call(changes, 'enableSelectionTooltip')) {
                try { enableSelectionTooltip = !!changes.enableSelectionTooltip.newValue; } catch (e) { }
            }
            if (Object.prototype.hasOwnProperty.call(changes, 'selectionDelay')) {
                try { if (typeof changes.selectionDelay.newValue === 'number' && changes.selectionDelay.newValue >= 0 && changes.selectionDelay.newValue <= 2000) STABLE_DELAY_MS = changes.selectionDelay.newValue; } catch (e) { }
            }
        } catch (e) { /* ignore */ }
    });
}

const ICON_SIZE = (typeof globalThis !== 'undefined' && globalThis.etr_constants && typeof globalThis.etr_constants.ICON_SIZE === 'number') ? globalThis.etr_constants.ICON_SIZE : 32;
const ICON_MARGIN = (typeof globalThis !== 'undefined' && globalThis.etr_constants && typeof globalThis.etr_constants.ICON_MARGIN === 'number') ? globalThis.etr_constants.ICON_MARGIN : 8;

function dismissUI(options = {}) {
    const { clearSelection = false } = options || {};

    if (currentIcon) {
        try { currentIcon.destroy(); } catch (e) { }
        currentIcon = null;
    }

    const panelToRemove = currentPanel;
    currentPanel = null;
    try {
        if (panelToRemove && window.etr_ui && typeof window.etr_ui.removePanel === 'function') {
            window.etr_ui.removePanel({ clearSelection: false });
        } else if (panelToRemove && typeof panelToRemove.remove === 'function') {
            panelToRemove.remove();
        }
    } catch (e) { console.warn('removePanel delegate failed', e); }

    currentIconMeta = null;
    pointerDownInsideUI = false;

    if (clearSelection) {
        try {
            const s = window.getSelection();
            if (s && typeof s.removeAllRanges === 'function') s.removeAllRanges();
        } catch (e) { }
        lastSelectionText = '';
    }
}

function computeIconPlacement(position) {
    const anchor = resolveAnchorPoint ? resolveAnchorPoint(position || {}) : (position || { pageX: 0, pageY: 0 });
    const iconHalf = ICON_SIZE / 2;
    let left = (anchor.pageX || 0) - iconHalf;
    let top = (anchor.pageY || 0) - iconHalf;

    if (typeof getSelectionRect === 'function') {
        const selectionRect = getSelectionRect();
        if (selectionRect) {
            const iconRect = { left, top, right: left + ICON_SIZE, bottom: top + ICON_SIZE };
            const overlap = !(iconRect.right < selectionRect.left || iconRect.left > selectionRect.right || iconRect.bottom < selectionRect.top || iconRect.top > selectionRect.bottom);
            if (overlap) {
                const candidates = [
                    { left: selectionRect.right + ICON_MARGIN, top: selectionRect.top },
                    { left: selectionRect.left - ICON_SIZE - ICON_MARGIN, top: selectionRect.top },
                    { left: selectionRect.left, top: selectionRect.top - ICON_SIZE - ICON_MARGIN },
                    { left: selectionRect.left, top: selectionRect.bottom + ICON_MARGIN }
                ];
                let best = null;
                for (const candidate of candidates) {
                    const clamped = clampToViewport(candidate.left, candidate.top, ICON_SIZE, ICON_SIZE, ICON_MARGIN);
                    const adjustment = Math.abs(clamped.left - candidate.left) + Math.abs(clamped.top - candidate.top);
                    if (!best || adjustment < best.adjustment) {
                        best = { left: clamped.left, top: clamped.top, adjustment };
                        if (adjustment === 0) break;
                    }
                }
                if (best) {
                    left = best.left;
                    top = best.top;
                }
            }
        }
    }

    return clampToViewport(left, top, ICON_SIZE, ICON_SIZE, ICON_MARGIN);
}

function openTooltip(selectedText, position, options = {}) {
    if (!selectedText || typeof selectedText !== 'string') return null;
    if (!window.etr_ui) return null;

    const { expandIcon = true, restoreOnly = false } = options || {};
    const createFn = (window.etr_ui && typeof window.etr_ui.createTooltip === 'function')
        ? window.etr_ui.createTooltip
        : (window.etr_ui && typeof window.etr_ui.createPanel === 'function')
            ? window.etr_ui.createPanel
            : null;

    if (typeof createFn !== 'function') {
        console.warn('Tooltip UI module not available.');
        return null;
    }

    let anchor = position;
    if (!anchor || typeof anchor.pageX !== 'number' || typeof anchor.pageY !== 'number') {
        if (currentIconMeta && currentIconMeta.anchor) {
            anchor = { ...currentIconMeta.anchor };
        } else if (typeof getSelectionRect === 'function') {
            const rect = getSelectionRect();
            if (rect) {
                anchor = { pageX: rect.left + rect.width / 2, pageY: rect.top };
            }
        }
    }

    const panel = createFn(selectedText, anchor, {
        onClose: () => dismissUI({ clearSelection: false }),
        restoreOnly: !!restoreOnly,
        preferAnchor: !!options.preferAnchor
    });

    if (!panel) {
        return null;
    }

    currentPanel = panel;

    if (expandIcon && currentIcon && typeof currentIcon.setExpanded === 'function') {
        currentIcon.setExpanded(true);
    }

    try { ensureUIVisible(); } catch (e) { }

    return panel;
}

function showIcon(selectedText, position, { autoExpand } = {}) {
    dismissUI({ clearSelection: false });

    if (!window.etr_ui_icon || typeof window.etr_ui_icon.createIcon !== 'function') {
        console.warn('etr_ui_icon module not available.');
        return;
    }

    currentIcon = window.etr_ui_icon.createIcon({ expanded: false });
    const iconElement = currentIcon && currentIcon.element;
    if (!iconElement) {
        currentIcon = null;
        return;
    }

    try { document.body.appendChild(iconElement); } catch (e) { }

    const placement = computeIconPlacement(position || {});
    if (currentIcon && typeof currentIcon.setPosition === 'function') {
        currentIcon.setPosition(placement.left, placement.top);
    }
    currentIconMeta = { placement, anchor: position ? { ...position } : null, selectedText };

    // Remember last selection so the context-menu "show tooltip" can recreate it
    try {
        lastSelectionText = typeof selectedText === 'string' ? selectedText.trim() : String(selectedText || '');
    } catch (e) {
        lastSelectionText = '';
    }

    const handleIconClick = () => {
        if (currentPanel) return;
        const panel = openTooltip(selectedText, position, { expandIcon: true, preferAnchor: true });
        if (!panel && currentIcon && typeof currentIcon.setExpanded === 'function') {
            currentIcon.setExpanded(false);
        } else if (panel && currentIcon) {
            try { currentIcon.destroy(); } catch (e) { }
            currentIcon = null;
            currentIconMeta = null;
        }
    };

    currentIcon.setClickHandler(handleIconClick);
    currentIcon._handleClick = handleIconClick;

    const shouldAutoExpand = autoExpand !== undefined ? autoExpand : isAutoTranslateEnabled;
    if (shouldAutoExpand) {
        try { handleIconClick(); } catch (e) { console.warn('auto expand failed', e); }
    }
}

function createTooltip(selectedText, position, options = {}) {
    if (!selectedText || typeof selectedText !== 'string') return null;

    // Back-compat: allow boolean as third arg for forceExpand
    let opts = {};
    if (typeof options === 'boolean') {
        opts.forceExpand = options;
    } else if (options && typeof options === 'object') {
        opts = { ...options };
    }

    let anchor = position;
    if (!anchor || typeof anchor.pageX !== 'number' || typeof anchor.pageY !== 'number') {
        if (currentIconMeta && currentIconMeta.anchor) {
            anchor = { ...currentIconMeta.anchor };
        } else if (typeof getSelectionRect === 'function') {
            const rect = getSelectionRect();
            if (rect) {
                anchor = { pageX: rect.left + rect.width / 2, pageY: rect.top };
            }
        }
    }
    if (!anchor) {
        const { sx, sy, width, height } = typeof getViewportState === 'function' ? getViewportState() : { sx: window.scrollX || 0, sy: window.scrollY || 0, width: window.innerWidth || 0, height: window.innerHeight || 0 };
        anchor = { pageX: sx + (width || window.innerWidth || 0) / 2, pageY: sy + (height || window.innerHeight || 0) / 3 };
    }

    // If restore-only, open panel directly without icon animation and without triggering translation
    if (opts.restoreOnly) {
        if (!window.etr_ui || typeof window.etr_ui.createTooltip !== 'function') return null;
        const panel = window.etr_ui.createTooltip(selectedText, anchor, { restoreOnly: true, preferAnchor: true, onClose: () => dismissUI({ clearSelection: false }) });
        if (panel) {
            currentPanel = panel;
            if (currentIcon) { try { currentIcon.destroy(); } catch (e) { } currentIcon = null; currentIconMeta = null; }
            try { ensureUIVisible(); } catch (e) { }
        }
        return currentPanel;
    }

    const forceExpand = !!opts.forceExpand;
    showIcon(selectedText, anchor, { autoExpand: forceExpand });
    ensureUIVisible();
    return currentPanel;
}

// 调用翻译：使用 long-lived port 来接收流式增量消息
function translateText(text, onPartial) {
    try {
        if (window.etr_translate && typeof window.etr_translate.translateText === 'function') {
            return window.etr_translate.translateText(text, onPartial);
        }
    } catch (e) { console.warn('translateText delegate failed', e); }
    return Promise.reject(new Error('translateText implementation missing'));
}

// 启动一次翻译（可由创建 tooltip 后立刻调用，或由按钮触发）
async function startTranslation(tooltip, opts = {}) {
    console.log('[etranslate] content.js startTranslation被调用');
    try {
        if (window.etr_translate && typeof window.etr_translate.startTranslation === 'function') {
            return window.etr_translate.startTranslation(tooltip, opts);
        }
    } catch (e) { console.warn('startTranslation delegate failed', e); }
    console.warn('startTranslation implementation missing');
}

// 监听鼠标释放事件（划词结束）
document.addEventListener('mouseup', async function (event) {
    const startedInsideUI = pointerDownInsideUI;
    pointerDownInsideUI = false;

    if (startedInsideUI) {
        return;
    }

    // 避免在 tooltip 内部选择或点击时触发新的 tooltip
    if (event.target && event.target.closest && (event.target.closest('#etranslate-icon') || event.target.closest('#etranslate-tooltip') || event.target.closest('#etranslate-panel'))) {
        return;
    }

    // 如果 mousedown 在交互元素上，不要触发扩展逻辑，以减少对日常操作的影响
    if (lastMousedownTarget && isInteractiveElement(lastMousedownTarget)) {
        return;
    }

    // 先读取选中文本（用于允许在某些交互元素上放行，例如导航中的 <a>）
    const selectedTextEarly = getSelectedText();
    const isSelectionCollapsedEarly = !window.getSelection() || window.getSelection().isCollapsed;
    const hasValidTextEarly = !isSelectionCollapsedEarly && selectedTextEarly.length >= 2 && /[\w\u4e00-\u9fff]/.test(selectedTextEarly);

    // Lazy inject header attribute if mouseup happened inside header/navbar area
    try { lazyInjectHeaderIfNeeded(event.target); } catch (e) { }

    // 如果鼠标释放发生在交互元素上（链接、按钮、输入框、可编辑区域），通常不要创建 tooltip。
    // 但对于 <a> 链接：如果用户确实做了有效的选区（hasValidTextEarly），我们放行以显示 tooltip，
    // 避免影响输入控件或可编辑区域的交互行为。
    if (isInteractiveElement(event.target)) {
        try {
            const anchor = event.target && event.target.closest ? event.target.closest('a') : null;
            const allowOnAnchorSelection = !!(anchor && hasValidTextEarly);
            if (!allowOnAnchorSelection) return;
        } catch (e) {
            return;
        }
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
        // NOTE: 不在此处直接根据时间放弃，因为用户可能长按后再松开并完成选区。
        // 时间检查将在后面与选区有效性一并判断，只有在超过时间且没有有效选区时才忽略。
    }

    // 新增：避免在 iframe 内触发
    try {
        if (window !== window.top) {
            return; // 在 iframe 内，不触发
        }
    } catch (e) { /* ignore */ }

    // 若之前已读取选中文本，复用它；否则再读取
    const selectedText = (typeof selectedTextEarly !== 'undefined') ? selectedTextEarly : getSelectedText();
    const isSelectionCollapsed = !window.getSelection() || window.getSelection().isCollapsed;

    const hasValidText = !isSelectionCollapsed && selectedText.length >= 2 && /[\w\u4e00-\u9fff]/.test(selectedText);

    // 新增：检查选区时间 - 仅当超过时间且没有有效选区时忽略该 mouseup
    if (lastMousedownPosition) {
        try {
            const duration = performance.now() - lastMousedownPosition.time;
            if (duration > MAX_SELECTION_TIME && !hasValidText) {
                // 长时间拖拽/按住但没有得到有效选区，忽略以避免误触
                dismissUI({ clearSelection: true });
                return;
            }
        } catch (e) { /* ignore timing errors */ }
    }

    if (!hasValidText) {
        dismissUI({ clearSelection: true });
        return;
    }

    // 长度限制
    if (selectedText.length > MAX_TRANSLATE_LENGTH) {
        // 超长直接不显示 tooltip（可改为轻提示）
        dismissUI({ clearSelection: false });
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
            if (cur !== lastSelectionSnapshot) {
                // If page cleared selection immediately (cur is empty) but we had a valid snapshot,
                // fall back to using the last snapshot and mouseup anchor so tooltip can still appear.
                if (!cur && lastSelectionSnapshot && lastMouseupEventData) {
                    try {
                        const allowAutoExpand = isAutoTranslateEnabled;
                        if (enableSelectionTooltip) {
                            showIcon(lastSelectionSnapshot, lastMouseupEventData, { autoExpand: allowAutoExpand });
                        }
                    } catch (e) { }
                }
                return; // otherwise give up
            }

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
            if (enableSelectionTooltip) {
                showIcon(selectedText, lastMouseupEventData, { autoExpand: allowAutoExpand });
            }
        } catch (e) { /* ignore */ }
    }, STABLE_DELAY_MS);
});

document.addEventListener('mousedown', function (event) {
    const iconHit = event.target && event.target.closest && event.target.closest('#etranslate-icon');
    const panelHit = event.target && event.target.closest && event.target.closest('#etranslate-panel');
    const tooltipHit = event.target && event.target.closest && event.target.closest('#etranslate-tooltip');
    pointerDownInsideUI = !!(iconHit || panelHit || tooltipHit);
    // 记录 mousedown 位置，用于容错检查
    lastMousedownPosition = { x: event.pageX, y: event.pageY, time: performance.now() };
    lastMousedownTarget = event.target; // 记录目标元素
    // If it's a right-click (button === 2), do not remove the tooltip or clear the selection,
    // so native context menu / copy will work as expected. Only remove on left-clicks outside the tooltip.
    if (event.button === 2) {
        return;
    }
    if (pointerDownInsideUI) {
        return;
    }
    // 如果 mousedown 在交互元素上，不要 dismissUI，以避免干扰输入框等元素的正常操作
    if (isInteractiveElement(event.target)) {
        return;
    }
    // Do not clear the user's selection when dismissing the tooltip on mousedown,
    // to avoid interfering with normal click/focus behavior on the page.
    dismissUI({ clearSelection: false });
});

// 监听键盘事件，按 ESC 键移除 tooltip
document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
        dismissUI({ clearSelection: true });
    }

    // 添加快捷键：Ctrl+Shift+T 触发翻译选中文本
    if (event.ctrlKey && event.shiftKey && event.key === 'T') {
        event.preventDefault();
        const selectedText = getSelectedText();
        if (selectedText && selectedText.length >= 2) {
            const anchor = lastMouse && typeof lastMouse.x === 'number' && typeof lastMouse.y === 'number'
                ? { pageX: lastMouse.x, pageY: lastMouse.y }
                : null;
            createTooltip(selectedText, anchor, true);
        }
    }
});

// 页面卸载时清理
window.addEventListener('beforeunload', () => {
    dismissUI({ clearSelection: false });
    if (selectionStableTimer) {
        clearTimeout(selectionStableTimer);
    }
});

const ensureUIVisible = debounce(() => {
    try {
        if (currentPanel && document.body.contains(currentPanel)) {
            const rect = currentPanel.getBoundingClientRect();
            const width = rect.width || currentPanel.offsetWidth || 360;
            const height = rect.height || currentPanel.offsetHeight || 240;
            const { sx, sy } = getViewportState();
            const left = rect.left + sx;
            const top = rect.top + sy;
            const clamped = clampToViewport(left, top, width, height, 12);
            if (clamped.left !== left || clamped.top !== top) {
                currentPanel.style.left = clamped.left + 'px';
                currentPanel.style.top = clamped.top + 'px';
            }
        }

        if (currentIcon && currentIcon.element && document.body.contains(currentIcon.element)) {
            const iconRect = currentIcon.element.getBoundingClientRect();
            const { sx, sy } = getViewportState();
            const iconLeft = iconRect.left + sx;
            const iconTop = iconRect.top + sy;
            const clampedIcon = clampToViewport(iconLeft, iconTop, ICON_SIZE, ICON_SIZE, ICON_MARGIN);
            if (clampedIcon.left !== iconLeft || clampedIcon.top !== iconTop) {
                if (typeof currentIcon.setPosition === 'function') {
                    currentIcon.setPosition(clampedIcon.left, clampedIcon.top);
                }
                if (currentIconMeta) currentIconMeta.placement = clampedIcon;
            }
        }
    } catch (err) { /* ignore */ }
}, 80);

window.addEventListener('resize', ensureUIVisible);
window.addEventListener('scroll', ensureUIVisible, true);
if (typeof chrome !== 'undefined' && chrome && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
        try {
            if (!msg || !msg.action) return;

            if (msg.action === 'etr_copy') {
                const type = msg.type || 'translation';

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
                    let txt = '';
                    if (currentPanel && currentPanel.resultBlock && currentPanel.resultBlock.textContent && currentPanel.resultBlock.textContent.trim().length > 0) {
                        txt = currentPanel.resultBlock.textContent;
                    } else {
                        const sel = window.getSelection();
                        txt = sel ? sel.toString() : '';
                    }
                    doCopy(txt).then((ok) => sendResponse({ ok })).catch(() => sendResponse({ ok: false }));
                    return true;
                }

                if (type === 'original') {
                    const sel = window.getSelection();
                    const txt = sel ? sel.toString() : '';
                    doCopy(txt).then((ok) => sendResponse({ ok })).catch(() => sendResponse({ ok: false }));
                    return true;
                }
                return;
            }

            if (msg.action === 'etr_translate_selection') {
                const rawText = typeof msg.text === 'string' ? msg.text : '';
                let text = rawText.trim();
                if (!text) {
                    text = getSelectedText();
                }
                if (!text) {
                    if (typeof sendResponse === 'function') {
                        sendResponse({ ok: false, error: 'empty-selection' });
                    }
                    return;
                }

                const anchor = lastMouse && typeof lastMouse.x === 'number' && typeof lastMouse.y === 'number'
                    ? { pageX: lastMouse.x, pageY: lastMouse.y }
                    : null;
                createTooltip(text, anchor, true);
                if (typeof sendResponse === 'function') {
                    sendResponse({ ok: true });
                }
                return;
            }

            if (msg.action === 'etr_show_tooltip') {
                if (currentPanel) {
                    // 如果已经有tooltip，确保它可见
                    ensureUIVisible();
                    if (typeof sendResponse === 'function') {
                        sendResponse({ ok: true });
                    }
                } else if (lastSelectionText) {
                    // 如果没有tooltip但有上次选中的文本，创建一个新的
                    const anchor = lastMouse && typeof lastMouse.x === 'number' && typeof lastMouse.y === 'number'
                        ? { pageX: lastMouse.x, pageY: lastMouse.y }
                        : null;
                    createTooltip(lastSelectionText, anchor, { restoreOnly: true });
                    if (typeof sendResponse === 'function') {
                        sendResponse({ ok: true });
                    }
                } else {
                    // 没有可显示的内容
                    if (typeof sendResponse === 'function') {
                        sendResponse({ ok: false, error: 'no-content' });
                    }
                }
                return;
            }
        } catch (e) {
            // ignore
        }
    });
}