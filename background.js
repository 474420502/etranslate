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
    handleStreamResponseByFormat
} from './fixed.js';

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
        // allow per-request overrides for source/target language
        const requestTarget = msg.targetLang || settings.targetLang;
        const requestSource = msg.sourceLang || settings.sourceLang;
        const prompt = buildPrompt(incomingText, requestTarget, requestSource);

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

            let body = null;
            if (template) {
                // replace placeholders {{model}} {{prompt}} {{stream}} {{messages}}
                body = template.replace(/\{\{\s*model\s*\}\}/g, jsonSafe(settings.model))
                    .replace(/\{\{\s*prompt\s*\}\}/g, jsonSafe(prompt))
                    .replace(/\{\{\s*stream\s*\}\}/g, 'true')
                    .replace(/\{\{\s*messages\s*\}\}/g, jsonSafe([{ role: 'user', content: prompt }]));
            } else {
                // fallback: if target URL looks like OpenAI, use chat body
                if (isOpenAI) {
                    const messages = [{ role: 'user', content: prompt }];
                    const openaiBody = { model: settings.model, messages, stream: true };
                    body = JSON.stringify(openaiBody);
                    if (settings.apiKey) {
                        if (/^(?:bearer|basic)\s+/i.test(settings.apiKey)) {
                            headers['Authorization'] = settings.apiKey;
                        } else {
                            headers['Authorization'] = `Bearer ${settings.apiKey}`;
                        }
                    }
                } else {
                    body = JSON.stringify({ model: settings.model, prompt, stream: true });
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
    try {
        chrome.contextMenus.create({ id: 'etr_copy_translation', title: '复制 翻译文本', contexts: ['selection'] });
        chrome.contextMenus.create({ id: 'etr_copy_original', title: '复制 原文（选中文本）', contexts: ['selection'] });
    } catch (e) {
        console.warn('创建上下文菜单失败:', e);
    }
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (!tab || !tab.id) return;
    if (info.menuItemId === 'etr_copy_translation') {
        chrome.tabs.sendMessage(tab.id, { action: 'etr_copy', type: 'translation' }, (resp) => {
            // ignore response
        });
    } else if (info.menuItemId === 'etr_copy_original') {
        chrome.tabs.sendMessage(tab.id, { action: 'etr_copy', type: 'original' }, (resp) => {
            // ignore response
        });
    }
});