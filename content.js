// content.js - 划词翻译功能

let currentTooltip = null;
let isAutoTranslateEnabled = false; // 用于存储自动翻译开关的状态
// 加载自动翻译开关状态
chrome.storage.sync.get('isAutoTranslateEnabled', (result) => {
    isAutoTranslateEnabled = !!result.isAutoTranslateEnabled;
});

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
    icon.style.cssText = `
        width: 32px;
        height: 32px;
        background: #4a90e2;
        color: white;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 16px;
        font-weight: bold;
        cursor: pointer;
        box-shadow: 0 4px 12px rgba(0,0,0,0.3);
        user-select: none;
        transition: transform 0.2s ease;
    `;
    icon.onmouseover = () => { icon.style.transform = 'scale(1.1)'; };
    icon.onmouseout = () => { icon.style.transform = 'scale(1.0)'; };
    tooltip.appendChild(icon);

    // 翻译面板 (默认隐藏)
    const panel = document.createElement('div');
    panel.id = 'etranslate-panel';
    panel.style.cssText = `
        display: none; /* 默认隐藏 */
        position: absolute;
        bottom: 40px; /* 定位在图标上方 */
        left: 50%;
        transform: translateX(-50%);
        width: 500px; /* 增加默认宽度以显示更多内容 */
        max-width: 90vw;
        min-width: 300px; /* 设置最小宽度 */
        min-height: 200px; /* 设置最小高度 */
        background: #333;
        color: white;
        padding: 12px;
        border-radius: 6px;
        box-shadow: 0 6px 16px rgba(0,0,0,0.35);
        text-align: left;
        resize: both; /* 允许用户调整大小 */
        overflow: auto; /* 确保内容在调整大小时正确显示 */
    `;

    // --- 面板内部内容 ---
    const title = document.createElement('div');
    title.textContent = '划词翻译';
    title.style.cssText = 'font-weight: 600; margin-bottom: 8px;';

    // 折叠的原文区域
    const details = document.createElement('details');
    details.style.cssText = 'margin-bottom: 10px;';
    const summary = document.createElement('summary');
    summary.textContent = '显示原文';
    summary.style.cssText = 'cursor: pointer; color: #bbb; font-size: 13px;';
    const originalTextDiv = document.createElement('div');
    originalTextDiv.textContent = selectedText;
    originalTextDiv.style.cssText = 'color: #ddd; background: rgba(255,255,255,0.08); padding: 6px; border-radius: 4px; margin-top: 6px; max-height: 80px; overflow-y: auto;';
    details.appendChild(summary);
    details.appendChild(originalTextDiv);

    const resultBlock = document.createElement('div');
    resultBlock.style.cssText = 'min-height: 40px; max-height: 200px; overflow-y: auto; white-space: pre-wrap; line-height: 1.5; padding: 4px; background: rgba(255,255,255,0.05); border-radius: 4px; margin: 8px 0;';

    // 折叠的 think 区域（用于显示后台的内部 think/debug 信息），默认折叠
    const thinkDetails = document.createElement('details');
    thinkDetails.style.cssText = 'margin-top:6px;';
    const thinkSummary = document.createElement('summary');
    thinkSummary.textContent = '内部信息 (think)';
    thinkSummary.style.cssText = 'cursor: pointer; color: #bbb; font-size: 12px;';
    const thinkPre = document.createElement('pre');
    thinkPre.style.cssText = 'max-height:120px; overflow:auto; background:rgba(255,255,255,0.03); color:#ddd; padding:6px; border-radius:4px; margin-top:6px; white-space:pre-wrap;';
    thinkPre.textContent = '';
    thinkDetails.appendChild(thinkSummary);
    thinkDetails.appendChild(thinkPre);

    // 底部操作栏
    const actionBar = document.createElement('div');
    actionBar.style.cssText = 'display: flex; gap: 8px; align-items: center; margin-top: 10px; border-top: 1px solid #555; padding-top: 8px;';

    const statusSpan = document.createElement('span');
    statusSpan.style.cssText = 'flex: 1; font-size: 12px; color: #bbb;';

    // 自动翻译开关
    const autoTranslateLabel = document.createElement('label');
    autoTranslateLabel.style.cssText = 'display: flex; align-items: center; gap: 6px; font-size: 12px; color: #bbb; cursor: pointer;';
    const autoTranslateCheckbox = document.createElement('input');
    autoTranslateCheckbox.type = 'checkbox';
    autoTranslateCheckbox.checked = isAutoTranslateEnabled;
    autoTranslateLabel.appendChild(autoTranslateCheckbox);
    autoTranslateLabel.appendChild(document.createTextNode('自动翻译'));

    actionBar.appendChild(statusSpan);
    actionBar.appendChild(autoTranslateLabel);

    // 创建 think 操作按钮（复制 / 下载）并插入到 thinkDetails（在 thinkPre 之前）
    const thinkToolbar = document.createElement('div');
    thinkToolbar.style.cssText = 'display:flex; gap:6px; align-items:center; margin-bottom:6px;';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.textContent = '复制';
    copyBtn.dataset.etr = 'copy';
    copyBtn.style.cssText = 'padding:4px 8px; font-size:12px; border-radius:4px; background:#555; color:#fff; border:none; cursor:pointer;';
    copyBtn.disabled = true;

    const downloadBtn = document.createElement('button');
    downloadBtn.type = 'button';
    downloadBtn.textContent = '下载日志';
    downloadBtn.dataset.etr = 'download';
    downloadBtn.style.cssText = 'padding:4px 8px; font-size:12px; border-radius:4px; background:#666; color:#fff; border:none; cursor:pointer;';
    downloadBtn.disabled = true;

    thinkToolbar.appendChild(copyBtn);
    thinkToolbar.appendChild(downloadBtn);
    // insert toolbar before the pre element inside thinkDetails
    try { thinkDetails.insertBefore(thinkToolbar, thinkPre); } catch (e) { /* ignore if insert fails */ }
    // attach refs so startTranslation can enable/disable them
    try { thinkPre._copyBtn = copyBtn; thinkPre._downloadBtn = downloadBtn; } catch (e) { }

    panel.appendChild(title);
    panel.appendChild(details);
    panel.appendChild(resultBlock);
    panel.appendChild(thinkDetails);
    panel.appendChild(actionBar);
    tooltip.appendChild(panel);

    // 整体 tooltip 的样式
    tooltip.style.cssText = `
        position: absolute;
        z-index: 10000;
        pointer-events: auto;
    `;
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

        tooltip.style.left = left + 'px';
        tooltip.style.top = top + 'px';
    })();

    // --- 附加属性和事件 ---
    tooltip.icon = icon;
    tooltip.panel = panel;
    tooltip.statusSpan = statusSpan;
    tooltip.resultBlock = resultBlock;
    tooltip.autoTranslateCheckbox = autoTranslateCheckbox;

    currentTooltip = tooltip;

    // --- 展开/翻译逻辑 ---
    const expandAndTranslate = () => {
        if (tooltip.dataset.isExpanded === 'true') return;
        tooltip.dataset.isExpanded = 'true';

        // 显示面板并调整位置
        panel.style.display = 'block';
        icon.style.display = 'none'; // 隐藏图标，或者你可以保留它

        // 将 tooltip 重新定位，因为现在它变大了
        const panelRect = panel.getBoundingClientRect();
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const sx = window.scrollX || window.pageXOffset;
        const sy = window.scrollY || window.pageYOffset;
        const cursorX = position.pageX;
        const cursorY = position.pageY;

        // Determine vertical placement: prefer below if there's room, otherwise above; clamp to viewport
        const spaceAbove = cursorY - sy;
        const spaceBelow = vh - (cursorY - sy);
        let top;
        if (spaceBelow >= panelRect.height + 20) {
            // place below cursor
            top = cursorY + 15;
        } else if (spaceAbove >= panelRect.height + 20) {
            // place above
            top = cursorY - panelRect.height - 15;
        } else {
            // not enough space either side — choose the side with more room and clamp to viewport
            if (spaceBelow >= spaceAbove) {
                // place as low as possible within viewport
                top = sy + Math.max(10, vh - panelRect.height - 10);
            } else {
                top = sy + 10;
            }
        }

        // Horizontal placement: if cursor is on left third, show to the right; right third, show to the left; otherwise center
        // For better positioning, also consider the panel width
        let left;
        const leftThreshold = sx + vw * 0.33;
        const rightThreshold = sx + vw * 0.66;
        if (cursorX < leftThreshold) {
            // cursor on left, place panel to the right
            left = cursorX + 15;
        } else if (cursorX > rightThreshold) {
            // cursor on right, place panel to the left
            left = cursorX - panelRect.width - 15;
        } else {
            // cursor in middle, center the panel on cursor
            left = cursorX - panelRect.width / 2;
        }

        // Clamp horizontally within viewport
        const minLeft = sx + 10;
        const maxLeft = sx + vw - panelRect.width - 10;
        if (left < minLeft) left = minLeft;
        if (left > maxLeft) left = maxLeft;

        // If panel would still be too wide after clamping, adjust width
        if (left === minLeft && (left + panelRect.width) > (sx + vw - 10)) {
            panel.style.width = (sx + vw - left - 20) + 'px';
        }

        tooltip.style.left = left + 'px';
        tooltip.style.top = top + 'px';

        // 添加面板大小调整时的重新定位逻辑
        let resizeTimeout;
        const handleResize = () => {
            clearTimeout(resizeTimeout);
            resizeTimeout = setTimeout(() => {
                const newPanelRect = panel.getBoundingClientRect();
                const newVw = window.innerWidth;
                const newVh = window.innerHeight;
                const newSx = window.scrollX || window.pageXOffset;
                const newSy = window.scrollY || window.pageYOffset;

                // 重新计算水平位置
                let newLeft = parseFloat(tooltip.style.left);
                const newMinLeft = newSx + 10;
                const newMaxLeft = newSx + newVw - newPanelRect.width - 10;

                if (newLeft < newMinLeft) newLeft = newMinLeft;
                if (newLeft > newMaxLeft) newLeft = newMaxLeft;

                // 重新计算垂直位置
                let newTop = parseFloat(tooltip.style.top);
                const newMinTop = newSy + 10;
                const newMaxTop = newSy + newVh - newPanelRect.height - 10;

                if (newTop < newMinTop) newTop = newMinTop;
                if (newTop > newMaxTop) newTop = newMaxTop;

                tooltip.style.left = newLeft + 'px';
                tooltip.style.top = newTop + 'px';
            }, 100); // 延迟执行以避免频繁计算
        };

        // 监听面板大小变化
        const resizeObserver = new ResizeObserver(handleResize);
        resizeObserver.observe(panel);

        // 存储resizeObserver以便后续清理
        tooltip._resizeObserver = resizeObserver;

        // 开始翻译
        startTranslation(tooltip, { thinkPre, thinkDetails });
    };

    icon.onclick = expandAndTranslate;

    // 如果启用了自动翻译，则直接展开
    if (isExpanded) {
        expandAndTranslate();
    }

    // 监听开关变化并保存
    autoTranslateCheckbox.onchange = (e) => {
        isAutoTranslateEnabled = e.target.checked;
        chrome.storage.sync.set({ isAutoTranslateEnabled });
    };

    // copy handler
    copyBtn.addEventListener('click', async () => {
        const txt = (thinkPre && thinkPre.textContent) ? thinkPre.textContent : '';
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
function removeTooltip() {
    if (currentTooltip) {
        // 清理ResizeObserver
        if (currentTooltip._resizeObserver) {
            currentTooltip._resizeObserver.disconnect();
        }
        currentTooltip.remove();
        currentTooltip = null;
    }
}

// 调用翻译：使用 long-lived port 来接收流式增量消息
function translateText(text, onPartial) {
    return new Promise((resolve, reject) => {
        // read current settings so content-initiated translations use latest model/apiBaseUrl
        chrome.storage.sync.get(['model', 'apiEndpoint', 'targetLang', 'sourceLang'], (cfg) => {
            const port = chrome.runtime.connect({ name: 'translate' });
            let settled = false;

            const finalize = (handler) => {
                if (settled) return;
                settled = true;
                try { port.disconnect(); } catch (err) { console.warn('断开翻译端口时出错:', err); }
                handler();
            };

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

            port.onDisconnect.addListener(() => {
                if (settled) return;
                settled = true;
                const message = chrome.runtime.lastError ? chrome.runtime.lastError.message : '翻译连接已关闭';
                reject(new Error(message));
            });

            const payload = { text };
            if (cfg && cfg.model) payload.model = cfg.model;
            if (cfg && cfg.apiEndpoint) payload.apiEndpoint = cfg.apiEndpoint;
            if (cfg && cfg.targetLang) payload.targetLang = cfg.targetLang;
            if (cfg && cfg.sourceLang) payload.sourceLang = cfg.sourceLang;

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

    statusSpan.textContent = '正在连接...';
    resultBlock.textContent = '';

    try {
        const res = await translateText(selectedText, (cumulative, partial, think) => {
            resultBlock.textContent = cumulative || '';
            if (statusSpan.textContent === '正在连接...') {
                statusSpan.textContent = '接收数据中...';
            }
            if (typeof think === 'string' && thinkPre) {
                // append or replace think buffer; keep it small
                try {
                    thinkPre.textContent = think || '';
                    // enable/disable buttons based on content
                    try { if (thinkPre._copyBtn) thinkPre._copyBtn.disabled = !(think && think.trim().length > 0); } catch (e) { }
                    try { if (thinkPre._downloadBtn) thinkPre._downloadBtn.disabled = !(think && think.trim().length > 0); } catch (e) { }
                    // if think has content, keep details visible as collapsed by default
                    if (think && think.trim().length > 0 && thinkDetails && !thinkDetails.hasAttribute('open')) {
                        // do nothing to force user to expand manually; keep collapsed
                    }
                } catch (e) { /* ignore */ }
            }
        });

        const final = (res && typeof res === 'object') ? (res.final || '') : (res || '');
        const think = (res && typeof res === 'object') ? (res.think || '') : '';

        // Store think content on the tooltip for later inspection
        try { tooltip.dataset.think = think; } catch (e) { /* ignore if not allowed */ }
        // Show think in the collapsed pre if provided
        try {
            if (thinkPre) {
                thinkPre.textContent = think || '';
                try { if (thinkPre._copyBtn) thinkPre._copyBtn.disabled = !(think && think.trim().length > 0); } catch (e) { }
                try { if (thinkPre._downloadBtn) thinkPre._downloadBtn.disabled = !(think && think.trim().length > 0); } catch (e) { }
            }
        } catch (e) { }

        resultBlock.textContent = final || resultBlock.textContent || '无翻译内容';
        statusSpan.textContent = '翻译完成';
    } catch (error) {
        console.error('翻译过程错误:', error);
        resultBlock.textContent = '翻译失败: ' + (error?.message || String(error));
        statusSpan.textContent = '错误';
    } finally {
        tooltip.isTranslating = false;
    }
}

// 监听鼠标释放事件（划词结束）
document.addEventListener('mouseup', async function (event) {
    // 避免在 tooltip 内部选择或点击时触发新的 tooltip
    if (event.target && event.target.closest && event.target.closest('#etranslate-tooltip')) {
        return;
    }

    const selection = window.getSelection();
    const selectedText = selection.toString().trim();

    console.log('选中的文本:', selectedText);

    if (selectedText.length > 5 && selectedText.length < 5000) { // 增加长度限制
        // 根据开关状态决定是直接展开还是只显示图标
        createTooltip(selectedText, event, isAutoTranslateEnabled);
    } else {
        removeTooltip();
    }
});

document.addEventListener('mousedown', function (event) {
    if (!currentTooltip) return;
    if (!currentTooltip.contains(event.target)) {
        removeTooltip();
    }
});

// 监听键盘事件，按 ESC 键移除 tooltip
document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
        removeTooltip();
    }
});