// background.js - 后台脚本，处理 Ollama API 调用（支持流式转发）

const DEFAULT_SETTINGS = {
    model: 'llama3:latest',
    sourceLang: 'zh',
    targetLang: 'en',
    apiBaseUrl: 'http://localhost:11434' // 直接请求 Ollama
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
        chrome.storage.sync.get(Object.keys(DEFAULT_SETTINGS), (result) => {
            resolve({
                model: result.model || DEFAULT_SETTINGS.model,
                sourceLang: result.sourceLang || DEFAULT_SETTINGS.sourceLang,
                targetLang: result.targetLang || DEFAULT_SETTINGS.targetLang,
                apiBaseUrl: sanitizeBaseUrl(result.apiBaseUrl || DEFAULT_SETTINGS.apiBaseUrl)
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

async function handleStreamResponse(response, port, isDisconnected) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let cumulativeText = '';

    const flushLine = (line) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        try {
            const payload = JSON.parse(trimmed);

            if (payload.error) {
                throw new Error(payload.error);
            }

            if (typeof payload.response === 'string' && payload.response.length > 0) {
                cumulativeText += payload.response;
                const delivered = safePostMessage(port, { partial: payload.response, cumulative: cumulativeText }, isDisconnected);
                if (!delivered) {
                    return true;
                }
            }

            if (payload.done) {
                const finalText = cumulativeText;
                safePostMessage(port, { done: true, final: finalText }, isDisconnected);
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
    safePostMessage(port, { done: true, final: cumulativeText }, isDisconnected);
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
        // allow overrides from the sender (popup) without forcing a save
        if (msg.apiBaseUrl) {
            settings.apiBaseUrl = sanitizeBaseUrl(msg.apiBaseUrl);
        }
        if (msg.model) {
            settings.model = msg.model;
        }
        // allow per-request overrides for source/target language
        const requestTarget = msg.targetLang || settings.targetLang;
        const requestSource = msg.sourceLang || settings.sourceLang;
        const prompt = buildPrompt(msg.text, requestTarget, requestSource);
        const apiUrl = `${settings.apiBaseUrl}/api/generate`;

        if (!/^https?:\/\//i.test(settings.apiBaseUrl)) {
            safePostMessage(port, { error: 'API 地址无效: ' + settings.apiBaseUrl }, () => disconnected);
            return;
        }

        console.log('[etranslate] 开始流式翻译', { model: settings.model, apiUrl, timestamp: Date.now(), promptSample: prompt.slice(0, 60) });

        try {
            if (abortController) {
                try { abortController.abort(); } catch (e) { }
            }
            abortController = new AbortController();

            const startTime = Date.now();
            let firstChunkTime = null;
            let watchdogTimer = null;

            const response = await fetch(apiUrl, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    model: settings.model,
                    prompt,
                    stream: true
                }),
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

            if (!response.body) {
                const data = await response.json();
                const finalText = data.response ? data.response : JSON.stringify(data);
                safePostMessage(port, { partial: finalText, cumulative: finalText }, () => disconnected);
                safePostMessage(port, { done: true, final: finalText }, () => disconnected);
                return;
            }
            // 包装 reader ，记录首包时间
            const reader = response.body.getReader();
            const stream = new ReadableStream({
                start(controller) {
                    function push() {
                        reader.read().then(({ done, value }) => {
                            if (done) {
                                controller.close();
                                return;
                            }
                            if (!firstChunkTime) {
                                firstChunkTime = Date.now();
                                console.log('[etranslate] 收到首个流片段, 延迟(ms)=', firstChunkTime - startTime);
                                if (watchdogTimer) {
                                    clearTimeout(watchdogTimer);
                                    watchdogTimer = null;
                                }
                            }
                            controller.enqueue(value);
                            push();
                        }).catch(err => {
                            console.error('[etranslate] 读取流失败', err);
                            controller.error(err);
                        });
                    }
                    push();
                }
            });

            watchdogTimer = setTimeout(() => {
                if (!firstChunkTime) {
                    console.warn('[etranslate] 超时未收到流数据 (8s)');
                    safePostMessage(port, { error: '翻译超时: 8 秒内未收到任何输出 (请检查模型是否已加载或端口是否正确)' }, () => disconnected);
                    try { abortController.abort(); } catch (e) { }
                }
            }, 8000);

            await handleStreamResponse(new Response(stream), port, () => disconnected);
            if (watchdogTimer) clearTimeout(watchdogTimer);
        } catch (err) {
            if (err.name === 'AbortError') {
                console.log('翻译请求已取消');
                return;
            }
            console.error('流式翻译错误:', err);
            safePostMessage(port, { error: err.message || String(err) }, () => disconnected);
        } finally {
            abortController = null;
        }
    });
});