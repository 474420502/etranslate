// background.js - 后台脚本，处理 Ollama API 调用（支持流式转发）

import {
    DEFAULT_SETTINGS,
    sanitizeBaseUrl,
    resolveFetchUrl,
    buildPrompt,
    loadSettings,
    safePostMessage,
    createStreamState,
    processStreamChunk,
    handleStreamResponse,
    handleStreamResponseByFormat,
    computeAdaptiveNumPredict,
    MIN_NUM_PREDICT
} from './fixed.js';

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
        ['temperature', 'top_k', 'top_p', 'num_ctx', 'num_predict'].forEach((key) => {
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
        // allow per-request overrides for source/target language
        const requestTarget = msg.targetLang || settings.targetLang;
        const requestSource = msg.sourceLang || settings.sourceLang;
        const overrideTemplate = (typeof msg.promptTemplate === 'string') ? msg.promptTemplate : undefined;
        const promptTemplate = overrideTemplate !== undefined ? overrideTemplate : (settings.promptTemplate || undefined);
        settings.promptTemplate = promptTemplate;
        const prompt = buildPrompt(incomingText, requestTarget, requestSource, promptTemplate);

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

            const startTime = Date.now();
            let firstChunkTime = null;
            let watchdogTimer = null;

            // fetchUrl is now apiUrl

            // build request body using requestTemplate if provided
            const template = (msg.requestTemplate || settings.requestTemplate || '').trim();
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
            const topK = Number.isFinite(settings.top_k) ? Math.max(1, Math.round(settings.top_k)) : undefined;
            const numCtx = Number.isFinite(settings.num_ctx) ? Math.max(1, Math.round(settings.num_ctx)) : undefined;
            const numPredict = Number.isFinite(settings.num_predict) ? Math.max(1, Math.round(settings.num_predict)) : undefined;

            let body = null;
            if (template) {
                // replace placeholders {{model}} {{prompt}} {{stream}} {{messages}}
                body = template.replace(/\{\{\s*model\s*\}\}/g, jsonSafe(settings.model))
                    .replace(/\{\{\s*prompt\s*\}\}/g, jsonSafe(prompt))
                    .replace(/\{\{\s*stream\s*\}\}/g, 'true')
                    .replace(/\{\{\s*messages\s*\}\}/g, jsonSafe([{ role: 'user', content: prompt }]))
                    .replace(/\{\{\s*temperature\s*\}\}/g, temperature === undefined ? 'null' : jsonSafe(temperature))
                    .replace(/\{\{\s*top_p\s*\}\}/g, topP === undefined ? 'null' : jsonSafe(topP))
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
                    if (topK !== undefined) options.top_k = topK;
                    if (numCtx !== undefined) options.num_ctx = numCtx;
                    if (numPredict !== undefined) options.num_predict = numPredict;
                    if (Object.keys(options).length) {
                        ollamaPayload.options = options;
                    }
                    body = JSON.stringify(ollamaPayload);
                }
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

                const headers = {};
                try {
                    response.headers.forEach((v, k) => { headers[k] = v; });
                } catch (e) {
                    // ignore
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
                await handleStreamResponseByFormat(response, port, () => disconnected, isOpenAI);
            } else {
                // Non-streaming response: read text and send as final
                let text = '';
                try {
                    text = await response.text();
                } catch (e) {
                    text = '';
                }
                safePostMessage(port, { done: true, final: text, think: '' }, () => disconnected);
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
    }
});