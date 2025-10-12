(function () {
    // Storage helpers for content script, exposed as window.etr_storage
    const DEFAULT_SERVICE_TYPE = 'ollama';
    const DEFAULT_SOURCE_LANG = 'zh';
    const DEFAULT_TARGET_LANG = 'en';
    const DEFAULT_PROMPT_LANGUAGE = 'zh';

    const PROMPT_TEMPLATES = {
        'zh': [
            '你是一位专业翻译。将以下文本翻译为 **{{targetLangName}}**，并完美保留原始格式。直接输出译文，不要添加任何额外内容。',
            '---',
            '{{text}}'
        ].join('\n'),
        'en': [
            'Translate to **{{targetLangName}}**. Preserve original formatting. Output only the translation.',
            '---',
            '{{text}}'
        ].join('\n'),
        'ja': [
            'あなたはプロの翻訳者です。以下のテキストを **{{targetLangName}}** に翻訳し、元のフォーマットを完全に保持してください。翻訳のみを出力し、追加のコンテンツは含めないでください。',
            '---',
            '{{text}}'
        ].join('\n')
    };

    const getDefaultPromptTemplate = (language = DEFAULT_PROMPT_LANGUAGE) => {
        return PROMPT_TEMPLATES[language] || PROMPT_TEMPLATES[DEFAULT_PROMPT_LANGUAGE];
    };

    const DEFAULT_PROMPT_TEMPLATE = getDefaultPromptTemplate();

    const DEFAULT_OLLAMA_SETTINGS = {
        model: 'llama3:latest',
        apiEndpoint: 'http://localhost:11434',
        requestTemplate: '',
        extraHeaders: '',
        min_p: 0,
        presence_penalty: 0,
        enable_thinking: false
    };

    const DEFAULT_OPENAI_SETTINGS = {
        model: 'gpt-4o-mini',
        apiEndpoint: 'https://api.openai.com/v1/chat/completions',
        apiKey: '',
        requestTemplate: '',
        extraHeaders: '',
        min_p: 0,
        presence_penalty: 0,
        enable_thinking: false
    };

    const STORAGE_KEYS = [
        'serviceType',
        'sourceLang',
        'targetLang',
        'ollamaSettings',
        'openaiSettings',
        'min_p',
        'presence_penalty',
        'enable_thinking',
        'debugMode',
        'isAutoTranslateEnabled',
        'enableSelectionTooltip',
        'promptTemplate',
        'model',
        'apiEndpoint',
        'apiKey',
        'requestTemplate',
        'extraHeaders'
    ];

    const extensionAPI = (() => {
        if (typeof chrome !== 'undefined' && chrome) return chrome;
        if (typeof browser !== 'undefined' && browser) return browser;
        return null;
    })();

    const STORAGE_PREFIX = 'etranslate:';

    function resolveStorageArea(preferred = 'sync') {
        if (!extensionAPI || !extensionAPI.storage) return null;
        if (preferred && extensionAPI.storage[preferred] && typeof extensionAPI.storage[preferred].get === 'function') {
            return extensionAPI.storage[preferred];
        }
        if (extensionAPI.storage.local && typeof extensionAPI.storage.local.get === 'function') {
            return extensionAPI.storage.local;
        }
        return null;
    }

    const deriveSettingsFromStorage = (raw = {}) => {
        const rawType = typeof raw.serviceType === 'string' ? raw.serviceType.toLowerCase() : DEFAULT_SERVICE_TYPE;
        const serviceType = (rawType === 'openai' || rawType === 'openapi') ? 'openai' : 'ollama';

        const storedOllama = (raw.ollamaSettings && typeof raw.ollamaSettings === 'object') ? raw.ollamaSettings : {};
        const storedOpenai = (raw.openaiSettings && typeof raw.openaiSettings === 'object') ? raw.openaiSettings : {};

        const ollama = Object.assign({}, DEFAULT_OLLAMA_SETTINGS, storedOllama);
        const openai = Object.assign({}, DEFAULT_OPENAI_SETTINGS, storedOpenai);

        if (raw.model) {
            if (serviceType === 'openai') {
                openai.model = raw.model;
            } else {
                ollama.model = raw.model;
            }
        }

        if (raw.apiEndpoint) {
            if (serviceType === 'openai') {
                openai.apiEndpoint = raw.apiEndpoint;
            } else {
                ollama.apiEndpoint = raw.apiEndpoint;
            }
        }

        if (raw.apiKey) {
            openai.apiKey = raw.apiKey;
        }

        if (raw.requestTemplate) {
            if (serviceType === 'openai') {
                openai.requestTemplate = raw.requestTemplate;
            } else {
                ollama.requestTemplate = raw.requestTemplate;
            }
        }

        if (raw.extraHeaders) {
            if (!openai.extraHeaders) {
                openai.extraHeaders = raw.extraHeaders;
            }
            if (serviceType === 'ollama' && !ollama.extraHeaders) {
                ollama.extraHeaders = raw.extraHeaders;
            }
        }

        // backwards-compatible simple keys
        if (typeof raw.min_p !== 'undefined') {
            if (!('min_p' in ollama)) ollama.min_p = raw.min_p;
            if (!('min_p' in openai)) openai.min_p = raw.min_p;
        }
        if (typeof raw.presence_penalty !== 'undefined') {
            if (!('presence_penalty' in ollama)) ollama.presence_penalty = raw.presence_penalty;
            if (!('presence_penalty' in openai)) openai.presence_penalty = raw.presence_penalty;
        }
        if (typeof raw.enable_thinking !== 'undefined') {
            if (!('enable_thinking' in ollama)) ollama.enable_thinking = raw.enable_thinking;
            if (!('enable_thinking' in openai)) openai.enable_thinking = raw.enable_thinking;
        }

        const sourceLang = raw.sourceLang || DEFAULT_SOURCE_LANG;
        const targetLang = raw.targetLang || DEFAULT_TARGET_LANG;
        const promptLanguage = raw.promptLanguage || DEFAULT_PROMPT_LANGUAGE;
        const isAutoTranslateEnabled = !!raw.isAutoTranslateEnabled;
        const enableSelectionTooltip = (typeof raw.enableSelectionTooltip === 'undefined') ? true : !!raw.enableSelectionTooltip;
        const storedTemplate = (typeof raw.promptTemplate === 'string') ? raw.promptTemplate : '';
        const sanitizedTemplate = storedTemplate ? storedTemplate.replace(/\r\n/g, '\n') : '';
        const promptTemplate = sanitizedTemplate || DEFAULT_PROMPT_TEMPLATE;
        const debugMode = !!raw.debugMode;

        ollama.promptTemplate = promptTemplate;
        openai.promptTemplate = promptTemplate;
        const active = serviceType === 'openai' ? openai : ollama;

        return {
            serviceType,
            sourceLang,
            targetLang,
            promptLanguage,
            promptTemplate,
            active,
            ollama,
            openai,
            isAutoTranslateEnabled,
            enableSelectionTooltip,
            debugMode
        };
    };

    function storageGetFallback(keys, callback) {
        try {
            if (window && window.etr_shared_storage && typeof window.etr_shared_storage.storageGetFallback === 'function') {
                return window.etr_shared_storage.storageGetFallback(keys, callback);
            }
        } catch (e) { /* ignore and fallback to local implementation below */ }

        try {
            const result = {};
            if (typeof localStorage === 'undefined') {
                if (Array.isArray(keys)) {
                    keys.forEach((key) => { result[key] = undefined; });
                } else if (typeof keys === 'object' && keys !== null) {
                    Object.keys(keys).forEach((key) => { result[key] = keys[key]; });
                } else if (typeof keys === 'string') {
                    result[keys] = undefined;
                }
                setTimeout(() => callback(result), 0);
                return;
            }

            const readKey = (key, defaultValue) => {
                try {
                    const raw = localStorage.getItem(STORAGE_PREFIX + key);
                    if (raw == null) return defaultValue;
                    try { return JSON.parse(raw); } catch (e) { return raw; }
                } catch (err) {
                    console.warn('localStorage 读取键失败:', key, err);
                    return defaultValue;
                }
            };

            if (Array.isArray(keys)) {
                keys.forEach((key) => { result[key] = readKey(key, undefined); });
            } else if (typeof keys === 'string') {
                result[keys] = readKey(keys, undefined);
            } else if (keys && typeof keys === 'object') {
                Object.keys(keys).forEach((key) => { result[key] = readKey(key, keys[key]); });
            }

            setTimeout(() => callback(result), 0);
        } catch (err) {
            console.warn('localStorage 回退读取失败:', err);
            setTimeout(() => callback({}), 0);
        }
    }

    function storageSetFallback(obj, callback) {
        try {
            if (window && window.etr_shared_storage && typeof window.etr_shared_storage.storageSetFallback === 'function') {
                return window.etr_shared_storage.storageSetFallback(obj, callback);
            }
        } catch (e) { /* ignore and fallback below */ }

        try {
            if (typeof localStorage !== 'undefined') {
                Object.keys(obj).forEach((key) => {
                    try {
                        localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(obj[key]));
                    } catch (err) {
                        try { localStorage.setItem(STORAGE_PREFIX + key, String(obj[key])); } catch (e) { /* ignore */ }
                    }
                });
            }
        } catch (err) {
            console.warn('localStorage 回退写入失败:', err);
        } finally {
            if (typeof callback === 'function') setTimeout(callback, 0);
        }
    }

    function storageGet(area, keys, callback) {
        const storageArea = resolveStorageArea(area);
        if (storageArea) {
            let called = false;
            try {
                storageArea.get(keys, (res) => {
                    if (called) return;
                    called = true;
                    try {
                        const lastError = extensionAPI && extensionAPI.runtime && extensionAPI.runtime.lastError;
                        if (lastError) {
                            console.warn('chrome.storage.' + (storageArea === extensionAPI.storage.local ? 'local' : area) + '.get 出错，回退到 localStorage:', lastError);
                            storageGetFallback(keys, callback);
                            return;
                        }
                    } catch (errAccess) {
                        console.warn('访问 extensionAPI.runtime.lastError 时异常，回退到 localStorage:', errAccess);
                        storageGetFallback(keys, callback);
                        return;
                    }

                    try {
                        if (typeof callback === 'function') callback(res || {});
                    } catch (cbErr) {
                        console.warn('storageGet 回调执行时出错:', cbErr);
                    }
                });

                const fallbackTimeout = setTimeout(() => {
                    if (!called) {
                        called = true;
                        console.warn('chrome.storage.' + (storageArea === extensionAPI.storage.local ? 'local' : area) + '.get 超时，回退到 localStorage');
                        storageGetFallback(keys, callback);
                    }
                }, 300);

                return;
            } catch (err) {
                console.warn('chrome.storage.' + (storageArea === extensionAPI.storage.local ? 'local' : area) + '.get 异常，回退到 localStorage:', err);
            }
        }

        storageGetFallback(keys, callback);
    }

    function storageSet(area, obj, callback) {
        const storageArea = resolveStorageArea(area);
        if (storageArea) {
            let called = false;
            try {
                storageArea.set(obj, () => {
                    if (called) return;
                    called = true;
                    try {
                        const lastError = extensionAPI && extensionAPI.runtime && extensionAPI.runtime.lastError;
                        if (lastError) {
                            console.warn('chrome.storage.' + (storageArea === extensionAPI.storage.local ? 'local' : area) + '.set 出错，回退到 localStorage:', lastError);
                            storageSetFallback(obj, callback);
                            return;
                        }
                    } catch (errAccess) {
                        console.warn('访问 extensionAPI.runtime.lastError 时异常，回退到 localStorage:', errAccess);
                        storageSetFallback(obj, callback);
                        return;
                    }

                    try { if (typeof callback === 'function') callback(); } catch (cbErr) { console.warn('storageSet 回调执行时出错:', cbErr); }
                });

                setTimeout(() => {
                    if (!called) {
                        called = true;
                        console.warn('chrome.storage.' + (storageArea === extensionAPI.storage.local ? 'local' : area) + '.set 超时，回退到 localStorage');
                        storageSetFallback(obj, callback);
                    }
                }, 300);

                return;
            } catch (err) {
                console.warn('chrome.storage.' + (storageArea === extensionAPI.storage.local ? 'local' : area) + '.set 异常，回退到 localStorage:', err);
            }
        }

        storageSetFallback(obj, callback);
    }

    const fetchActiveSettings = (callback) => {
        try {
            storageGet('sync', STORAGE_KEYS, (raw) => {
                try {
                    callback(deriveSettingsFromStorage(raw || {}));
                } catch (innerErr) {
                    console.warn('解析配置失败:', innerErr);
                    callback(deriveSettingsFromStorage({}));
                }
            });
        } catch (err) {
            console.warn('读取配置失败:', err);
            callback(deriveSettingsFromStorage({}));
        }
    };

    // cached helper
    let cachedSettings = null;
    let settingsCacheTime = 0;
    const SETTINGS_CACHE_DURATION = 5000;

    const fetchActiveSettingsCached = (callback) => {
        const now = Date.now();
        if (cachedSettings && (now - settingsCacheTime) < SETTINGS_CACHE_DURATION) {
            callback(cachedSettings);
            return;
        }
        fetchActiveSettings((settings) => {
            cachedSettings = settings;
            settingsCacheTime = now;
            callback(settings);
        });
    };

    window.etr_storage = {
        storageGet,
        storageSet,
        storageGetFallback,
        storageSetFallback,
        fetchActiveSettings,
        fetchActiveSettingsCached,
        deriveSettingsFromStorage
    };
})();
