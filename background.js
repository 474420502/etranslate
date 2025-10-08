// background.js - 后台脚本，处理 Ollama API 调用（支持流式转发）

const DEFAULT_SETTINGS = {
    model: 'llama3:latest',
    sourceLang: 'zh',
    targetLang: 'en',
    apiEndpoint: 'http://localhost:11434' // 直接请求 Ollama
};

function sanitizeBaseUrl(url) {
    try {
        const trimmed = (url || '').trim();
        if (!trimmed) return DEFAULT_SETTINGS.apiBaseUrl;
        const normalized = trimmed.replace(/\/$/, '');
        // 验证是否有效 URL
        new URL(normalized);
        return normalized;
    } catch (e) {
        console.warn('提供的 apiBaseUrl 无效，使用默认值。');
        return DEFAULT_SETTINGS.apiBaseUrl;
    }
}

/**
 * 根据用户设置和请求类型，解析出最终的 fetch URL。
 * @param {object} settings - 从 storage 加载的设置对象。
 * @param {string} settings.apiEndpoint - 用户输入的 URL。
 * @param {string} settings.serviceType - 'ollama' 或 'openai'。
 * @returns {string} - 一个完整的、可用于 fetch 的 URL。
 */
function resolveFetchUrl(settings) {
    const { apiEndpoint, serviceType } = settings;
    let endpoint = (apiEndpoint || '').trim();

    if (!endpoint) {
        // 如果用户没填，根据服务类型提供默认值
        endpoint = serviceType === 'ollama' ? 'http://localhost:11434' : 'https://api.openai.com/v1/chat/completions';
    }

    try {
        // 尝试将输入视为一个完整的 URL
        const url = new URL(endpoint);

        // 如果 URL 只有域名和端口 (http://localhost:11434)，则路径会是 "/"
        // 这种情况下，我们需要根据服务类型追加默认路径
        if (url.pathname === '/' || url.pathname === '') {
            if (serviceType === 'ollama') {
                url.pathname = '/api/generate';
            } else if (serviceType === 'openai') {
                // 对于 OpenAI 兼容服务，通常基础 URL 已经包含了 /v1
                // 如果用户只提供了域名，我们假定需要 /v1/chat/completions
                url.pathname = '/v1/chat/completions';
            }
        }

        // 如果用户提供了像 https://api.openai.com/v1 这样的路径，也追加
        if (serviceType === 'openai' && url.pathname === '/v1') {
            url.pathname = '/v1/chat/completions';
        }

        return url.toString();

    } catch (e) {
        // 如果 new URL() 失败，说明用户可能输入了一个不带协议的地址，如 localhost:11434
        // 我们需要为其添加 http://
        if (!/^https?:\/\//i.test(endpoint)) {
            // 递归调用，这次有了协议，应该能成功
            return resolveFetchUrl({ ...settings, apiEndpoint: 'http://' + endpoint });
        }
        // 如果添加了协议还失败，说明 URL 确实无效
        console.error(`无效的 API 端点: ${endpoint}`);
        // 返回一个必定会失败的 URL，让错误在 fetch 阶段被捕获并显示给用户
        return 'invalid-url';
    }
}

function buildPrompt(text, targetLang, sourceLang) {
    // normalize target language display name for a few common cases
    const langDisplay = (lang) => {
        if (!lang) return '目标语言';
        if (lang === 'zh' || lang === 'zh-CN') return '中文（简体）';
        if (lang === 'zh-TW' || lang === 'zh-Hant') return '中文（繁體）';
        if (lang === 'en') return 'English';
        return lang;
    };

    const targetName = langDisplay(targetLang);

    // High-quality translation prompt: ask the model to detect source language when needed,
    // preserve proper nouns, keep formatting, be concise but natural, and provide the translation only.
    // If a concrete source language is provided (and not 'auto'), instruct the model to treat
    // the input as that language instead of performing detection.
    const sourceInstruction = (sourceLang && sourceLang !== 'auto') ? `源语言已指定为：${sourceLang}。请按此语言处理输入并直接翻译。\n\n` : '';

    return `你是专业的翻译引擎。请执行以下步骤：\n` +
        `1) 如果没有明确给出源语言，请先检测输入文本的语言，然后按要求翻译；\n` +
        `2) 进行高质量、地道的翻译，保留专有名词、技术术语和数字格式；\n` +
        `3) 保持原文的格式（例如换行、标点），如果有必要可适当改写以便目标语言流畅自然；\n` +
        `4) 输出仅为翻译后的文本，不要添加额外解释、注释或语言检测的元信息；\n\n` +
        `要翻译的目标语言：${targetName}\n` +
        sourceInstruction +
        `要翻译的内容：\n${text}`;
}

function loadSettings() {
    return new Promise((resolve) => {
        chrome.storage.sync.get(Object.keys(DEFAULT_SETTINGS).concat(['apiKey', 'requestTemplate']), (result) => {
            resolve({
                model: result.model || DEFAULT_SETTINGS.model,
                sourceLang: result.sourceLang || DEFAULT_SETTINGS.sourceLang,
                targetLang: result.targetLang || DEFAULT_SETTINGS.targetLang,
                apiEndpoint: result.apiEndpoint || DEFAULT_SETTINGS.apiEndpoint,
                apiKey: result.apiKey || '',
                requestTemplate: result.requestTemplate || ''
            });
        });
    });
}

function safePostMessage(port, payload, isDisconnected) {
    if (isDisconnected && isDisconnected()) return false;
    try {
        port.postMessage(payload);
        return true;
    } catch (err) {
        console.warn('向端口发送消息失败:', err);
        return false;
    }
}

// Stream processor that detects <think>...</think> blocks across chunk boundaries.
// It accumulates visible text (visibleCumulative) and think content (thinkBuffer).
// When visible content is produced it posts partial updates via safePostMessage.
function createStreamState() {
    return {
        streamBuffer: '',
        isThink: false,
        thinkBuffer: '',
        visibleCumulative: ''
    };
}

function processStreamChunk(port, state, chunk, isDisconnected) {
    // Append incoming chunk to the buffer
    state.streamBuffer += chunk;
    const maxTagLen = 8; // length of '</think>'

    while (true) {
        if (state.isThink) {
            const endIdx = state.streamBuffer.indexOf('</think>');
            if (endIdx === -1) {
                // No end tag yet; move everything except a small tail (to preserve partial tags) into thinkBuffer
                const keep = Math.min(state.streamBuffer.length, maxTagLen - 1);
                const take = state.streamBuffer.length - keep;
                if (take > 0) {
                    state.thinkBuffer += state.streamBuffer.slice(0, take);
                    state.streamBuffer = state.streamBuffer.slice(take);
                }
                break;
            }

            // Found end tag: capture up to it, remove tag, and switch mode
            state.thinkBuffer += state.streamBuffer.slice(0, endIdx);
            state.streamBuffer = state.streamBuffer.slice(endIdx + '</think>'.length);
            state.isThink = false;
            // continue loop to process any visible content after the tag
            continue;
        } else {
            const startIdx = state.streamBuffer.indexOf('<think>');
            if (startIdx === -1) {
                // No start tag: flush visible content except a small tail to preserve partial tags
                const keep = Math.min(state.streamBuffer.length, maxTagLen - 1);
                const take = state.streamBuffer.length - keep;
                if (take > 0) {
                    const visible = state.streamBuffer.slice(0, take);
                    state.visibleCumulative += visible;
                    const delivered = safePostMessage(port, { partial: visible, cumulative: state.visibleCumulative }, isDisconnected);
                    if (!delivered) return false;
                    state.streamBuffer = state.streamBuffer.slice(take);
                }
                break;
            }

            // Found start tag: flush preceding visible text, enter think mode and remove the tag
            if (startIdx > 0) {
                const visible = state.streamBuffer.slice(0, startIdx);
                state.visibleCumulative += visible;
                const delivered = safePostMessage(port, { partial: visible, cumulative: state.visibleCumulative }, isDisconnected);
                if (!delivered) return false;
            }
            state.streamBuffer = state.streamBuffer.slice(startIdx + '<think>'.length);
            state.isThink = true;
            // continue loop to either capture think content or immediately find an end tag
            continue;
        }
    }

    return true;
}

async function handleStreamResponse(response, port, isDisconnected) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let cumulativeText = '';
    // use think-aware processing state
    const state = createStreamState();

    const flushLine = (line) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        try {
            const payload = JSON.parse(trimmed);

            if (payload.error) {
                throw new Error(payload.error);
            }

            if (typeof payload.response === 'string' && payload.response.length > 0) {
                // process chunk to separate <think> blocks
                const ok = processStreamChunk(port, state, payload.response, isDisconnected);
                if (!ok) return true; // aborted
            }

            if (payload.done) {
                // flush any remaining buffered visible text
                if (state.streamBuffer) {
                    state.visibleCumulative += state.streamBuffer;
                    state.streamBuffer = '';
                }
                const finalText = state.visibleCumulative;
                const thinkText = state.thinkBuffer || '';
                safePostMessage(port, { done: true, final: finalText, think: thinkText }, isDisconnected);
                return true; // signal completion
            }
        } catch (err) {
            console.warn('无法解析流式行:', trimmed, err);
        }
        return false;
    };

    while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        let newlineIndex;
        while ((newlineIndex = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, newlineIndex);
            buffer = buffer.slice(newlineIndex + 1);
            const finished = flushLine(line);
            if (finished) {
                return;
            }
        }
    }

    // 处理剩余缓冲
    if (buffer.length > 0) {
        const finished = flushLine(buffer);
        if (finished) return;
    }
    // flush any leftover in state
    if (state.streamBuffer) {
        state.visibleCumulative += state.streamBuffer;
        state.streamBuffer = '';
    }
    safePostMessage(port, { done: true, final: state.visibleCumulative, think: state.thinkBuffer || '' }, isDisconnected);
}

// 添加一个新的函数来处理不同格式的流响应
async function handleStreamResponseByFormat(response, port, isDisconnected, isOpenAI) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let cumulativeText = '';
    const state = createStreamState();

    while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        let newlineIndex;
        while ((newlineIndex = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, newlineIndex).trim();
            buffer = buffer.slice(newlineIndex + 1);
            if (!line) continue;

            if (isOpenAI && line.startsWith('data:')) {
                // Handle OpenAI SSE format
                const payloadText = line.replace(/^data:\s*/, '');
                if (payloadText === '[DONE]') {
                    if (state.streamBuffer) {
                        state.visibleCumulative += state.streamBuffer;
                        state.streamBuffer = '';
                    }
                    safePostMessage(port, { done: true, final: state.visibleCumulative, think: state.thinkBuffer || '' }, isDisconnected);
                    return;
                }
                try {
                    const payload = JSON.parse(payloadText);
                    const choices = payload.choices || [];
                    for (const ch of choices) {
                        const delta = ch.delta || {};
                        if (delta.content) {
                            // process content through think-aware processor
                            const ok = processStreamChunk(port, state, delta.content, isDisconnected);
                            if (!ok) return;
                        }
                    }
                } catch (err) {
                    console.warn('无法解析 SSE data JSON:', payloadText.slice(0, 200), err);
                }
            } else if (!isOpenAI) {
                // Handle Ollama format (NDJSON)
                try {
                    const payload = JSON.parse(line);
                    if (payload.error) {
                        throw new Error(payload.error);
                    }
                    if (typeof payload.response === 'string' && payload.response.length > 0) {
                        const ok = processStreamChunk(port, state, payload.response, isDisconnected);
                        if (!ok) return;
                    }
                    if (payload.done) {
                        if (state.streamBuffer) {
                            state.visibleCumulative += state.streamBuffer;
                            state.streamBuffer = '';
                        }
                        safePostMessage(port, { done: true, final: state.visibleCumulative, think: state.thinkBuffer || '' }, isDisconnected);
                        return;
                    }
                } catch (err) {
                    // Ignore non-JSON lines
                    console.warn('无法解析流式行:', line, err);
                }
            }
        }
    }

    // Handle leftover buffer
    // Handle leftover buffer
    if (buffer.trim()) {
        const text = buffer.trim();
        if (isOpenAI && text === '[DONE]') {
            if (state.streamBuffer) {
                state.visibleCumulative += state.streamBuffer;
                state.streamBuffer = '';
            }
            safePostMessage(port, { done: true, final: state.visibleCumulative, think: state.thinkBuffer || '' }, isDisconnected);
            return;
        }
        try {
            const payload = JSON.parse(text);
            if (!isOpenAI && payload.response) {
                processStreamChunk(port, state, payload.response, isDisconnected);
            }
            if (!isOpenAI && payload.done) {
                if (state.streamBuffer) {
                    state.visibleCumulative += state.streamBuffer;
                    state.streamBuffer = '';
                }
                safePostMessage(port, { done: true, final: state.visibleCumulative, think: state.thinkBuffer || '' }, isDisconnected);
                return;
            }
        } catch (err) {
            // Ignore non-JSON leftovers
        }
    }

    if (state.streamBuffer) {
        state.visibleCumulative += state.streamBuffer;
        state.streamBuffer = '';
    }

    safePostMessage(port, { done: true, final: state.visibleCumulative, think: state.thinkBuffer || '' }, isDisconnected);
}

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
        if (!msg || !msg.text) {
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
        // allow per-request overrides for source/target language
        const requestTarget = msg.targetLang || settings.targetLang;
        const requestSource = msg.sourceLang || settings.sourceLang;
        const prompt = buildPrompt(msg.text, requestTarget, requestSource);

        // 使用新的解析函数
        const apiUrl = resolveFetchUrl({ ...settings, serviceType });

        if (apiUrl === 'invalid-url') {
            safePostMessage(port, { error: 'API 端点地址无效: ' + settings.apiEndpoint }, () => disconnected);
            return;
        }

        console.log('[etranslate] 请求到最终 URL: ${apiUrl}');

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
                    if (settings.apiKey) headers['Authorization'] = `Bearer ${settings.apiKey}`;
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
            // Use the format-specific stream handler
            await handleStreamResponseByFormat(response, port, () => disconnected, isOpenAI);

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