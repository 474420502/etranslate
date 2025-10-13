// background.js - 后台脚本，处理 Ollama API 调用（支持流式转发）

import {
    resolveFetchUrl,
    buildPrompt,
    loadSettings,
    safePostMessage,
    handleStreamResponseByFormat,
    computeAdaptiveNumPredict,
    MIN_NUM_PREDICT
} from './fixed.js';

// Ensure constants.js is executed in the service worker global scope so that
// globalThis.etr_constants is available to module code. We fetch the file and
// execute it via Function. This is safe because we load our own extension file.
async function loadConstants() {
    try {
        const url = chrome.runtime.getURL('constants.js');
        const res = await fetch(url);
        if (!res.ok) {
            console.warn('无法获取 constants.js:', res.status);
            console.warn('[etranslate] constants.js fetch failed. Background will continue using local fallbacks. Check that constants.js is packaged and accessible.');
            return;
        }
        const txt = await res.text();
        // Execute in global scope
        try {
            console.info('[etranslate] constants.js fetched, executing in service worker global scope...');
            (new Function(txt))();
            console.info('[etranslate] constants.js executed.');
        } catch (execErr) {
            console.warn('[etranslate] 执行 constants.js 时出错:', execErr);
            // let caller handle absence of etr_constants via fallback, but provide a clear hint
            return;
        }
    } catch (e) {
        console.warn('加载 constants.js 失败:', e);
        console.warn('[etranslate] constants.js could not be loaded/executed in the background. Extension will fall back to local defaults.');
    }
}

// Load constants asynchronously (do not use top-level await to avoid
// Service Worker registration issues on some Chrome versions).
loadConstants().then(() => {
    // After attempting to load, validate that the shared constants were initialized.
    try {
        const has = (typeof globalThis !== 'undefined' && !!globalThis.etr_constants);
        if (!has) {
            console.warn('[etranslate] 注意: constants.js 未在 service worker 中初始化 globalThis.etr_constants。扩展将使用各处的本地回退值（如 {{text}} 占位符）。如果你遇到默认模板为空或为占位符，检查 constants.js 是否可访问并且没有语法错误。');
        } else {
            console.info('[etranslate] shared constants (etr_constants) available in background.');
        }
    } catch (checkErr) {
        console.warn('[etranslate] 在检查 constants 初始化时出错:', checkErr);
    }
}).catch((e) => {
    console.warn('加载 constants.js 失败（异步）:', e);
    console.warn('[etranslate] constants.js 异步加载失败，extension 将使用本地回退，请检查运行时日志。');
});

const SIDE_PANEL_PATH = 'panel.html';

let actionClickBound = false;
let tabHooksBound = false;

const enableSidePanelForTab = (tabId) => {
    if (!chrome.sidePanel || typeof tabId !== 'number') return;
    try {
        chrome.sidePanel.setOptions({ tabId, path: SIDE_PANEL_PATH, enabled: true }, () => {
            const err = chrome.runtime.lastError;
            if (err && !/No tab with id/.test(err.message || '')) {
                console.warn('为标签页启用侧边栏失败:', tabId, err.message || err);
            }
        });
    } catch (err) {
        console.warn('调用 sidePanel.setOptions(tab) 失败:', tabId, err);
    }
};

const enableSidePanelForAllTabs = () => {
    if (!chrome.sidePanel || !chrome.tabs || typeof chrome.tabs.query !== 'function') return;
    chrome.tabs.query({}, (tabs) => {
        const err = chrome.runtime.lastError;
        if (err) {
            console.warn('查询标签页失败，无法启用侧边栏:', err.message || err);
            return;
        }
        (tabs || []).forEach((tab) => {
            if (!tab || typeof tab.id !== 'number') return;
            // 跳过特殊 scheme（如 chrome://）
            if (typeof tab.url === 'string' && tab.url.startsWith('chrome://')) return;
            enableSidePanelForTab(tab.id);
        });
    });
};

const bindTabHooksIfNeeded = () => {
    if (tabHooksBound || !chrome.tabs) return;
    if (typeof chrome.tabs.onCreated?.addListener === 'function') {
        chrome.tabs.onCreated.addListener((tab) => {
            if (tab && typeof tab.id === 'number') {
                enableSidePanelForTab(tab.id);
            }
        });
    }
    if (typeof chrome.tabs.onUpdated?.addListener === 'function') {
        chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
            if (changeInfo && changeInfo.status === 'complete') {
                enableSidePanelForTab(tabId);
            }
        });
    }
    if (typeof chrome.tabs.onActivated?.addListener === 'function') {
        chrome.tabs.onActivated.addListener(({ tabId }) => {
            enableSidePanelForTab(tabId);
        });
    }
    tabHooksBound = true;
};

const bindActionFallback = () => {
    if (actionClickBound || !chrome.action || typeof chrome.action.onClicked?.addListener !== 'function') return;
    chrome.action.onClicked.addListener((tab) => {
        if (chrome.sidePanel) {
            const targetId = tab && typeof tab.id === 'number' ? tab.id : undefined;
            try {
                chrome.sidePanel.open(targetId != null ? { tabId: targetId } : {}, () => {
                    const err = chrome.runtime.lastError;
                    if (err) {
                        console.warn('打开侧边栏失败:', err.message || err);
                    }
                });
            } catch (err) {
                console.warn('调用 sidePanel.open 失败:', err);
            }
        } else {
            const url = chrome.runtime.getURL(SIDE_PANEL_PATH);
            try {
                chrome.tabs.create({ url });
            } catch (err) {
                console.warn('无法打开面板页面:', err);
            }
        }
    });
    actionClickBound = true;
};

const setupSidePanel = () => {
    if (!chrome.sidePanel) {
        console.warn('当前浏览器不支持侧边栏 API，将使用新标签页打开设置页面。');
        bindActionFallback();
        return;
    }

    enableSidePanelForAllTabs();
    bindTabHooksIfNeeded();
    bindActionFallback();

    if (typeof chrome.sidePanel.setPanelBehavior === 'function') {
        try {
            chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }, () => {
                const err = chrome.runtime.lastError;
                if (err) {
                    console.warn('设置侧边栏行为失败:', err.message || err);
                }
            });
        } catch (err) {
            console.warn('调用 sidePanel.setPanelBehavior 失败:', err);
        }
    }
};

setupSidePanel();

chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== 'translate') return;

    let abortController = null;
    let disconnected = false;

    const markDisconnected = () => {
        disconnected = true;
        if (abortController) {
            try {
                abortController.abort();
            } catch (e) {
                console.warn('取消翻译请求时出错:', e);
            } finally {
                abortController = null;
            }
        }
    };

    port.onDisconnect.addListener(() => {
        markDisconnected();
    });

    port.onMessage.addListener(async (msg) => {
        // Accept either msg.text, msg.prompt, or msg.messages (compatible with templates)
        const incomingText = (msg && (msg.text || msg.prompt)) || (msg && msg.messages && msg.messages[0] && msg.messages[0].content) || '';
        if (!msg || !incomingText) {
            safePostMessage(port, { error: '无效的请求' }, () => disconnected);
            return;
        }

        let settings = await loadSettings();
        // read serviceType if present (default to 'ollama')
        const serviceType = (msg.serviceType || settings.serviceType || 'ollama').toLowerCase();
        // allow overrides from the sender (popup) without forcing a save
        if (msg.apiEndpoint) {
            settings.apiEndpoint = msg.apiEndpoint;
        }
        if (msg.model) {
            settings.model = msg.model;
        }
        // per-request apiKey override
        if (msg.apiKey) {
            settings.apiKey = msg.apiKey;
        }
        if (msg.extraHeaders) {
            settings.extraHeaders = msg.extraHeaders;
        }
        ['temperature', 'min_p', 'presence_penalty', 'top_k', 'top_p', 'num_ctx', 'num_predict'].forEach((key) => {
            if (msg[key] !== undefined && msg[key] !== null && msg[key] !== '') {
                const numeric = Number(msg[key]);
                if (Number.isFinite(numeric)) {
                    if (key === 'num_predict') {
                        const rounded = Math.round(numeric);
                        settings[key] = rounded <= 0 ? 0 : Math.max(MIN_NUM_PREDICT, rounded);
                    } else if (key === 'top_k' || key === 'num_ctx') {
                        settings[key] = Math.max(1, Math.round(numeric));
                    } else {
                        settings[key] = numeric;
                    }
                }
            }
        });
        if (msg.enable_thinking !== undefined || msg.think !== undefined) {
            settings.enable_thinking = !!(msg.enable_thinking || msg.think);
        }
        if (msg.debugMode !== undefined) {
            settings.debugMode = !!msg.debugMode;
        }
        // allow per-request overrides for source/target language
        const requestTarget = msg.targetLang || settings.targetLang;
        const requestSource = msg.sourceLang || settings.sourceLang;
        const overrideTemplate = (typeof msg.promptTemplate === 'string') ? msg.promptTemplate : undefined;
        const promptTemplate = overrideTemplate !== undefined ? overrideTemplate : (settings.promptTemplate || undefined);
        settings.promptTemplate = promptTemplate;
        // detect chat mode: if msg.mode === 'chat', we will bypass prompt templating and send raw chat messages
        const isChatMode = msg.mode === 'chat';
        let prompt = '';
        if (!isChatMode) {
            prompt = buildPrompt(incomingText, requestTarget, requestSource, promptTemplate);
        }

        const rawNumPredict = Number.isFinite(settings.num_predict) ? Math.round(settings.num_predict) : undefined;
        const shouldAutoNumPredict = rawNumPredict === undefined || rawNumPredict <= 0;
        const finalNumPredict = shouldAutoNumPredict
            ? computeAdaptiveNumPredict({
                originalText: incomingText,
                baseNumPredict: undefined,
                numCtx: settings.num_ctx,
                model: settings.model
            })
            : Math.max(MIN_NUM_PREDICT, rawNumPredict);
        settings.num_predict = finalNumPredict;

        // 使用新的解析函数
        const apiUrl = resolveFetchUrl({ ...settings, serviceType });

        if (apiUrl === 'invalid-url') {
            safePostMessage(port, { error: 'API 端点地址无效: ' + settings.apiEndpoint }, () => disconnected);
            return;
        }

        console.log(`[etranslate] 请求到最终 URL: ${apiUrl}`);

        try {
            if (abortController) {
                try { abortController.abort(); } catch (e) { }
            }
            abortController = new AbortController();

            // fetchUrl is now apiUrl

            // build request body using requestTemplate if provided (unless chat mode)
            const template = (!isChatMode) ? (msg.requestTemplate || settings.requestTemplate || '').trim() : '';
            const enableThinkingFlag = !!(msg.enable_thinking || msg.think || settings.enable_thinking || settings.think);
            settings.enable_thinking = enableThinkingFlag;
            const debugMode = (msg.debugMode !== undefined) ? !!msg.debugMode : !!settings.debugMode;
            settings.debugMode = debugMode;

            const maskSensitiveHeaders = (src) => {
                const out = {};
                if (!src) return out;
                Object.entries(src).forEach(([k, v]) => {
                    if (k == null) return;
                    const lower = String(k).toLowerCase();
                    if (lower === 'authorization' || lower === 'x-api-key') {
                        out[k] = '[REDACTED]';
                    } else {
                        out[k] = v;
                    }
                });
                return out;
            };

            const collectHeaders = (headersLike) => {
                const out = {};
                if (!headersLike) return out;
                try {
                    if (typeof headersLike.forEach === 'function') {
                        headersLike.forEach((value, key) => {
                            out[key] = value;
                        });
                        return out;
                    }
                    if (typeof headersLike.entries === 'function') {
                        for (const [key, value] of headersLike.entries()) {
                            out[key] = value;
                        }
                        return out;
                    }
                    if (typeof headersLike === 'object') {
                        return { ...headersLike };
                    }
                } catch (e) {
                    // ignore
                }
                return out;
            };

            const formatJsonSafely = (value) => {
                if (value == null) return '';
                if (typeof value === 'string') {
                    const trimmed = value.trim();
                    if (!trimmed) return '';
                    try {
                        const parsed = JSON.parse(trimmed);
                        return JSON.stringify(parsed, null, 2);
                    } catch (e) {
                        return value;
                    }
                }
                try {
                    return JSON.stringify(value, null, 2);
                } catch (e) {
                    return String(value);
                }
            };

            // If enable_thinking is set, and no explicit numeric overrides for key sampling exist in msg,
            // apply recommended presets to settings so they take effect even when the UI didn't set numbers.
            // Presets chosen based on user's guidance: thinking vs non-thinking.
            if (enableThinkingFlag) {
                // only override when explicit numeric values are not already set on settings
                if (!Number.isFinite(settings.temperature)) settings.temperature = 0.6;
                if (!Number.isFinite(settings.top_p)) settings.top_p = 0.95;
                if (!Number.isFinite(settings.top_k)) settings.top_k = 20;
                if (!Number.isFinite(settings.min_p)) settings.min_p = 0;
                if (!Number.isFinite(settings.presence_penalty)) settings.presence_penalty = 0;
            } else {
                // non-thinking suggested defaults
                if (!Number.isFinite(settings.temperature)) settings.temperature = 0.7;
                if (!Number.isFinite(settings.top_p)) settings.top_p = 0.8;
                if (!Number.isFinite(settings.top_k)) settings.top_k = 20;
                if (!Number.isFinite(settings.min_p)) settings.min_p = 0;
                if (!Number.isFinite(settings.presence_penalty)) settings.presence_penalty = 0;
            }

            // Warn that when a custom template is supplied it may ignore sampling fields; template authors should include placeholders
            // such as {{temperature}} {{top_p}} {{top_k}} {{min_p}} {{presence_penalty}} {{think}} if they want those applied.
            if (template && template.length > 0) {
                // check roughly whether template contains any sampling placeholders
                const hasSamplingPlaceholder = /\{\{\s*(temperature|top_p|top_k|min_p|presence_penalty|think)\s*\}\}/i.test(template);
                if (!hasSamplingPlaceholder) {
                    console.warn('[etranslate] Custom requestTemplate provided but it does not contain sampling placeholders; sampling params may be ignored by the template.');
                }
            }
            const headers = { 'Content-Type': 'application/json' };
            if (settings.extraHeaders) {
                try {
                    const parsedExtra = typeof settings.extraHeaders === 'string'
                        ? JSON.parse(settings.extraHeaders)
                        : settings.extraHeaders;
                    if (parsedExtra && typeof parsedExtra === 'object') {
                        for (const [key, value] of Object.entries(parsedExtra)) {
                            if (value == null) continue;
                            headers[key] = String(value);
                        }
                    }
                } catch (err) {
                    console.warn('解析额外请求头失败:', err);
                }
            }

            // determine if we should treat this as OpenAI-style (make available to streaming parser)
            const isOpenAI = serviceType === 'openai' || /openai|api\.openai\.com/i.test(apiUrl) || /\/v1\/chat\/completions/.test(apiUrl);

            // helper to JSON-escape a value for safe insertion into templates
            const jsonSafe = (v) => {
                try {
                    return JSON.stringify(v);
                } catch (e) {
                    return JSON.stringify(String(v));
                }
            };

            const temperature = Number.isFinite(settings.temperature) ? settings.temperature : undefined;
            const topP = Number.isFinite(settings.top_p) ? settings.top_p : undefined;
            const minP = Number.isFinite(settings.min_p) ? settings.min_p : undefined;
            const presencePenalty = Number.isFinite(settings.presence_penalty) ? settings.presence_penalty : undefined;
            const topK = Number.isFinite(settings.top_k) ? Math.max(1, Math.round(settings.top_k)) : undefined;
            const numCtx = Number.isFinite(settings.num_ctx) ? Math.max(1, Math.round(settings.num_ctx)) : undefined;
            const numPredict = Number.isFinite(settings.num_predict) ? Math.max(1, Math.round(settings.num_predict)) : undefined;

            let body = null;
            if (isChatMode) {
                // Chat mode: prefer msg.messages (OpenAI chat format). If not provided, wrap incomingText as a single user message.
                const messages = Array.isArray(msg.messages) ? msg.messages : [{ role: 'user', content: incomingText }];
                if (isOpenAI) {
                    const openaiBody = { model: settings.model, messages, stream: true };
                    if (temperature !== undefined) openaiBody.temperature = temperature;
                    if (topP !== undefined) openaiBody.top_p = topP;
                    if (presencePenalty !== undefined) openaiBody.presence_penalty = presencePenalty;
                    if (minP !== undefined) openaiBody.min_p = minP;
                    if (numPredict !== undefined) openaiBody.max_tokens = numPredict;
                    body = JSON.stringify(openaiBody);
                    if (settings.apiKey) {
                        if (/^(?:bearer|basic)\s+/i.test(settings.apiKey)) {
                            headers['Authorization'] = settings.apiKey;
                        } else {
                            headers['Authorization'] = `Bearer ${settings.apiKey}`;
                        }
                    }
                } else {
                    // For Ollama, send the user's content directly as prompt; some Ollama setups accept messages, but to be safe we use the first user's content
                    const userContent = (Array.isArray(messages) && messages[0] && messages[0].content) ? messages[0].content : incomingText;
                    const ollamaPayload = { model: settings.model, prompt: userContent, stream: true };
                    const options = {};
                    if (temperature !== undefined) options.temperature = temperature;
                    if (topP !== undefined) options.top_p = topP;
                    if (minP !== undefined) options.min_p = minP;
                    if (presencePenalty !== undefined) options.presence_penalty = presencePenalty;
                    if (topK !== undefined) options.top_k = topK;
                    if (numCtx !== undefined) options.num_ctx = numCtx;
                    if (numPredict !== undefined) options.num_predict = numPredict;
                    if (Object.keys(options).length) {
                        ollamaPayload.options = options;
                    }
                    body = JSON.stringify(ollamaPayload);
                }
            } else if (template) {
                // replace placeholders {{model}} {{prompt}} {{stream}} {{messages}}
                body = template.replace(/\{\{\s*model\s*\}\}/g, jsonSafe(settings.model))
                    .replace(/\{\{\s*prompt\s*\}\}/g, jsonSafe(prompt))
                    .replace(/\{\{\s*stream\s*\}\}/g, 'true')
                    .replace(/\{\{\s*messages\s*\}\}/g, jsonSafe([{ role: 'user', content: prompt }]))
                    .replace(/\{\{\s*temperature\s*\}\}/g, temperature === undefined ? 'null' : jsonSafe(temperature))
                    .replace(/\{\{\s*top_p\s*\}\}/g, topP === undefined ? 'null' : jsonSafe(topP))
                    .replace(/\{\{\s*min_p\s*\}\}/g, minP === undefined ? 'null' : jsonSafe(minP))
                    .replace(/\{\{\s*presence_penalty\s*\}\}/g, presencePenalty === undefined ? 'null' : jsonSafe(presencePenalty))
                    .replace(/\{\{\s*top_k\s*\}\}/g, topK === undefined ? 'null' : jsonSafe(topK))
                    .replace(/\{\{\s*num_ctx\s*\}\}/g, numCtx === undefined ? 'null' : jsonSafe(numCtx))
                    .replace(/\{\{\s*num_predict\s*\}\}/g, numPredict === undefined ? 'null' : jsonSafe(numPredict));
            } else {
                // fallback: if target URL looks like OpenAI, use chat body
                if (isOpenAI) {
                    const messages = [{ role: 'user', content: prompt }];
                    const openaiBody = { model: settings.model, messages, stream: true };
                    if (temperature !== undefined) openaiBody.temperature = temperature;
                    if (topP !== undefined) openaiBody.top_p = topP;
                    if (presencePenalty !== undefined) openaiBody.presence_penalty = presencePenalty;
                    if (minP !== undefined) openaiBody.min_p = minP;
                    if (numPredict !== undefined) openaiBody.max_tokens = numPredict;
                    body = JSON.stringify(openaiBody);
                    if (settings.apiKey) {
                        if (/^(?:bearer|basic)\s+/i.test(settings.apiKey)) {
                            headers['Authorization'] = settings.apiKey;
                        } else {
                            headers['Authorization'] = `Bearer ${settings.apiKey}`;
                        }
                    }
                } else {
                    const ollamaPayload = { model: settings.model, prompt, stream: true };
                    const options = {};
                    if (temperature !== undefined) options.temperature = temperature;
                    if (topP !== undefined) options.top_p = topP;
                    if (minP !== undefined) options.min_p = minP;
                    if (presencePenalty !== undefined) options.presence_penalty = presencePenalty;
                    if (topK !== undefined) options.top_k = topK;
                    if (numCtx !== undefined) options.num_ctx = numCtx;
                    if (numPredict !== undefined) options.num_predict = numPredict;
                    if (Object.keys(options).length) {
                        ollamaPayload.options = options;
                    }
                    body = JSON.stringify(ollamaPayload);
                }
            }

            if (debugMode) {
                const debugHeaders = maskSensitiveHeaders(headers);
                safePostMessage(port, {
                    debug: {
                        type: 'request',
                        method: 'POST',
                        url: apiUrl,
                        headers: debugHeaders,
                        body: formatJsonSafely(body)
                    }
                }, () => disconnected);
            }

            const response = await fetch(apiUrl, {
                method: 'POST',
                headers,
                body,
                signal: abortController.signal
            });

            if (!response.ok) {
                // 读取响应正文并记录响应头，便于诊断 403
                let errText = '';
                try {
                    errText = await response.text();
                } catch (readErr) {
                    errText = '[无法读取错误响应正文]';
                }

                const headers = collectHeaders(response.headers);

                if (debugMode) {
                    safePostMessage(port, {
                        debug: {
                            type: 'response',
                            status: response.status,
                            headers: maskSensitiveHeaders(headers),
                            body: formatJsonSafely(errText)
                        }
                    }, () => disconnected);
                }

                const message = { error: `请求失败: ${response.status} ${response.statusText} - ${errText}`, status: response.status, headers };
                console.warn('[etranslate] 请求失败，状态与头：', message);

                // 不再使用代理回退；直接返回 403 供前端展示诊断信息

                safePostMessage(port, message, () => disconnected);
                return;
            }

            // At this point response.body exists and is a ReadableStream; read it directly
            // If response.body is a ReadableStream (streaming), use the streaming handler.
            // Otherwise, fall back to reading the full text and return it as a final result.
            if (response.body && typeof response.body.getReader === 'function') {
                const finalInfo = await handleStreamResponseByFormat(response, port, () => disconnected, isOpenAI);
                if (debugMode) {
                    safePostMessage(port, {
                        debug: {
                            type: 'response',
                            status: response.status,
                            headers: maskSensitiveHeaders(collectHeaders(response.headers)),
                            body: formatJsonSafely(finalInfo && finalInfo.final != null ? finalInfo.final : ''),
                            think: finalInfo && finalInfo.think != null ? finalInfo.think : ''
                        }
                    }, () => disconnected);
                }
            } else {
                // Non-streaming response: read text and send as final
                let text = '';
                try {
                    text = await response.text();
                } catch (e) {
                    text = '';
                }
                safePostMessage(port, { done: true, final: text, think: '' }, () => disconnected);
                if (debugMode) {
                    safePostMessage(port, {
                        debug: {
                            type: 'response',
                            status: response.status,
                            headers: maskSensitiveHeaders(collectHeaders(response.headers)),
                            body: formatJsonSafely(text),
                            think: ''
                        }
                    }, () => disconnected);
                }
            }

        } catch (err) {
            if (err && err.name === 'AbortError') {
                console.log('翻译请求已取消');
                return;
            }
            console.error('流式翻译错误:', err);
            safePostMessage(port, { error: err && err.message ? err.message : String(err) }, () => disconnected);
        } finally {
            abortController = null;
        }
    });
});

// Create context menu entries for copying translation / original selection
chrome.runtime.onInstalled.addListener(() => {
    setupSidePanel();
    try {
        chrome.contextMenus.create({ id: 'etr_translate_selection', title: '翻译 选中内容', contexts: ['selection'] });
        chrome.contextMenus.create({ id: 'etr_copy_translation', title: '复制 翻译文本', contexts: ['selection'] });
        chrome.contextMenus.create({ id: 'etr_copy_original', title: '复制 原文（选中文本）', contexts: ['selection'] });
        chrome.contextMenus.create({ id: 'etr_show_tooltip', title: '显示 划词翻译tooltips', contexts: ['page'] });
    } catch (e) {
        console.warn('创建上下文菜单失败:', e);
    }
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (!tab || !tab.id) return;
    if (info.menuItemId === 'etr_translate_selection') {
        const message = { action: 'etr_translate_selection', text: info.selectionText || '' };
        try {
            if (typeof info.frameId === 'number') {
                chrome.tabs.sendMessage(tab.id, message, { frameId: info.frameId });
            } else {
                chrome.tabs.sendMessage(tab.id, message);
            }
        } catch (e) {
            console.warn('发送翻译指令失败:', e);
        }
    } else if (info.menuItemId === 'etr_copy_translation') {
        chrome.tabs.sendMessage(tab.id, { action: 'etr_copy', type: 'translation' }, (resp) => {
            // ignore response
        });
    } else if (info.menuItemId === 'etr_copy_original') {
        chrome.tabs.sendMessage(tab.id, { action: 'etr_copy', type: 'original' }, (resp) => {
            // ignore response
        });
    } else if (info.menuItemId === 'etr_show_tooltip') {
        chrome.tabs.sendMessage(tab.id, { action: 'etr_show_tooltip' }, (resp) => {
            // ignore response
        });
    }
});