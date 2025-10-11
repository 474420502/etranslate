// fixed.js - 不会频繁变动的通用函数与常量

export const DEFAULT_COMMON_SETTINGS = {
    serviceType: 'ollama',
    sourceLang: 'zh',
    targetLang: 'en'
};

export const DEFAULT_OLLAMA_SETTINGS = {
    model: 'llama3:latest',
    apiEndpoint: 'http://localhost:11434',
    requestTemplate: '',
    extraHeaders: '',
    temperature: 0.90,
    top_k: 128,
    top_p: 0.7,
    num_ctx: 32768,
    num_predict: 12800
};

export const DEFAULT_OPENAI_SETTINGS = {
    model: 'gpt-4o-mini',
    apiEndpoint: 'https://api.openai.com/v1/chat/completions',
    apiKey: '',
    requestTemplate: '',
    extraHeaders: '',
    temperature: 0.90,
    top_k: 128,
    top_p: 0.7,
    num_ctx: 32768,
    num_predict: 12800
};

export const DEFAULT_PROMPT_TEMPLATE = [
    'Translator is a professional translator.',
    'Identify the input language automatically.',
    'Only output the translated text without additional explanation.',
    'Translate to Target Language Perfectly: {{targetLangName}}',
    'Source text:',
    '{{text}}'
].join('\n');

export const MIN_NUM_PREDICT = 512;

const REASONING_MODEL_HINTS = [
    'deepseek-r1',
    'deepseek-r0',
    'deepseek-reasoner',
    'o1',
    'o3',
    'o4',
    'reason',
    'think',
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

export function isReasoningModel(modelName) {
    if (!modelName) return false;
    const lowered = String(modelName).toLowerCase();
    return REASONING_MODEL_HINTS.some((hint) => lowered.includes(hint));
}

export function estimateTokenCount(text) {
    if (!text) return 0;
    const normalized = String(text).replace(/\s+/g, ' ').trim();
    if (!normalized) return 0;
    const asciiMatches = normalized.match(/[\x00-\x7F]/g);
    const asciiCount = asciiMatches ? asciiMatches.length : 0;
    const nonAsciiCount = normalized.length - asciiCount;
    const asciiTokens = asciiCount / 4; // 粗略估计: 4 个 ASCII 字符约等于 1 token
    const nonAsciiTokens = nonAsciiCount * 1.05; // 汉字或其他非 ASCII 字符通常接近 1 token
    return Math.max(1, Math.ceil(asciiTokens + nonAsciiTokens));
}

export function computeAdaptiveNumPredict({
    originalText,
    baseNumPredict,
    numCtx,
    model
} = {}) {
    const tokenCount = estimateTokenCount(originalText);
    const reasoning = isReasoningModel(model);
    const baseCap = (Number.isFinite(baseNumPredict) && baseNumPredict > 0)
        ? Math.max(MIN_NUM_PREDICT, Math.round(baseNumPredict))
        : Infinity;

    const translationAllowance = Math.ceil(tokenCount * (reasoning ? 1.25 : 1.1));
    const reasoningAllowance = reasoning
        ? Math.max(512, Math.ceil(tokenCount * 0.85))
        : Math.max(128, Math.ceil(tokenCount * 0.25));

    let desired = Math.max(MIN_NUM_PREDICT, translationAllowance + reasoningAllowance);

    if (Number.isFinite(numCtx) && numCtx > 0) {
        const promptReserve = Math.ceil(tokenCount * (reasoning ? 1.2 : 1.05)) + (reasoning ? 320 : 160);
        const available = Math.max(MIN_NUM_PREDICT, numCtx - promptReserve);
        const ctxCap = Math.max(MIN_NUM_PREDICT, Math.min(available, numCtx - 64));
        desired = Math.min(desired, ctxCap);
    }

    desired = Math.min(desired, baseCap);

    return Math.max(MIN_NUM_PREDICT, Math.round(desired));
}

export const DEFAULT_SETTINGS = {
    model: DEFAULT_OLLAMA_SETTINGS.model,
    sourceLang: DEFAULT_COMMON_SETTINGS.sourceLang,
    targetLang: DEFAULT_COMMON_SETTINGS.targetLang,
    apiEndpoint: DEFAULT_OLLAMA_SETTINGS.apiEndpoint,
    serviceType: DEFAULT_COMMON_SETTINGS.serviceType,
    extraHeaders: DEFAULT_OLLAMA_SETTINGS.extraHeaders,
    apiKey: DEFAULT_OPENAI_SETTINGS.apiKey,
    requestTemplate: DEFAULT_OPENAI_SETTINGS.requestTemplate,
    temperature: DEFAULT_OLLAMA_SETTINGS.temperature,
    top_k: DEFAULT_OLLAMA_SETTINGS.top_k,
    top_p: DEFAULT_OLLAMA_SETTINGS.top_p,
    num_ctx: DEFAULT_OLLAMA_SETTINGS.num_ctx,
    num_predict: DEFAULT_OLLAMA_SETTINGS.num_predict,
    promptTemplate: DEFAULT_PROMPT_TEMPLATE
};

const extensionAPI = (() => {
    if (typeof chrome !== 'undefined' && chrome) return chrome;
    if (typeof browser !== 'undefined' && browser) return browser;
    return null;
})();

const STORAGE_FALLBACK_PREFIX = 'etranslate:settings:';

function getStorageArea(preferred = 'sync') {
    if (!extensionAPI || !extensionAPI.storage) return null;
    if (preferred && extensionAPI.storage[preferred] && typeof extensionAPI.storage[preferred].get === 'function') {
        return extensionAPI.storage[preferred];
    }
    if (extensionAPI.storage.local && typeof extensionAPI.storage.local.get === 'function') {
        return extensionAPI.storage.local;
    }
    return null;
}

function readFromLocalFallback(keys) {
    const output = {};
    if (typeof localStorage === 'undefined') {
        if (Array.isArray(keys)) {
            keys.forEach((key) => { output[key] = undefined; });
        } else if (typeof keys === 'object' && keys !== null) {
            Object.keys(keys).forEach((key) => { output[key] = keys[key]; });
        }
        return output;
    }

    const readKey = (key, defaultValue) => {
        try {
            const raw = localStorage.getItem(STORAGE_FALLBACK_PREFIX + key);
            if (raw == null) return defaultValue;
            try {
                return JSON.parse(raw);
            } catch (e) {
                return raw;
            }
        } catch (e) {
            console.warn('读取本地备用存储失败:', key, e);
            return defaultValue;
        }
    };

    if (Array.isArray(keys)) {
        keys.forEach((key) => {
            output[key] = readKey(key, undefined);
        });
    } else if (typeof keys === 'string') {
        output[keys] = readKey(keys, undefined);
    } else if (keys && typeof keys === 'object') {
        Object.entries(keys).forEach(([key, defaultValue]) => {
            output[key] = readKey(key, defaultValue);
        });
    }

    return output;
}

function safeStorageGet(keys) {
    return new Promise((resolve) => {
        const area = getStorageArea('sync');
        if (area) {
            try {
                area.get(keys, (result) => {
                    const lastErr = extensionAPI && extensionAPI.runtime && extensionAPI.runtime.lastError;
                    if (lastErr) {
                        console.warn('chrome.storage 读取失败，使用备用存储:', lastErr);
                        resolve(readFromLocalFallback(keys));
                        return;
                    }
                    resolve(result || {});
                });
                return;
            } catch (err) {
                console.warn('chrome.storage 读取异常，使用备用存储:', err);
            }
        }

        resolve(readFromLocalFallback(keys));
    });
}

export function sanitizeBaseUrl(url) {
    try {
        const trimmed = (url || '').trim();
        if (!trimmed) return DEFAULT_OLLAMA_SETTINGS.apiEndpoint;
        const normalized = trimmed.replace(/\/$/, '');
        // 验证是否有效 URL
        new URL(normalized);
        return normalized;
    } catch (e) {
        console.warn('提供的 apiBaseUrl 无效，使用默认值。');
        return DEFAULT_OLLAMA_SETTINGS.apiEndpoint;
    }
}

export function resolveFetchUrl(settings) {
    const { apiEndpoint, serviceType } = settings;
    const normalizedType = (serviceType && typeof serviceType === 'string' && serviceType.toLowerCase() === 'openapi')
        ? 'openai'
        : (serviceType && typeof serviceType === 'string' && serviceType.toLowerCase() === 'openai' ? 'openai' : 'ollama');

    let endpoint = (apiEndpoint || '').trim();

    if (!endpoint) {
        endpoint = normalizedType === 'ollama' ? DEFAULT_OLLAMA_SETTINGS.apiEndpoint : DEFAULT_OPENAI_SETTINGS.apiEndpoint;
    }

    try {
        const url = new URL(endpoint);

        if (url.pathname === '/' || url.pathname === '') {
            if (normalizedType === 'ollama') {
                url.pathname = '/api/generate';
            } else if (normalizedType === 'openai') {
                url.pathname = '/v1/chat/completions';
            }
        }

        if (normalizedType === 'openai' && url.pathname === '/v1') {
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


export function buildPrompt(text, targetLang, sourceLang, template) {
    const langDisplay = (lang, { defaultLabel } = {}) => {
        if (!lang) return defaultLabel || '';
        const normalized = String(lang);
        if (normalized === 'auto') return 'Auto-detected language';
        if (normalized === 'zh' || normalized === 'zh-CN') return 'Simplified Chinese';
        if (normalized === 'zh-TW' || normalized === 'zh-Hant') return 'Traditional Chinese';
        if (normalized === 'en') return 'English';
        if (normalized === 'ja') return 'Japanese';
        return normalized;
    };

    const normalizedText = text == null ? '' : String(text);
    const normalizedSource = sourceLang == null ? '' : String(sourceLang);
    const normalizedTarget = targetLang == null ? '' : String(targetLang);

    const targetName = langDisplay(normalizedTarget, { defaultLabel: 'the target language' }) || 'the target language';
    const sourceName = langDisplay(normalizedSource, { defaultLabel: 'Auto-detected language' }) || 'Auto-detected language';

    const rawTemplate = (typeof template === 'string' && template.trim()) ? template : DEFAULT_PROMPT_TEMPLATE;
    const normalizedTemplate = rawTemplate.replace(/\r\n/g, '\n');

    const placeholderValues = {
        text: normalizedText,
        sourceLang: normalizedSource,
        sourceLangName: sourceName,
        targetLang: normalizedTarget,
        targetLangName: targetName,
        newline: '\n'
    };

    const replaced = normalizedTemplate.replace(/\{\{\s*(text|sourceLang|sourceLangName|targetLang|targetLangName|newline)\s*\}\}/g, (match, key) => {
        const value = placeholderValues[key];
        return value != null ? value : '';
    });

    let output = replaced;
    if (!/\{\{\s*text\s*\}\}/.test(normalizedTemplate) && normalizedText) {
        if (!output.endsWith('\n')) {
            output += '\n';
        }
        output += normalizedText;
    }

    return output;
}

// export function buildPrompt(text, targetLang, sourceLang) {
//     const langDisplay = (lang) => {
//         if (!lang) return 'the target language';
//         if (lang === 'zh' || lang === 'zh-CN') return 'Simplified Chinese';
//         if (lang === 'zh-TW' || lang === 'zh-Hant') return 'Traditional Chinese';
//         if (lang === 'en') return 'English';
//         if (lang === 'ja') return 'Japanese';
//         return lang;
//     };

//     const targetName = langDisplay(targetLang);

//     const res = `You are an expert translator.

// Return only a single JSON object and nothing else. The JSON must follow this template:
// [
//     { "tr_content": "...", "score": 0 },
//     { "tr_content": "...", "score": 0 },
//     { "tr_content": "...", "score": 0 }
// ]


// Instructions:
// - Identify the input language automatically.
// - Provide exactly three distinct translation options inside the "translations" array, preserving the original meaning and order of ideas.
// - For each option, set "tr_content" to the translation text in the target language and "score" to an integer between 0 and 100 reflecting accuracy and fluency.
// - "score" should reflect both accuracy and fluency.
// Target Language: ${targetName}

// Source text:
// ${text}`;

//     return res;
// }

export async function loadSettings() {
    const keys = [
        'serviceType',
        'sourceLang',
        'targetLang',
        'ollamaSettings',
        'openaiSettings',
        'model',
        'apiEndpoint',
        'apiKey',
        'requestTemplate',
        'extraHeaders',
        'temperature',
        'top_k',
        'top_p',
        'num_ctx',
        'num_predict',
        'promptTemplate'
    ];

    const result = await safeStorageGet(keys);

    const rawType = typeof result.serviceType === 'string' ? result.serviceType.toLowerCase() : DEFAULT_COMMON_SETTINGS.serviceType;
    const serviceType = (rawType === 'openai' || rawType === 'openapi') ? 'openai' : 'ollama';

    const storedOllama = (result.ollamaSettings && typeof result.ollamaSettings === 'object') ? result.ollamaSettings : {};
    const storedOpenai = (result.openaiSettings && typeof result.openaiSettings === 'object') ? result.openaiSettings : {};

    const ollamaSettings = Object.assign({}, DEFAULT_OLLAMA_SETTINGS, storedOllama);
    const openaiSettings = Object.assign({}, DEFAULT_OPENAI_SETTINGS, storedOpenai);

    if (result.model) {
        if (serviceType === 'openai') {
            openaiSettings.model = result.model;
        } else {
            ollamaSettings.model = result.model;
        }
    }

    if (result.apiEndpoint) {
        if (serviceType === 'openai') {
            openaiSettings.apiEndpoint = result.apiEndpoint;
        } else {
            ollamaSettings.apiEndpoint = result.apiEndpoint;
        }
    }

    if (result.apiKey) {
        openaiSettings.apiKey = result.apiKey;
    }

    if (result.requestTemplate) {
        if (serviceType === 'openai') {
            openaiSettings.requestTemplate = result.requestTemplate;
        } else {
            ollamaSettings.requestTemplate = result.requestTemplate;
        }
    }

    if (result.extraHeaders) {
        if (!openaiSettings.extraHeaders) {
            openaiSettings.extraHeaders = result.extraHeaders;
        }
        if (serviceType === 'ollama' && !ollamaSettings.extraHeaders) {
            ollamaSettings.extraHeaders = result.extraHeaders;
        }
    }

    const propagateNumeric = (value, fallback) => {
        if (value === null || value === undefined || value === '') return fallback;
        const num = Number(value);
        return Number.isFinite(num) ? num : fallback;
    };

    if (result.temperature !== undefined) {
        if (serviceType === 'openai') {
            const val = propagateNumeric(result.temperature, openaiSettings.temperature);
            openaiSettings.temperature = Math.min(2, Math.max(0, val));
        } else {
            const val = propagateNumeric(result.temperature, ollamaSettings.temperature);
            ollamaSettings.temperature = Math.min(2, Math.max(0, val));
        }
    }
    if (result.top_k !== undefined) {
        if (serviceType === 'openai') {
            const val = propagateNumeric(result.top_k, openaiSettings.top_k);
            openaiSettings.top_k = Math.max(1, Math.round(val));
        } else {
            const val = propagateNumeric(result.top_k, ollamaSettings.top_k);
            ollamaSettings.top_k = Math.max(1, Math.round(val));
        }
    }
    if (result.top_p !== undefined) {
        if (serviceType === 'openai') {
            const val = propagateNumeric(result.top_p, openaiSettings.top_p);
            openaiSettings.top_p = Math.min(1, Math.max(0, val));
        } else {
            const val = propagateNumeric(result.top_p, ollamaSettings.top_p);
            ollamaSettings.top_p = Math.min(1, Math.max(0, val));
        }
    }
    if (result.num_ctx !== undefined) {
        if (serviceType === 'openai') {
            const val = propagateNumeric(result.num_ctx, openaiSettings.num_ctx);
            openaiSettings.num_ctx = Math.max(1, Math.round(val));
        } else {
            const val = propagateNumeric(result.num_ctx, ollamaSettings.num_ctx);
            ollamaSettings.num_ctx = Math.max(1, Math.round(val));
        }
    }
    if (result.num_predict !== undefined) {
        if (serviceType === 'openai') {
            const val = propagateNumeric(result.num_predict, openaiSettings.num_predict);
            if (!Number.isFinite(val)) {
                // keep existing value as-is
            } else if (val <= 0) {
                openaiSettings.num_predict = 0;
            } else {
                openaiSettings.num_predict = Math.max(MIN_NUM_PREDICT, Math.round(val));
            }
        } else {
            const val = propagateNumeric(result.num_predict, ollamaSettings.num_predict);
            if (!Number.isFinite(val)) {
                // keep existing value as-is
            } else if (val <= 0) {
                ollamaSettings.num_predict = 0;
            } else {
                ollamaSettings.num_predict = Math.max(MIN_NUM_PREDICT, Math.round(val));
            }
        }
    }

    const storedTemplate = typeof result.promptTemplate === 'string' ? result.promptTemplate : '';
    const sanitizedTemplate = storedTemplate ? storedTemplate.replace(/\r\n/g, '\n') : '';
    const promptTemplate = sanitizedTemplate || DEFAULT_PROMPT_TEMPLATE;

    ollamaSettings.promptTemplate = promptTemplate;
    openaiSettings.promptTemplate = promptTemplate;

    const activeSettings = serviceType === 'openai' ? openaiSettings : ollamaSettings;
    const fallbackSettings = serviceType === 'openai' ? DEFAULT_OPENAI_SETTINGS : DEFAULT_OLLAMA_SETTINGS;

    return {
        serviceType,
        sourceLang: result.sourceLang || DEFAULT_COMMON_SETTINGS.sourceLang,
        targetLang: result.targetLang || DEFAULT_COMMON_SETTINGS.targetLang,
        model: activeSettings.model || DEFAULT_OLLAMA_SETTINGS.model,
        apiEndpoint: activeSettings.apiEndpoint || (serviceType === 'openai' ? DEFAULT_OPENAI_SETTINGS.apiEndpoint : DEFAULT_OLLAMA_SETTINGS.apiEndpoint),
        apiKey: activeSettings.apiKey || '',
        requestTemplate: activeSettings.requestTemplate || '',
        extraHeaders: activeSettings.extraHeaders || '',
        temperature: propagateNumeric(activeSettings.temperature, fallbackSettings.temperature),
        top_k: propagateNumeric(activeSettings.top_k, fallbackSettings.top_k),
        top_p: propagateNumeric(activeSettings.top_p, fallbackSettings.top_p),
        num_ctx: propagateNumeric(activeSettings.num_ctx, fallbackSettings.num_ctx),
        num_predict: propagateNumeric(activeSettings.num_predict, fallbackSettings.num_predict),
        promptTemplate,
        ollamaSettings,
        openaiSettings
    };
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
                    // send incremental think updates so UI can show internal info while streaming
                    try {
                        safePostMessage(port, { think: state.thinkBuffer }, isDisconnected);
                    } catch (e) {
                        // ignore send errors
                    }
                }
                break;
            }

            state.thinkBuffer += state.streamBuffer.slice(0, endIdx);
            state.streamBuffer = state.streamBuffer.slice(endIdx + '</think>'.length);
            // send think update after closing tag as well
            try {
                safePostMessage(port, { think: state.thinkBuffer }, isDisconnected);
            } catch (e) { }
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
            if (isOpenAI) {
                let finalContent = '';
                const choices = Array.isArray(payload.choices) ? payload.choices : [];
                choices.forEach((choice) => {
                    if (choice && choice.message && typeof choice.message.content === 'string') {
                        finalContent += choice.message.content;
                    } else if (choice && typeof choice.text === 'string') {
                        finalContent += choice.text;
                    }
                });
                if (!finalContent && typeof payload.result === 'string') {
                    finalContent = payload.result;
                }
                if (!finalContent && typeof payload.output_text === 'string') {
                    finalContent = payload.output_text;
                }
                if (!finalContent && typeof payload.data === 'string') {
                    finalContent = payload.data;
                }
                if (finalContent) {
                    state.visibleCumulative += finalContent;
                }
                if (state.streamBuffer) {
                    state.visibleCumulative += state.streamBuffer;
                    state.streamBuffer = '';
                }
                const thinkText = typeof payload.think === 'string' ? payload.think : state.thinkBuffer || '';
                safePostMessage(port, { done: true, final: state.visibleCumulative, think: thinkText }, isDisconnected);
                return;
            }

            if (payload.response) {
                processStreamChunk(port, state, payload.response, isDisconnected);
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
            // ignore
        }
    }

    if (state.streamBuffer) {
        state.visibleCumulative += state.streamBuffer;
        state.streamBuffer = '';
    }

    safePostMessage(port, { done: true, final: state.visibleCumulative, think: state.thinkBuffer || '' }, isDisconnected);
}
