// translate.js - 提供翻译流式接口并导出 startTranslation/translateText
(function () {
    // bind storage and utils (they should be injected earlier)
    const storage = window.etr_storage || {};
    const utils = window.etr_utils || {};
    const fixed = window.etr_fixed || {};

    // safe references with fallbacks
    const fetchActiveSettingsCached = storage.fetchActiveSettingsCached || function (cb) { if (cb) cb({}); };

    const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj || {}, key);

    // Prefer centralized REASONING_MODEL_HINTS when available to avoid
    // duplicated lists across modules.
    const _etr = (typeof globalThis !== 'undefined' && globalThis.etr_constants) ? globalThis.etr_constants : null;
    const REASONING_MODEL_HINTS = (_etr && Array.isArray(_etr.REASONING_MODEL_HINTS)) ? _etr.REASONING_MODEL_HINTS : [
        'deepseek-r1',
        'deepseek-r0',
        'deepseek-reasoner',
        'o1',
        'o3',
        'o4',
        'reason',
        'think',
        'qwen3',
        'qwen2.5',
        'qwen-long',
        'qwen-plus',
        'claude-3.7-sonnet-thinking',
        'claude-3.7-haiku-thinking',
        'claude-3.6-sonnet-thinking',
        'gemini-1.5-pro-exp',
        'gemini-1.5-flash-thinking',
        'gemini-2.0-flash-thinking'
    ];

    const isReasoningModel = (modelName) => {
        if (!modelName) return false;
        const lowered = String(modelName).toLowerCase();
        return REASONING_MODEL_HINTS.some((hint) => lowered.includes(hint));
    };

    async function translateText(text, onPartial, onDebug, options = {}) {

        return new Promise((resolve, reject) => {
            fetchActiveSettingsCached((settings) => {
                let port = null;
                let settled = false;
                const debugCallback = typeof onDebug === 'function' ? onDebug : null;
                let latestCumulative = '';
                const createPort = () => {
                    try {
                        if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.connect === 'function') {
                            return chrome.runtime.connect({ name: 'translate' });
                        }
                    } catch (e) { }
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
                        if (msg.debug && debugCallback) {
                            try { debugCallback(msg.debug); } catch (err) { console.warn('处理调试信息失败:', err); }
                        }
                        if (msg.error) {
                            finalize(() => reject(new Error(msg.error)));
                            return;
                        }
                        if (msg.partial || msg.cumulative) {
                            const cumulative = msg.cumulative || msg.partial || '';
                            latestCumulative = cumulative;
                            if (msg.think !== undefined && msg.think !== null) {
                                // Received translation + thinking message
                            }
                            try { onPartial(cumulative, msg.partial || '', msg.think || null); } catch (callbackErr) { console.warn('处理翻译增量时出错:', callbackErr); }
                        }
                        if (msg.think !== undefined && msg.partial === undefined && msg.cumulative === undefined) {
                            // Received pure thinking message
                            try { onPartial(latestCumulative, '', msg.think); } catch (err) { console.warn('处理思考增量时出错:', err); }
                        }
                        if (msg.done) {
                            finalize(() => resolve({ final: msg.final || '', think: msg.think || '' }));
                        }
                    });
                } else {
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
                // pass through chat-mode if requested
                if (options && options.mode === 'chat') {
                    payload.mode = 'chat';
                    // allow caller to provide messages array (OpenAI chat format)
                    if (Array.isArray(options.messages)) payload.messages = options.messages;
                }
                const active = (settings && settings.active) ? settings.active : {};
                if (active.model) payload.model = active.model;
                if (active.apiEndpoint) payload.apiEndpoint = active.apiEndpoint;
                if (settings && settings.targetLang) payload.targetLang = settings.targetLang;
                if (settings && settings.sourceLang) payload.sourceLang = settings.sourceLang;
                if (settings && settings.serviceType) payload.serviceType = settings.serviceType;
                if (settings && settings.promptTemplate) payload.promptTemplate = settings.promptTemplate;
                if (active.apiKey) payload.apiKey = active.apiKey;
                if (active.requestTemplate) payload.requestTemplate = active.requestTemplate;
                if (active.extraHeaders) payload.extraHeaders = active.extraHeaders;
                const thinkingFlag = !!(active.enable_thinking || active.think || settings?.enable_thinking || settings?.think);
                // 移除模型名称检查，改为动态检测是否有think内容输出
                const finalThinkingFlag = thinkingFlag; // 只要用户启用了思考，就发送enable_thinking参数
                // User enabled thinking
                if (finalThinkingFlag) {
                    payload.enable_thinking = finalThinkingFlag;
                }
                const debugModeOverride = (options && options.debugMode !== undefined) ? !!options.debugMode : undefined;
                if (debugModeOverride !== undefined) {
                    payload.debugMode = debugModeOverride;
                } else if (settings && hasOwn(settings, 'debugMode')) {
                    payload.debugMode = !!settings.debugMode;
                }

                try {
                    port.postMessage(payload);
                } catch (err) {
                    finalize(() => reject(err instanceof Error ? err : new Error(String(err))));
                }
            });
        });
    }

    // startTranslation orchestration kept here so UI can call it
    async function startTranslation(tooltip, opts = {}) {

        const statusSpan = tooltip.statusSpan;
        const resultBlock = tooltip.resultBlock;
        const selectedText = tooltip.dataset.selectedText || '';
        const thinkPre = (opts && opts.thinkPre) ? opts.thinkPre : null;
        const thinkDetails = (opts && opts.thinkDetails) ? opts.thinkDetails : null;
        const retryButton = tooltip._retryButton || null;
        const debugPane = (opts && opts.debugPane) ? opts.debugPane : null;
        const debugEnabled = !!(opts && opts.debugEnabled);

        const updateThinkButtons = (think) => {
            if (!thinkPre) return;
            const hasThink = !!(think && think.trim().length > 0);
            try { if (thinkPre._copyBtn) thinkPre._copyBtn.disabled = !hasThink; } catch (e) { }
            try { if (thinkPre._downloadBtn) thinkPre._downloadBtn.disabled = !hasThink; } catch (e) { }
            try { if (thinkPre._updateCopyBtn) thinkPre._updateCopyBtn(); } catch (e) { }
        };

        if (tooltip.isTranslating) return;
        tooltip.isTranslating = true;

        try {
            if (debugPane && typeof debugPane.setDebugEnabled === 'function') {
                debugPane.setDebugEnabled(debugEnabled);
            }
            if (debugPane && typeof debugPane.resetDebug === 'function') {
                debugPane.resetDebug();
            }
        } catch (e) { console.warn('初始化调试面板失败:', e); }

        if (retryButton) {
            try {
                retryButton.disabled = true;
                retryButton.setAttribute('aria-busy', 'true');
            } catch (e) { }
        }

        if (!document.body.contains(tooltip)) {
            tooltip.isTranslating = false;
            if (retryButton) {
                try {
                    retryButton.disabled = false;
                    retryButton.removeAttribute('aria-busy');
                } catch (e) { }
            }
            return;
        }

        statusSpan.textContent = '正在连接...';
        resultBlock.textContent = '';

        let startTime = null;
        let totalChars = 0;
        const charsToTokens = (chars) => Math.max(1, Math.round(chars / 4));

        try {
            if (typeof tooltip._translateRetries !== 'number') tooltip._translateRetries = 0;

            // update infoRow from settings if present
            try {
                fetchActiveSettingsCached((settings) => {
                    try {
                        const modelName = (settings.active && settings.active.model) ? settings.active.model : '';
                        const target = settings.targetLang || '';
                        if (tooltip._infoRow) {
                            tooltip._infoRow.textContent = (modelName ? ('模型: ' + modelName) : '') + (modelName && target ? ' · ' : '') + (target ? ('翻译为: ' + target) : '');

                        }
                    } catch (e) { }
                });
            } catch (e) { }

            // Buffer and throttle partial updates to avoid excessive DOM writes / reflows.
            let partialBuffer = '';
            let rafScheduled = false;
            let lastStatsUpdate = 0;
            const STATS_UPDATE_MS = 150; // at most update stats every ~150ms
            let currentThinkText = '';
            let thinkPartialBuffer = '';
            let thinkRafScheduled = false;

            const scheduleUpdate = (updateFn, scheduledFlag) => {
                if (scheduledFlag.value) return;
                scheduledFlag.value = true;
                requestAnimationFrame(() => {
                    try {
                        if (document.body.contains(tooltip)) {
                            updateFn();
                        }
                    } catch (e) { /* ignore rendering errors */ }
                    scheduledFlag.value = false;
                });
            };

            const scheduleRender = () => scheduleUpdate(
                () => { resultBlock.textContent = partialBuffer || ''; },
                { value: rafScheduled }
            );

            const scheduleThinkRender = () => scheduleUpdate(
                () => {
                    if (thinkPre) {
                        // Setting thinkPre content
                        thinkPre.textContent = thinkPartialBuffer || '';
                    } else {
                        console.warn('[etranslate] thinkPre不存在，无法显示think内容');
                    }
                },
                { value: thinkRafScheduled }
            );

            // detect chat mode from tooltip dataset or opts
            const tooltipMode = (tooltip && tooltip.dataset && tooltip.dataset.mode) ? tooltip.dataset.mode : null;
            const translateOptions = { debugMode: debugEnabled };
            if (opts && opts.mode) translateOptions.mode = opts.mode;
            if (tooltipMode === 'chat') {
                translateOptions.mode = 'chat';
                // try to read messages from panel dataset if present
                try {
                    const raw = tooltip.dataset && tooltip.dataset.messages ? tooltip.dataset.messages : null;
                    if (raw) {
                        const parsed = JSON.parse(raw);
                        if (Array.isArray(parsed)) translateOptions.messages = parsed;
                    } else if (opts && opts.messages) {
                        translateOptions.messages = opts.messages;
                    }
                } catch (e) {
                    // ignore parse errors; fallback to opts
                    if (opts && opts.messages) translateOptions.messages = opts.messages;
                }
            }

            const res = await translateText(selectedText, (cumulative, partial, think) => {
                if (!document.body.contains(tooltip)) return;

                // Prefer cumulative when available; otherwise append partial.
                if (typeof cumulative === 'string' && cumulative.length >= 0) {
                    partialBuffer = cumulative;
                } else if (typeof partial === 'string') {
                    partialBuffer = partialBuffer ? partialBuffer : '';
                    // if partial is chunk, attempt to reflect it; but cumulative is preferred
                    partialBuffer = partial;
                }

                scheduleRender();

                if (typeof think === 'string') {
                    // Processing think content
                    currentThinkText = think;
                    thinkPartialBuffer = think || '';
                    scheduleThinkRender();
                }

                // Update lightweight stats at a limited frequency to avoid heavy computations each chunk
                try {
                    const now = Date.now();
                    const translationLength = (partialBuffer || '').length;
                    const thinkLength = currentThinkText.length;
                    const combinedLength = translationLength + thinkLength;
                    if (startTime === null) {
                        startTime = now;
                    }
                    totalChars = combinedLength;
                    if (now - lastStatsUpdate > STATS_UPDATE_MS) {
                        const elapsed = Math.max(0.001, (now - startTime) / 1000);
                        const charsPerSec = Math.round(totalChars / elapsed);
                        const estTokens = charsToTokens(totalChars);
                        const estTokensPerSec = Math.round(estTokens / Math.max(0.001, elapsed));
                        statusSpan.textContent = `接收中 · ${charsPerSec} 字/秒 · 约 ${estTokensPerSec} t/s`;
                        statusSpan.style.color = '#bbb';
                        lastStatsUpdate = now;
                    }
                } catch (e) { /* ignore */ }

                try { if (thinkPre && thinkPre._updateCopyBtn) thinkPre._updateCopyBtn(); } catch (e) { }
                if (statusSpan.textContent === '正在连接...') statusSpan.textContent = '接收数据中...';
                if (typeof think === 'string') {
                    try {
                        // already scheduled via RAF in streaming; ensure buttons and details state are updated
                        updateThinkButtons(think);
                        if (think && think.trim().length > 0 && thinkDetails && !thinkDetails.hasAttribute('open')) {
                            try { thinkDetails.setAttribute('open', ''); } catch (e) { }
                        }
                    } catch (e) { }
                }
            }, (debugInfo) => {
                if (!document.body.contains(tooltip)) return;
                if (debugPane && typeof debugPane.updateDebug === 'function') {
                    try { debugPane.updateDebug(debugInfo); } catch (e) { console.warn('更新调试信息失败:', e); }
                }
            }, translateOptions);

            if (!document.body.contains(tooltip)) return;

            const final = (res && typeof res === 'object') ? (res.final || '') : (res || '');
            const think = (res && typeof res === 'object') ? (res.think || '') : '';
            if (typeof think === 'string' && think) {
                currentThinkText = think;
                thinkPartialBuffer = think || '';
                // flush final think render immediately
                try {
                    if (document.body.contains(tooltip) && thinkPre) thinkPre.textContent = thinkPartialBuffer;
                } catch (e) { }
            }
            try { tooltip.dataset.think = think; } catch (e) { }
            updateThinkButtons(think);

            try { tooltip._translateRetries = 0; } catch (e) { }

            resultBlock.textContent = final || resultBlock.textContent || '无翻译内容';
            try { if (thinkPre && thinkPre._updateCopyBtn) thinkPre._updateCopyBtn(); } catch (e) { }
            try {
                const now = Date.now();
                const elapsed = Math.max(0.001, ((now - (startTime || now)) / 1000));
                const translationLength = (final || '').length;
                const thinkLength = (think || currentThinkText || '').length;
                const combinedChars = translationLength + thinkLength;
                const effectiveChars = combinedChars || totalChars;
                const charsPerSec = Math.round(effectiveChars / elapsed);
                const estTokens = charsToTokens(effectiveChars);
                const estTokensPerSec = Math.round(estTokens / elapsed);
                statusSpan.textContent = `完成 · ${charsPerSec} 字/秒 · 平均 ${estTokensPerSec} t/s (${estTokens} t)`;
                statusSpan.style.color = '#188038';
            } catch (e) {
                statusSpan.textContent = '翻译完成';
                statusSpan.style.color = '#188038';
            }

            // Persist last translation and maintain a short in-memory history so the UI can restore
            try {
                const last = { selectedText: selectedText || '', final: final || '', think: think || '', time: Date.now() };
                try { window.etr_lastTranslation = last; } catch (e) { /* ignore */ }
                try {
                    if (!Array.isArray(window.etr_translationHistory)) window.etr_translationHistory = [];
                    window.etr_translationHistory.unshift(last);
                    if (window.etr_translationHistory.length > 10) window.etr_translationHistory.length = 10;
                } catch (e) { /* ignore */ }
                // Persist to local storage so it survives reloads
                try {
                    const storage = window.etr_storage || {};
                    const storageSet = storage.storageSet || function (_area, _obj, cb) { cb && cb(); };
                    const storageSetFallback = (storage && storage.storageSetFallback) || function (_obj, cb) { cb && cb(); };
                    const toSave = Array.isArray(window.etr_translationHistory) ? window.etr_translationHistory.slice(0, 10) : [];
                    try { storageSet('local', { translationHistory: toSave }, () => { }); }
                    catch (err) { try { storageSetFallback({ translationHistory: toSave }, () => { }); } catch (ee) { } }
                } catch (e) { /* ignore */ }
            } catch (e) { /* ignore persistence errors */ }

        } catch (error) {
            if (!document.body.contains(tooltip)) return;
            console.error('翻译过程错误:', error);
            const msg = (error && error.message) ? error.message : String(error || '');
            const isTransient = /Extension context invalidated/i.test(msg) || /翻译连接已关闭/i.test(msg);
            if (isTransient && tooltip._translateRetries < 2) {
                tooltip._translateRetries = (tooltip._translateRetries || 0) + 1;
                statusSpan.textContent = '临时错误，正在重试... (' + tooltip._translateRetries + ')';
                setTimeout(() => {
                    try { startTranslation(tooltip, opts); } catch (e) { console.warn('重试启动失败:', e); }
                }, 600 * tooltip._translateRetries);
            } else {
                resultBlock.textContent = '翻译失败: ' + msg;
                statusSpan.textContent = '错误';
            }
        } finally {
            tooltip.isTranslating = false;
            if (retryButton) {
                try {
                    retryButton.disabled = false;
                    retryButton.removeAttribute('aria-busy');
                } catch (e) { }
            }
        }
    }

    // expose
    window.etr_translate = window.etr_translate || {};
    window.etr_translate.translateText = translateText;
    window.etr_translate.startTranslation = startTranslation;
})();
