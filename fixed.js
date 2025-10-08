// fixed.js - 不会频繁变动的通用函数与常量

export const DEFAULT_SETTINGS = {
    model: 'llama3:latest',
    sourceLang: 'zh',
    targetLang: 'en',
    apiEndpoint: 'http://localhost:11434' // 直接请求 Ollama
};

export function sanitizeBaseUrl(url) {
    try {
        const trimmed = (url || '').trim();
        if (!trimmed) return DEFAULT_SETTINGS.apiEndpoint;
        const normalized = trimmed.replace(/\/$/, '');
        // 验证是否有效 URL
        new URL(normalized);
        return normalized;
    } catch (e) {
        console.warn('提供的 apiBaseUrl 无效，使用默认值。');
        return DEFAULT_SETTINGS.apiEndpoint;
    }
}

export function resolveFetchUrl(settings) {
    const { apiEndpoint, serviceType } = settings;
    let endpoint = (apiEndpoint || '').trim();

    if (!endpoint) {
        endpoint = serviceType === 'ollama' ? 'http://localhost:11434' : 'https://api.openai.com/v1/chat/completions';
    }

    try {
        const url = new URL(endpoint);

        if (url.pathname === '/' || url.pathname === '') {
            if (serviceType === 'ollama') {
                url.pathname = '/api/generate';
            } else if (serviceType === 'openai') {
                url.pathname = '/v1/chat/completions';
            }
        }

        if (serviceType === 'openai' && url.pathname === '/v1') {
            url.pathname = '/v1/chat/completions';
        }

        return url.toString();

    } catch (e) {
        if (!/^https?:\/\//i.test(endpoint)) {
            return resolveFetchUrl({ ...settings, apiEndpoint: 'http://' + endpoint });
        }
        console.error(`无效的 API 端点: ${endpoint}`);
        return 'invalid-url';
    }
}

export function buildPrompt(text, targetLang, sourceLang) {
    const langDisplay = (lang) => {
        if (!lang) return '目标语言';
        if (lang === 'zh' || lang === 'zh-CN') return '中文（简体）';
        if (lang === 'zh-TW' || lang === 'zh-Hant') return '中文（繁體）';
        if (lang === 'en') return 'English';
        return lang;
    };

    const targetName = langDisplay(targetLang);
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

export function loadSettings() {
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

export function safePostMessage(port, payload, isDisconnected) {
    if (isDisconnected && isDisconnected()) return false;
    try {
        port.postMessage(payload);
        return true;
    } catch (err) {
        console.warn('向端口发送消息失败:', err);
        return false;
    }
}

export function createStreamState() {
    return {
        streamBuffer: '',
        isThink: false,
        thinkBuffer: '',
        visibleCumulative: ''
    };
}

export function processStreamChunk(port, state, chunk, isDisconnected) {
    state.streamBuffer += chunk;
    const maxTagLen = 8;

    while (true) {
        if (state.isThink) {
            const endIdx = state.streamBuffer.indexOf('</think>');
            if (endIdx === -1) {
                const keep = Math.min(state.streamBuffer.length, maxTagLen - 1);
                const take = state.streamBuffer.length - keep;
                if (take > 0) {
                    state.thinkBuffer += state.streamBuffer.slice(0, take);
                    state.streamBuffer = state.streamBuffer.slice(take);
                }
                break;
            }

            state.thinkBuffer += state.streamBuffer.slice(0, endIdx);
            state.streamBuffer = state.streamBuffer.slice(endIdx + '</think>'.length);
            state.isThink = false;
            continue;
        } else {
            const startIdx = state.streamBuffer.indexOf('<think>');
            if (startIdx === -1) {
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

            if (startIdx > 0) {
                const visible = state.streamBuffer.slice(0, startIdx);
                state.visibleCumulative += visible;
                const delivered = safePostMessage(port, { partial: visible, cumulative: state.visibleCumulative }, isDisconnected);
                if (!delivered) return false;
            }
            state.streamBuffer = state.streamBuffer.slice(startIdx + '<think>'.length);
            state.isThink = true;
            continue;
        }
    }

    return true;
}

export async function handleStreamResponse(response, port, isDisconnected) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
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
                const ok = processStreamChunk(port, state, payload.response, isDisconnected);
                if (!ok) return true;
            }

            if (payload.done) {
                if (state.streamBuffer) {
                    state.visibleCumulative += state.streamBuffer;
                    state.streamBuffer = '';
                }
                const finalText = state.visibleCumulative;
                const thinkText = state.thinkBuffer || '';
                safePostMessage(port, { done: true, final: finalText, think: thinkText }, isDisconnected);
                return true;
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

    if (buffer.length > 0) {
        const finished = flushLine(buffer);
        if (finished) return;
    }
    if (state.streamBuffer) {
        state.visibleCumulative += state.streamBuffer;
        state.streamBuffer = '';
    }
    safePostMessage(port, { done: true, final: state.visibleCumulative, think: state.thinkBuffer || '' }, isDisconnected);
}

export async function handleStreamResponseByFormat(response, port, isDisconnected, isOpenAI) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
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
                            const ok = processStreamChunk(port, state, delta.content, isDisconnected);
                            if (!ok) return;
                        }
                    }
                } catch (err) {
                    console.warn('无法解析 SSE data JSON:', payloadText.slice(0, 200), err);
                }
            } else if (!isOpenAI) {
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
                    console.warn('无法解析流式行:', line, err);
                }
            }
        }
    }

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
            // ignore
        }
    }

    if (state.streamBuffer) {
        state.visibleCumulative += state.streamBuffer;
        state.streamBuffer = '';
    }

    safePostMessage(port, { done: true, final: state.visibleCumulative, think: state.thinkBuffer || '' }, isDisconnected);
}
