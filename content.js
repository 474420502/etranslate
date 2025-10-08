// content.js - 划词翻译功能

let currentTooltip = null;

// 创建翻译结果显示的 tooltip
function createTooltip(selectedText, position) {
    removeTooltip();

    const tooltip = document.createElement('div');
    tooltip.id = 'etranslate-tooltip';
    tooltip.style.cssText = `
    position: absolute;
    background: #333;
    color: white;
    padding: 12px;
    border-radius: 6px;
    font-size: 14px;
    z-index: 10000;
    max-width: 320px;
    word-wrap: break-word;
    box-shadow: 0 6px 16px rgba(0,0,0,0.35);
    pointer-events: auto;
    line-height: 1.5;
  `;

    const title = document.createElement('div');
    title.textContent = '划词翻译';
    title.style.cssText = 'font-weight: 600; margin-bottom: 8px;';

    const selectedBlock = document.createElement('div');
    selectedBlock.textContent = selectedText;
    selectedBlock.style.cssText = 'color: #ddd; background: rgba(255,255,255,0.08); padding: 6px; border-radius: 4px; margin-bottom: 10px;';

    const actionBar = document.createElement('div');
    actionBar.style.cssText = 'display: flex; gap: 8px; align-items: center; margin-bottom: 8px;';

    const translateBtn = document.createElement('button');
    translateBtn.textContent = '翻译';
    translateBtn.style.cssText = `
      flex: none;
      padding: 6px 12px;
      border: none;
      border-radius: 4px;
      background: #4a90e2;
      color: #fff;
      cursor: pointer;
      font-size: 13px;
    `;

    const statusSpan = document.createElement('span');
    statusSpan.textContent = '';
    statusSpan.style.cssText = 'flex: 1; font-size: 12px; color: #bbb;';

    actionBar.appendChild(translateBtn);
    actionBar.appendChild(statusSpan);

    const resultBlock = document.createElement('div');
    resultBlock.textContent = '尚未翻译';
    resultBlock.style.cssText = 'min-height: 40px; white-space: pre-wrap;';

    tooltip.appendChild(title);
    tooltip.appendChild(selectedBlock);
    tooltip.appendChild(actionBar);
    tooltip.appendChild(resultBlock);

    document.body.appendChild(tooltip);

    const bodyRect = document.body.getBoundingClientRect();
    const tooltipRect = tooltip.getBoundingClientRect();
    let left = position.pageX + 12;
    let top = position.pageY + 12;
    if (left + tooltipRect.width > bodyRect.width) {
        left = Math.max(12, position.pageX - tooltipRect.width - 12);
    }
    if (top + tooltipRect.height > window.innerHeight + window.scrollY) {
        top = Math.max(window.scrollY + 12, position.pageY - tooltipRect.height - 12);
    }
    tooltip.style.left = left + 'px';
    tooltip.style.top = top + 'px';

    tooltip.translateButton = translateBtn;
    tooltip.statusSpan = statusSpan;
    tooltip.resultBlock = resultBlock;
    tooltip.selectedText = selectedText;

    currentTooltip = tooltip;
    return tooltip;
}

// 移除 tooltip
function removeTooltip() {
    if (currentTooltip) {
        currentTooltip.remove();
        currentTooltip = null;
    }
}

// 调用翻译：使用 long-lived port 来接收流式增量消息
function translateText(text, onPartial) {
    return new Promise((resolve, reject) => {
        // read current settings so content-initiated translations use latest model/apiBaseUrl
        chrome.storage.sync.get(['model', 'apiBaseUrl', 'targetLang', 'sourceLang'], (cfg) => {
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
                    try { onPartial(cumulative, msg.partial || ''); } catch (callbackErr) { console.warn('处理翻译增量时出错:', callbackErr); }
                }
                if (msg.done) {
                    finalize(() => resolve(msg.final || ''));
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
            if (cfg && cfg.apiBaseUrl) payload.apiBaseUrl = cfg.apiBaseUrl;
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
async function startTranslation(tooltip) {
    const translateButton = tooltip.translateButton;
    const statusSpan = tooltip.statusSpan;
    const resultBlock = tooltip.resultBlock;
    const selectedText = tooltip.selectedText;

    // 防止重复翻译
    if (tooltip.isTranslating) return;
    tooltip.isTranslating = true;

    if (translateButton) {
        translateButton.textContent = '翻译中...';
        translateButton.disabled = true;
        translateButton.style.cursor = 'default';
    }
    statusSpan.textContent = '正在连接...';
    resultBlock.textContent = '';

    try {
        const final = await translateText(selectedText, (cumulative) => {
            try { resultBlock.textContent = cumulative || ''; } catch (e) { /* ignore UI update errors */ }
            if (statusSpan.textContent === '正在连接...') statusSpan.textContent = '接收数据中...';
        });

        resultBlock.textContent = final || resultBlock.textContent || '无翻译内容';
        statusSpan.textContent = '翻译完成';
        if (translateButton) {
            translateButton.textContent = '再次翻译';
            translateButton.disabled = false;
            translateButton.style.cursor = 'pointer';
        }
    } catch (error) {
        console.error('翻译过程错误:', error);
        resultBlock.textContent = '翻译失败: ' + (error && error.message ? error.message : String(error));
        statusSpan.textContent = '错误';
        if (translateButton) {
            translateButton.textContent = '重新翻译';
            translateButton.disabled = false;
            translateButton.style.cursor = 'pointer';
        }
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

    if (selectedText.length > 0) {
        const tooltip = createTooltip(selectedText, event);

        // 立即开始翻译
        startTranslation(tooltip);

        // 按钮保留作为重新翻译触发器
        if (tooltip.translateButton) {
            tooltip.translateButton.onclick = () => startTranslation(tooltip);
        }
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