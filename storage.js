(function () {
    // Storage helpers for content script, exposed as window.etr_storage
    const DEFAULT_SERVICE_TYPE = 'ollama';
    const DEFAULT_SOURCE_LANG = 'zh';
    const DEFAULT_TARGET_LANG = 'en';
    const DEFAULT_PROMPT_LANGUAGE = 'zh';

    // Prefer shared constants injected from constants.js (loaded via manifest or background fetch)
    const _etr = (typeof globalThis !== 'undefined' && globalThis.etr_constants) ? globalThis.etr_constants : null;
    const PROMPT_TEMPLATES = _etr && _etr.PROMPT_TEMPLATES ? _etr.PROMPT_TEMPLATES : {
        zh: ['{{text}}'].join('\n'),
        en: ['{{text}}'].join('\n'),
        ja: ['{{text}}'].join('\n')
    };

    const getDefaultPromptTemplate = (language = DEFAULT_PROMPT_LANGUAGE) => {
        if (_etr && typeof _etr.getDefaultPromptTemplate === 'function') return _etr.getDefaultPromptTemplate(language);
        return PROMPT_TEMPLATES[language] || PROMPT_TEMPLATES[DEFAULT_PROMPT_LANGUAGE];
    };

    const DEFAULT_PROMPT_TEMPLATE = getDefaultPromptTemplate();

    // Prefer shared defaults from constants.js when available
    const DEFAULT_OLLAMA_SETTINGS = _etr && _etr.DEFAULT_OLLAMA_SETTINGS ? _etr.DEFAULT_OLLAMA_SETTINGS : {
        model: 'llama3:latest',
        apiEndpoint: 'http://localhost:11434',
        requestTemplate: '',
        extraHeaders: '',
        min_p: 0,
        presence_penalty: 0,
        enable_thinking: false
    };

    const DEFAULT_OPENAI_SETTINGS = _etr && _etr.DEFAULT_OPENAI_SETTINGS ? _etr.DEFAULT_OPENAI_SETTINGS : {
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
        const MAX_RETRIES = 3;
        const RETRY_BASE_MS = 150; // exponential backoff base

        const isTransientError = (err) => {
            if (!err) return false;
            const msg = (typeof err.message === 'string') ? err.message : String(err);
            // common transient extension errors
            return /Extension context invalidated|Context invalidated|Could not establish connection|Timed out/i.test(msg);
        };

        const tryArea = (areaName, attempt, finalCallback) => {
            const storageArea = resolveStorageArea(areaName);
            if (!storageArea) {
                return finalCallback(new Error('no-area'));
            }

            let called = false;
            try {
                storageArea.get(keys, (res) => {
                    if (called) return;
                    called = true;
                    try {
                        const lastError = extensionAPI && extensionAPI.runtime && extensionAPI.runtime.lastError;
                        if (lastError) {
                            if (isTransientError(lastError) && attempt < MAX_RETRIES) {
                                const delay = RETRY_BASE_MS * Math.pow(2, attempt);
                                console.warn(`chrome.storage.${areaName}.get transient error, retrying in ${delay}ms:`, lastError);
                                setTimeout(() => tryArea(areaName, attempt + 1, finalCallback), delay);
                                return;
                            }
                            // non-transient or retries exhausted
                            console.warn('chrome.storage.' + (storageArea === extensionAPI.storage.local ? 'local' : areaName) + '.get 出错，' + (attempt < MAX_RETRIES ? '重试失败，' : '') + '回退到下一个方案:', lastError);
                            return finalCallback(lastError);
                        }
                    } catch (errAccess) {
                        console.warn('访问 extensionAPI.runtime.lastError 时异常:', errAccess);
                        if (attempt < MAX_RETRIES) {
                            const delay = RETRY_BASE_MS * Math.pow(2, attempt);
                            setTimeout(() => tryArea(areaName, attempt + 1, finalCallback), delay);
                            return;
                        }
                        return finalCallback(errAccess);
                    }

                    try {
                        if (typeof finalCallback === 'function') finalCallback(null, res || {});
                    } catch (cbErr) {
                        console.warn('storageGet 回调执行时出错:', cbErr);
                        finalCallback(cbErr);
                    }
                });

                // overall per-attempt timeout
                const fallbackTimeout = setTimeout(() => {
                    if (!called) {
                        called = true;
                        console.warn('chrome.storage.' + areaName + '.get 超时，' + (attempt < MAX_RETRIES ? '将重试' : '回退'), attempt);
                        if (attempt < MAX_RETRIES) {
                            setTimeout(() => tryArea(areaName, attempt + 1, finalCallback), RETRY_BASE_MS * Math.pow(2, attempt));
                            return;
                        }
                        return finalCallback(new Error('timeout'));
                    }
                }, 500);

                return;
            } catch (err) {
                console.warn('chrome.storage.' + areaName + '.get 异常:', err);
                if (isTransientError(err) && attempt < MAX_RETRIES) {
                    const delay = RETRY_BASE_MS * Math.pow(2, attempt);
                    setTimeout(() => tryArea(areaName, attempt + 1, finalCallback), delay);
                    return;
                }
                return finalCallback(err);
            }
        };

        // Try preferred area first (usually 'sync'), then fall back to 'local', then to localStorage
        tryArea(area, 0, (err, res) => {
            if (!err) {
                try { if (typeof callback === 'function') callback(res); } catch (cbErr) { console.warn('storageGet 外部回调出错:', cbErr); }
                return;
            }

            // If error but we were not already on local, try local area next
            if (area !== 'local') {
                console.info('尝试使用 local 存储区，因为在', area, '中读取失败:', err && err.message ? err.message : err);
                tryArea('local', 0, (err2, res2) => {
                    if (!err2) {
                        try { if (typeof callback === 'function') callback(res2); } catch (cbErr) { console.warn('storageGet 外部回调出错:', cbErr); }
                        return;
                    }
                    console.warn('chrome.storage.local 也失败，回退到 localStorage:', err2);
                    storageGetFallback(keys, callback);
                });
                return;
            }

            // already tried local or no area available -> fallback to localStorage
            console.warn('chrome.storage.' + area + ' 读取失败，回退到 localStorage:', err);
            storageGetFallback(keys, callback);
        });
    }

    function storageSet(area, obj, callback) {
        const MAX_RETRIES = 3;
        const RETRY_BASE_MS = 150;

        const isTransientError = (err) => {
            if (!err) return false;
            const msg = (typeof err.message === 'string') ? err.message : String(err);
            return /Extension context invalidated|Context invalidated|Could not establish connection|Timed out/i.test(msg);
        };

        const tryAreaSet = (areaName, attempt, finalCallback) => {
            const storageArea = resolveStorageArea(areaName);
            if (!storageArea) return finalCallback(new Error('no-area'));

            let called = false;
            try {
                storageArea.set(obj, () => {
                    if (called) return;
                    called = true;
                    try {
                        const lastError = extensionAPI && extensionAPI.runtime && extensionAPI.runtime.lastError;
                        if (lastError) {
                            if (isTransientError(lastError) && attempt < MAX_RETRIES) {
                                const delay = RETRY_BASE_MS * Math.pow(2, attempt);
                                console.warn(`chrome.storage.${areaName}.set transient error, retrying in ${delay}ms:`, lastError);
                                setTimeout(() => tryAreaSet(areaName, attempt + 1, finalCallback), delay);
                                return;
                            }
                            console.warn('chrome.storage.' + (storageArea === extensionAPI.storage.local ? 'local' : areaName) + '.set 出错，回退到下一个方案:', lastError);
                            return finalCallback(lastError);
                        }
                    } catch (errAccess) {
                        console.warn('访问 extensionAPI.runtime.lastError 时异常:', errAccess);
                        if (attempt < MAX_RETRIES) {
                            const delay = RETRY_BASE_MS * Math.pow(2, attempt);
                            setTimeout(() => tryAreaSet(areaName, attempt + 1, finalCallback), delay);
                            return;
                        }
                        return finalCallback(errAccess);
                    }

                    try { if (typeof finalCallback === 'function') finalCallback(null); } catch (cbErr) { console.warn('storageSet 内部回调出错:', cbErr); finalCallback(cbErr); }
                });

                setTimeout(() => {
                    if (!called) {
                        called = true;
                        console.warn('chrome.storage.' + areaName + '.set 超时，' + (attempt < MAX_RETRIES ? '将重试' : '回退'), attempt);
                        if (attempt < MAX_RETRIES) {
                            setTimeout(() => tryAreaSet(areaName, attempt + 1, finalCallback), RETRY_BASE_MS * Math.pow(2, attempt));
                            return;
                        }
                        return finalCallback(new Error('timeout'));
                    }
                }, 500);

                return;
            } catch (err) {
                console.warn('chrome.storage.' + areaName + '.set 异常:', err);
                if (isTransientError(err) && attempt < MAX_RETRIES) {
                    const delay = RETRY_BASE_MS * Math.pow(2, attempt);
                    setTimeout(() => tryAreaSet(areaName, attempt + 1, finalCallback), delay);
                    return;
                }
                return finalCallback(err);
            }
        };

        tryAreaSet(area, 0, (err) => {
            if (!err) {
                try { if (typeof callback === 'function') callback(); } catch (cbErr) { console.warn('storageSet 外部回调出错:', cbErr); }
                return;
            }

            if (area !== 'local') {
                console.info('尝试使用 local 存储区写入，因为在', area, '中写入失败:', err && err.message ? err.message : err);
                tryAreaSet('local', 0, (err2) => {
                    if (!err2) {
                        try { if (typeof callback === 'function') callback(); } catch (cbErr) { console.warn('storageSet 外部回调出错:', cbErr); }
                        return;
                    }
                    console.warn('chrome.storage.local 写入也失败，回退到 localStorage:', err2);
                    storageSetFallback(obj, callback);
                });
                return;
            }

            console.warn('chrome.storage.' + area + ' 写入失败，回退到 localStorage:', err);
            storageSetFallback(obj, callback);
        });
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
