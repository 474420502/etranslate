// popup.js - 插件设置

document.addEventListener('DOMContentLoaded', () => {
    const modelSelect = document.getElementById('model');
    const sourceLangSelect = document.getElementById('sourceLang');
    const targetLangSelect = document.getElementById('targetLang');
    const apiEndpointInput = document.getElementById('apiEndpoint');
    const serviceTypeSelect = document.getElementById('serviceType');
    const modelManualInput = document.getElementById('modelManual');
    const apiKeyInput = document.getElementById('apiKey');
    const requestTemplateInput = document.getElementById('requestTemplate');
    const openaiSettings = document.getElementById('openaiSettings');
    const extraHeadersInput = document.getElementById('extraHeaders');
    const saveButton = document.getElementById('save');
    const testButton = document.getElementById('test');
    const statusDiv = document.getElementById('status');
    const testPromptInput = document.getElementById('testPrompt');
    const testTranslateButton = document.getElementById('testTranslate');
    const testResultPre = document.getElementById('testResult');
    const temperatureInput = document.getElementById('temperature');
    const topKInput = document.getElementById('top_k');
    const topPInput = document.getElementById('top_p');
    const minPInput = document.getElementById('min_p');
    const presencePenaltyInput = document.getElementById('presence_penalty');
    const enableThinkingCheckbox = document.getElementById('enableThinking');
    const debugModeCheckbox = document.getElementById('debugMode');
    const numCtxInput = document.getElementById('num_ctx');
    const numPredictInput = document.getElementById('num_predict');
    const promptTemplateTextarea = document.getElementById('promptTemplate');
    const promptTemplateResetButton = document.getElementById('promptTemplateReset');
    const promptLanguageSelect = document.getElementById('promptLanguage');

    const getThinkingEnabled = () => !!(enableThinkingCheckbox && enableThinkingCheckbox.checked);

    // Debug banner: if constants are missing (service worker failed to load constants.js)
    // and debug mode is on (either via saved debugMode setting or forced flag), show a prominent banner.
    const showConstantsDebugBannerIfNeeded = () => {
        try {
            const haveConstants = !!(typeof globalThis !== 'undefined' && globalThis.etr_constants);
            const urlFlag = (typeof location !== 'undefined' && location.search && location.search.indexOf('etr_debug=1') >= 0);
            const forced = (function () { try { return window.localStorage && window.localStorage.getItem('etr_debug_force') === '1'; } catch (e) { return false; } })();
            const debugCheckboxState = debugModeCheckbox && debugModeCheckbox.checked;
            if (!haveConstants && (urlFlag || forced || debugCheckboxState)) {
                const bannerId = 'etr-constants-missing-banner';
                if (document.getElementById(bannerId)) return;
                const banner = document.createElement('div');
                banner.id = bannerId;
                banner.style.cssText = 'background:#ffecea;color:#611a15;padding:10px;border:1px solid #f5c2bf;margin:8px 0;font-size:13px;display:flex;align-items:center;justify-content:space-between;gap:8px;';
                const text = document.createElement('div');
                text.textContent = '警告: 未能初始化 shared constants (globalThis.etr_constants)，界面将使用回退值。请检查打包/加载顺序。';
                const actions = document.createElement('div');
                actions.style.cssText = 'display:flex;gap:8px;align-items:center;';
                const persistBtn = document.createElement('button');
                persistBtn.textContent = '始终显示';
                persistBtn.title = '在本地保存，强制在打开面板时显示此警告';
                persistBtn.onclick = () => { try { window.localStorage.setItem('etr_debug_force', '1'); persistBtn.disabled = true; } catch (e) { /* ignore */ } };
                const closeBtn = document.createElement('button');
                closeBtn.textContent = '关闭';
                closeBtn.onclick = () => { try { banner.remove(); } catch (e) { /* ignore */ } };
                actions.appendChild(persistBtn);
                actions.appendChild(closeBtn);
                banner.appendChild(text);
                banner.appendChild(actions);
                const container = document.body || document.documentElement;
                if (container && container.firstChild) container.insertBefore(banner, container.firstChild);
                console.warn('etr: constants missing (popup)');
            }
        } catch (e) { /* ignore */ }
    };

    // Run the debug banner check immediately so the UI shows the warning if needed.
    try { showConstantsDebugBannerIfNeeded(); } catch (e) { /* ignore */ }

    // Sync the debug checkbox with localStorage.etr_debug_force so users can persist the banner via UI.
    try {
        try {
            if (window.localStorage && typeof window.localStorage.getItem === 'function') {
                const forced = window.localStorage.getItem('etr_debug_force') === '1';
                if (debugModeCheckbox) debugModeCheckbox.checked = forced || false;
            }
        } catch (e) { /* ignore */ }

        if (debugModeCheckbox) {
            debugModeCheckbox.addEventListener('change', (ev) => {
                try {
                    if (!window.localStorage) return;
                    if (ev && ev.currentTarget && ev.currentTarget.checked) {
                        window.localStorage.setItem('etr_debug_force', '1');
                    } else {
                        window.localStorage.removeItem('etr_debug_force');
                    }
                } catch (e) { /* ignore */ }
                try { showConstantsDebugBannerIfNeeded(); } catch (e) { /* ignore */ }
            });
        }
    } catch (e) { /* ignore */ }

    // Local fallbacks; prefer values from shared constants when available.
    const _etr = (typeof globalThis !== 'undefined' && globalThis.etr_constants) ? globalThis.etr_constants : null;
    const DEFAULT_BASE = _etr && _etr.DEFAULT_BASE ? _etr.DEFAULT_BASE : 'http://localhost:11434';
    const DEFAULT_OPENAI_ENDPOINT = _etr && _etr.DEFAULT_OPENAI_ENDPOINT ? _etr.DEFAULT_OPENAI_ENDPOINT : 'https://api.openai.com/v1/chat/completions';
    const FALLBACK_MODELS = _etr && Array.isArray(_etr.FALLBACK_MODELS) ? _etr.FALLBACK_MODELS : ['llama3:latest', 'gpt-oss:latest', 'qwen3-coder-30b:latest'];

    const DEFAULT_SERVICE_TYPE = _etr && _etr.DEFAULT_COMMON_SETTINGS ? _etr.DEFAULT_COMMON_SETTINGS.serviceType : 'ollama';
    const DEFAULT_SOURCE_LANG = _etr && _etr.DEFAULT_COMMON_SETTINGS ? _etr.DEFAULT_COMMON_SETTINGS.sourceLang : 'zh';
    const DEFAULT_TARGET_LANG = _etr && _etr.DEFAULT_COMMON_SETTINGS ? _etr.DEFAULT_COMMON_SETTINGS.targetLang : 'en';
    const DEFAULT_PROMPT_LANGUAGE = _etr && _etr.DEFAULT_PROMPT_LANGUAGE ? _etr.DEFAULT_PROMPT_LANGUAGE : 'zh';

    // PROMPT_TEMPLATES is read from shared constants when available; keep minimal local fallback.
    const PROMPT_TEMPLATES = _etr && _etr.PROMPT_TEMPLATES ? _etr.PROMPT_TEMPLATES : {
        'zh': ['{{text}}'].join('\n'),
        'en': ['{{text}}'].join('\n')
    };

    const getDefaultPromptTemplate = (language = DEFAULT_PROMPT_LANGUAGE) => {
        if (_etr && typeof _etr.getDefaultPromptTemplate === 'function') return _etr.getDefaultPromptTemplate(language);
        return PROMPT_TEMPLATES[language] || PROMPT_TEMPLATES[DEFAULT_PROMPT_LANGUAGE];
    };

    const DEFAULT_PROMPT_TEMPLATE = getDefaultPromptTemplate();

    const createDefaultOllamaSettings = () => {
        const shared = _etr && _etr.DEFAULT_OLLAMA_SETTINGS ? _etr.DEFAULT_OLLAMA_SETTINGS : {};
        return Object.assign({
            model: FALLBACK_MODELS[0],
            apiEndpoint: DEFAULT_BASE,
            requestTemplate: '',
            extraHeaders: '',
            temperature: 0.95,
            top_k: 40,
            top_p: 0.9,
            min_p: 0,
            presence_penalty: 0,
            enable_thinking: false,
            think: false,
            num_ctx: 32768,
            num_predict: 32
        }, shared);
    };

    const createDefaultOpenAISettings = () => {
        const shared = _etr && _etr.DEFAULT_OPENAI_SETTINGS ? _etr.DEFAULT_OPENAI_SETTINGS : {};
        return Object.assign({
            model: 'gpt-4o-mini',
            apiEndpoint: DEFAULT_OPENAI_ENDPOINT,
            apiKey: '',
            requestTemplate: '',
            extraHeaders: '',
            temperature: 0.7,
            top_k: 40,
            top_p: 0.9,
            min_p: 0,
            presence_penalty: 0,
            enable_thinking: false,
            think: false,
            num_ctx: 32768,
            num_predict: 32
        }, shared);
    };

    let cachedState = {
        serviceType: DEFAULT_SERVICE_TYPE,
        sourceLang: DEFAULT_SOURCE_LANG,
        targetLang: DEFAULT_TARGET_LANG,
        promptLanguage: DEFAULT_PROMPT_LANGUAGE,
        ollama: createDefaultOllamaSettings(),
        openai: createDefaultOpenAISettings()
    };

    cachedState.debugMode = false;


    let enableSelectionTooltipCheckbox = null;

    const extensionAPI = (() => {
        if (typeof chrome !== 'undefined' && chrome) return chrome;
        if (typeof browser !== 'undefined' && browser) return browser;
        return null;
    })();

    try {
        if (typeof chrome === 'undefined' && extensionAPI) {
            window.chrome = extensionAPI;
        }
    } catch (e) { /* ignore */ }

    const STORAGE_FALLBACK_PREFIX = 'etranslate:popup:';

    const resolveStorageArea = (preferred = 'sync') => {
        if (!extensionAPI || !extensionAPI.storage) return null;
        if (preferred && extensionAPI.storage[preferred] && typeof extensionAPI.storage[preferred].get === 'function') {
            return extensionAPI.storage[preferred];
        }
        if (extensionAPI.storage.local && typeof extensionAPI.storage.local.get === 'function') {
            return extensionAPI.storage.local;
        }
        return null;
    };

    const storageArea = resolveStorageArea('sync');

    const storageGetFallback = (keys, callback) => {
        try {
            if (window && window.etr_shared_storage && typeof window.etr_shared_storage.storageGetFallback === 'function') {
                return window.etr_shared_storage.storageGetFallback(keys, callback);
            }
        } catch (e) { /* ignore */ }

        const result = {};
        if (typeof localStorage === 'undefined') {
            if (Array.isArray(keys)) {
                keys.forEach((key) => { result[key] = undefined; });
            } else if (typeof keys === 'object' && keys !== null) {
                Object.keys(keys).forEach((key) => { result[key] = keys[key]; });
            } else if (typeof keys === 'string') {
                result[keys] = undefined;
            }
            callback(result);
            return;
        }

        const readKey = (key, defaultValue) => {
            try {
                const raw = localStorage.getItem(STORAGE_FALLBACK_PREFIX + key);
                if (raw == null) return defaultValue;
                try { return JSON.parse(raw); } catch (err) { return raw; }
            } catch (err) {
                console.warn('popup localStorage 读取失败:', key, err);
                return defaultValue;
            }
        };

        if (Array.isArray(keys)) {
            keys.forEach((key) => { result[key] = readKey(key, undefined); });
        } else if (typeof keys === 'string') {
            result[keys] = readKey(keys, undefined);
        } else if (keys && typeof keys === 'object') {
            Object.keys(keys).forEach((key) => { result[key] = readKey(keys, keys[key]); });
        }

        callback(result);
    };

    const storageSetFallback = (obj, callback) => {
        try {
            if (window && window.etr_shared_storage && typeof window.etr_shared_storage.storageSetFallback === 'function') {
                return window.etr_shared_storage.storageSetFallback(obj, callback);
            }
        } catch (e) { /* ignore */ }

        try {
            if (typeof localStorage !== 'undefined') {
                Object.keys(obj).forEach((key) => {
                    try {
                        localStorage.setItem(STORAGE_FALLBACK_PREFIX + key, JSON.stringify(obj[key]));
                    } catch (err) {
                        localStorage.setItem(STORAGE_FALLBACK_PREFIX + key, String(obj[key]));
                    }
                });
            }
        } catch (err) {
            console.warn('popup localStorage 写入失败:', err);
        } finally {
            if (typeof callback === 'function') callback();
        }
    };

    const storageRemoveFallback = (keys, callback) => {
        try {
            if (typeof localStorage !== 'undefined') {
                (Array.isArray(keys) ? keys : [keys]).forEach((key) => {
                    try { localStorage.removeItem(STORAGE_FALLBACK_PREFIX + key); } catch (err) { /* ignore */ }
                });
            }
        } catch (err) {
            console.warn('popup localStorage 删除失败:', err);
        } finally {
            if (typeof callback === 'function') callback();
        }
    };

    const storageGet = (keys, callback) => {
        if (storageArea) {
            try {
                storageArea.get(keys, (result) => {
                    const lastErr = extensionAPI && extensionAPI.runtime && extensionAPI.runtime.lastError;
                    if (lastErr) {
                        console.warn('storage.get 失败，使用 fallback:', lastErr);
                        storageGetFallback(keys, callback);
                        return;
                    }
                    callback(result || {});
                });
                return;
            } catch (err) {
                console.warn('storage.get 调用异常，使用 fallback:', err);
            }
        }
        storageGetFallback(keys, callback);
    };

    const storageSet = (obj, callback) => {
        if (storageArea) {
            try {
                storageArea.set(obj, () => {
                    const lastErr = extensionAPI && extensionAPI.runtime && extensionAPI.runtime.lastError;
                    if (lastErr) {
                        console.warn('storage.set 失败，使用 fallback:', lastErr);
                        storageSetFallback(obj, callback);
                        return;
                    }
                    if (typeof callback === 'function') callback();
                });
                return;
            } catch (err) {
                console.warn('storage.set 调用异常，使用 fallback:', err);
            }
        }
        storageSetFallback(obj, callback);
    };

    const storageRemove = (keys, callback) => {
        if (storageArea && typeof storageArea.remove === 'function') {
            try {
                storageArea.remove(keys, () => {
                    const lastErr = extensionAPI && extensionAPI.runtime && extensionAPI.runtime.lastError;
                    if (lastErr) {
                        console.warn('storage.remove 失败，使用 fallback:', lastErr);
                        storageRemoveFallback(keys, callback);
                        return;
                    }
                    if (typeof callback === 'function') callback();
                });
                return;
            } catch (err) {
                console.warn('storage.remove 调用异常，使用 fallback:', err);
            }
        }
        storageRemoveFallback(keys, callback);
    };

    const setStatus = (text, color = '#555') => {
        statusDiv.textContent = text;
        statusDiv.style.color = color;
    };

    const normalizeEndpoint = (value, fallback = DEFAULT_BASE) => {
        const trimmed = (value || '').trim();
        const endpoint = trimmed || fallback;
        return endpoint;
    };

    const extractSizeFromName = (name) => {
        if (!name || typeof name !== 'string') return '';
        // common patterns: '-30b', '_30b', '30b', '7B', '13b'
        const m = name.match(/(?:[-_]|\b)(\d+(?:\.\d+)?\s?(?:b|B|k|K|m|M))\b/);
        if (m && m[1]) return m[1];
        return '';
    };

    const formatBytes = (bytes) => {
        if (bytes == null || bytes === '') return '';
        const n = Number(bytes);
        if (!isFinite(n)) return String(bytes);
        const abs = Math.abs(n);
        if (abs < 1024) return n + ' B';
        if (abs < 1024 ** 2) return (n / 1024).toFixed(1).replace(/\.0$/, '') + ' KB';
        if (abs < 1024 ** 3) return (n / (1024 ** 2)).toFixed(1).replace(/\.0$/, '') + ' MB';
        return (n / (1024 ** 3)).toFixed(2).replace(/\.00$/, '') + ' GB';
    };

    const formatFileSize = (val) => {
        if (val == null) return '';
        // if already a number
        if (typeof val === 'number') return formatBytes(val);
        // if string containing only digits
        const digits = String(val).trim();
        if (/^\d+$/.test(digits)) return formatBytes(parseInt(digits, 10));
        // if string like '123456' with spaces
        if (/^[\d\s]+$/.test(digits)) return formatBytes(parseInt(digits.replace(/\s+/g, ''), 10));
        // otherwise return original (maybe already human readable)
        return String(val);
    };

    const populateModels = (models, preferred) => {
        // models can be array of strings or objects from API; normalize to { value, label, original }
        const normalized = (models || []).map((item) => {
            if (!item) return null;
            if (typeof item === 'string') {
                return { value: item, label: item, original: null };
            }
            // item may be an object from some APIs
            const name = item.name || item.model || item.id || String(item);
            return { value: name, label: name, original: item };
        }).filter(Boolean);

        modelSelect.innerHTML = '';
        normalized.forEach((entry) => {
            const value = entry.value || entry.name || String(entry);
            let label = entry.label || entry.name || value;

            // build additional metadata parts: file size (formatted), parameter size, quantization level
            const maybeObj = entry.original;
            const parts = [];

            // file size: item.size or metadata.size
            const fileSizeRaw = maybeObj && (maybeObj.size || (maybeObj.metadata && maybeObj.metadata.size));
            const fileSizeLabel = formatFileSize(fileSizeRaw);
            if (fileSizeLabel) parts.push(fileSizeLabel);

            // parameter size: could be '8.0B' or numeric; normalize to readable form
            let paramSizeRaw = maybeObj && (maybeObj.parameter_size || maybeObj.parameters || maybeObj.parameterSize || (maybeObj.details && maybeObj.details.parameter_size));
            if (!paramSizeRaw && maybeObj && typeof maybeObj === 'object' && maybeObj.parameters) paramSizeRaw = maybeObj.parameters;
            if (paramSizeRaw) {
                // normalize common '8.0B' or '8B' patterns to uppercase B
                const ps = String(paramSizeRaw).replace(/\s+/g, '').toUpperCase();
                parts.push(ps);
            }

            // quantization level
            const quant = maybeObj && (maybeObj.quantization_level || maybeObj.quantizationLevel || maybeObj.quant || (maybeObj.details && maybeObj.details.quantization_level));
            if (quant) parts.push(String(quant));

            // merge additional parts if any (avoid duplicating if label already contains them)
            if (parts.length) {
                // if label already has parentheses appended from earlier heuristics, append extra parts after a space
                if (/\(.+\)$/.test(label)) {
                    label = `${label.slice(0, -1)}, ${parts.join(', ')})`;
                } else {
                    label = `${label} (${parts.join(', ')})`;
                }
            }

            const option = document.createElement('option');
            option.value = value;
            option.textContent = label;
            modelSelect.appendChild(option);
        });

        if (preferred) {
            // try to select preferred by value
            const found = normalized.find((m) => m.value === preferred);
            if (found) modelSelect.value = preferred;
            else if (normalized.length > 0) modelSelect.value = normalized[0].value;
        } else if (normalized.length > 0) {
            modelSelect.value = normalized[0].value;
        }

        modelSelect.disabled = normalized.length === 0;
    };

    const fallbackPopulate = (preferred) => {
        const chosen = preferred && FALLBACK_MODELS.includes(preferred) ? preferred : FALLBACK_MODELS[0];
        populateModels(FALLBACK_MODELS, chosen);
    };

    const ensureServiceType = (value) => {
        const lowered = (value == null ? '' : String(value)).toLowerCase();
        if (lowered === 'openai' || lowered === 'openapi') return 'openai';
        return 'ollama';
    };

    const formatExtraHeadersForTextarea = (value) => {
        if (!value) return '';
        if (typeof value === 'string') {
            const trimmed = value.trim();
            if (!trimmed) return '';
            try {
                return JSON.stringify(JSON.parse(trimmed), null, 2);
            } catch (err) {
                return value;
            }
        }
        if (typeof value === 'object') {
            try {
                return JSON.stringify(value, null, 2);
            } catch (err) {
                return String(value);
            }
        }
        return String(value);
    };

    const PARAM_RULES = {
        temperature: { min: 0, max: 2, integer: false },
        top_k: { min: 1, integer: true },
        top_p: { min: 0, max: 1, integer: false },
        min_p: { min: 0, max: 1, integer: false },
        presence_penalty: { min: -2, max: 2, integer: false },
        num_ctx: { min: 1, integer: true },
        num_predict: { min: 512, integer: true, allowAuto: true }
    };

    const normalizeNumber = (value, fallback, rules = {}) => {
        if (value === null || value === undefined || value === '') return fallback;
        let num = Number(value);
        if (!Number.isFinite(num)) return fallback;
        if (rules.integer) {
            num = Math.round(num);
        }
        if (rules.allowAuto && num <= 0) {
            return 0;
        }
        if (typeof rules.min === 'number' && num < rules.min) {
            num = rules.min;
        }
        if (typeof rules.max === 'number' && num > rules.max) {
            num = rules.max;
        }
        return num;
    };

    const sanitizePromptTemplate = (value) => {
        if (typeof value !== 'string') return '';
        return value.replace(/\r\n/g, '\n');
    };

    const normalizeServiceGenerationParams = (settings, defaults) => {
        const base = defaults || {};
        const normalized = Object.assign({}, settings);
        normalized.temperature = normalizeNumber(normalized.temperature, base.temperature, PARAM_RULES.temperature);
        normalized.top_k = normalizeNumber(normalized.top_k, base.top_k, PARAM_RULES.top_k);
        normalized.top_p = normalizeNumber(normalized.top_p, base.top_p, PARAM_RULES.top_p);
        normalized.min_p = normalizeNumber(normalized.min_p, base.min_p, PARAM_RULES.min_p);
        normalized.presence_penalty = normalizeNumber(normalized.presence_penalty, base.presence_penalty, PARAM_RULES.presence_penalty);
        normalized.num_ctx = normalizeNumber(normalized.num_ctx, base.num_ctx, PARAM_RULES.num_ctx);
        normalized.num_predict = normalizeNumber(normalized.num_predict, base.num_predict, PARAM_RULES.num_predict);
        const baseThinking = !!(base?.enable_thinking || base?.think);
        const thinkingValue = !!(normalized.enable_thinking || normalized.think || baseThinking);
        normalized.enable_thinking = thinkingValue;
        return normalized;
    };

    const applyGenerationParamsToInputs = (settings, defaults) => {
        if (!temperatureInput || !topKInput || !topPInput || !numCtxInput || !numPredictInput) return;
        const normalized = normalizeServiceGenerationParams(settings, defaults);
        temperatureInput.value = normalized.temperature;
        topKInput.value = normalized.top_k;
        topPInput.value = normalized.top_p;
        if (minPInput) minPInput.value = normalized.min_p !== undefined ? normalized.min_p : '';
        if (presencePenaltyInput) presencePenaltyInput.value = normalized.presence_penalty !== undefined ? normalized.presence_penalty : '';
        numCtxInput.value = normalized.num_ctx;
        numPredictInput.value = normalized.num_predict;
        if (enableThinkingCheckbox) enableThinkingCheckbox.checked = !!normalized.enable_thinking;
    };

    const readGenerationParamsFromInputs = (defaults) => {
        if (!temperatureInput || !topKInput || !topPInput || !numCtxInput || !numPredictInput) return {};
        const thinkingEnabled = getThinkingEnabled();
        return {
            temperature: normalizeNumber(temperatureInput.value, defaults.temperature, PARAM_RULES.temperature),
            top_k: normalizeNumber(topKInput.value, defaults.top_k, PARAM_RULES.top_k),
            top_p: normalizeNumber(topPInput.value, defaults.top_p, PARAM_RULES.top_p),
            min_p: normalizeNumber(minPInput ? minPInput.value : undefined, defaults.min_p, PARAM_RULES.min_p),
            presence_penalty: normalizeNumber(presencePenaltyInput ? presencePenaltyInput.value : undefined, defaults.presence_penalty, PARAM_RULES.presence_penalty),
            num_ctx: normalizeNumber(numCtxInput.value, defaults.num_ctx, PARAM_RULES.num_ctx),
            num_predict: normalizeNumber(numPredictInput.value, defaults.num_predict, PARAM_RULES.num_predict),
            enable_thinking: thinkingEnabled
        };
    };

    const captureCurrentServiceInputs = () => {
        const currentType = ensureServiceType(cachedState.serviceType);
        if (currentType === 'openai') {
            const existing = cachedState.openai || createDefaultOpenAISettings();
            const defaults = createDefaultOpenAISettings();
            const params = readGenerationParamsFromInputs(defaults);
            cachedState.openai = normalizeServiceGenerationParams(Object.assign({}, existing, {
                apiEndpoint: (apiEndpointInput.value || '').trim(),
                model: (modelManualInput.value || '').trim(),
                apiKey: apiKeyInput ? apiKeyInput.value : existing.apiKey,
                requestTemplate: requestTemplateInput ? requestTemplateInput.value : existing.requestTemplate,
                extraHeaders: extraHeadersInput ? extraHeadersInput.value : existing.extraHeaders
            }, params), defaults);
        } else {
            const existing = cachedState.ollama || createDefaultOllamaSettings();
            const defaults = createDefaultOllamaSettings();
            const params = readGenerationParamsFromInputs(defaults);
            cachedState.ollama = normalizeServiceGenerationParams(Object.assign({}, existing, {
                apiEndpoint: (apiEndpointInput.value || '').trim(),
                model: modelSelect.value || existing.model
            }, params), defaults);
        }
    };

    const applyServiceSettings = (serviceType, options = {}) => {
        const normalizedType = ensureServiceType(serviceType);
        const { reloadModels = true } = options;

        cachedState.serviceType = normalizedType;

        serviceTypeSelect.value = normalizedType;
        sourceLangSelect.value = cachedState.sourceLang || DEFAULT_SOURCE_LANG;
        targetLangSelect.value = cachedState.targetLang || DEFAULT_TARGET_LANG;

        const defaults = normalizedType === 'openai' ? createDefaultOpenAISettings() : createDefaultOllamaSettings();
        const rawSettings = normalizedType === 'openai'
            ? (cachedState.openai || createDefaultOpenAISettings())
            : (cachedState.ollama || createDefaultOllamaSettings());
        const activeSettings = normalizeServiceGenerationParams(rawSettings, defaults);
        if (normalizedType === 'openai') {
            cachedState.openai = activeSettings;
        } else {
            cachedState.ollama = activeSettings;
        }

        const fallbackEndpoint = normalizedType === 'openai' ? DEFAULT_OPENAI_ENDPOINT : DEFAULT_BASE;
        const endpointValue = (activeSettings.apiEndpoint || '').trim() || fallbackEndpoint;
        apiEndpointInput.value = endpointValue;

        if (normalizedType === 'openai') {
            openaiSettings.style.display = 'block';
            modelSelect.style.display = 'none';
            modelManualInput.style.display = 'block';
            modelManualInput.value = activeSettings.model || '';
            if (apiKeyInput) apiKeyInput.value = activeSettings.apiKey || '';
            if (requestTemplateInput) requestTemplateInput.value = activeSettings.requestTemplate || '';
            if (extraHeadersInput) {
                extraHeadersInput.value = formatExtraHeadersForTextarea(activeSettings.extraHeaders);
            }
        } else {
            openaiSettings.style.display = 'none';
            modelSelect.style.display = '';
            modelManualInput.style.display = 'none';
            const preferredModel = activeSettings.model || FALLBACK_MODELS[0];
            if (modelSelect.options && modelSelect.options.length) {
                modelSelect.value = preferredModel;
            }
            if (reloadModels) {
                loadModels(endpointValue, preferredModel).catch((err) => {
                    console.error('加载模型时出错:', err);
                });
            }
        }

        applyGenerationParamsToInputs(activeSettings, defaults);

        if (temperatureInput && topKInput && topPInput && numCtxInput && numPredictInput) {
            temperatureInput.placeholder = String(defaults.temperature ?? '');
            topKInput.placeholder = String(defaults.top_k ?? '');
            topPInput.placeholder = String(defaults.top_p ?? '');
            numCtxInput.placeholder = String(defaults.num_ctx ?? '');
            numPredictInput.placeholder = String(defaults.num_predict ?? '');
        }
    };

    const loadModels = async (endpoint, preferred, silent = false) => {
        const normalized = normalizeEndpoint(endpoint);
        if (!silent) setStatus('正在获取模型列表...');

        try {
            // For Ollama, assume /api/tags
            const url = normalized + (normalized.includes('/api/tags') ? '' : '/api/tags');
            const res = await fetch(url, { method: 'GET' });
            if (!res.ok) {
                throw new Error(res.status + ' ' + res.statusText);
            }

            const text = await res.text();
            let data;
            try {
                data = JSON.parse(text);
            } catch (err) {
                throw new Error('无法解析返回数据: ' + text.slice(0, 200));
            }

            const raw = (data.models || []);
            // normalize items to either string or object with .name
            const mapped = raw.map((item) => {
                if (!item) return null;
                if (typeof item === 'string') return item;
                const name = item.name || item.model || item.id || '';
                return Object.assign({}, item, { name });
            }).filter(Boolean);

            // dedupe by name preserving the first occurrence
            const seen = new Set();
            const unique = [];
            mapped.forEach((it) => {
                const nm = (typeof it === 'string') ? it : it.name;
                if (!nm || seen.has(nm)) return;
                seen.add(nm);
                unique.push(it);
            });

            if (!unique.length) {
                throw new Error('模型列表为空');
            }

            populateModels(unique, preferred);
            if (!silent) {
                setStatus(`模型加载成功，共 ${unique.length} 个`);
            }
        } catch (err) {
            console.warn('加载模型列表失败:', err);
            fallbackPopulate(preferred);
            if (!silent) {
                setStatus('获取模型失败: ' + (err.message || err), '#d93025');
            }
        }
    };

    storageGet([
        'serviceType',
        'sourceLang',
        'targetLang',
        'promptLanguage',
        'ollamaSettings',
        'openaiSettings',
        'isAutoTranslateEnabled',
        'enableSelectionTooltip',
        'selectionDelay',
        'debugMode',
        'promptTemplate',
        'model',
        'apiEndpoint',
        'apiKey',
        'requestTemplate',
        'extraHeaders',
        'temperature',
        'min_p',
        'presence_penalty',
        'top_k',
        'top_p',
        'num_ctx',
        'num_predict'
    ], (result) => {
        const rawType = typeof result.serviceType === 'string' ? result.serviceType.toLowerCase() : DEFAULT_SERVICE_TYPE;
        const storedServiceType = ensureServiceType(rawType);

        cachedState.sourceLang = result.sourceLang || DEFAULT_SOURCE_LANG;
        cachedState.targetLang = result.targetLang || DEFAULT_TARGET_LANG;
        cachedState.promptLanguage = result.promptLanguage || DEFAULT_PROMPT_LANGUAGE;

        const defaultOllama = createDefaultOllamaSettings();
        const defaultOpenai = createDefaultOpenAISettings();
        const storedOllama = (result.ollamaSettings && typeof result.ollamaSettings === 'object') ? result.ollamaSettings : {};
        const storedOpenai = (result.openaiSettings && typeof result.openaiSettings === 'object') ? result.openaiSettings : {};

        cachedState.ollama = normalizeServiceGenerationParams(Object.assign({}, defaultOllama, storedOllama), defaultOllama);
        cachedState.openai = normalizeServiceGenerationParams(Object.assign({}, defaultOpenai, storedOpenai), defaultOpenai);

        if (result.model) {
            if (storedServiceType === 'openai') {
                cachedState.openai.model = result.model;
            } else {
                cachedState.ollama.model = result.model;
            }
        }
        if (result.apiEndpoint) {
            if (storedServiceType === 'openai') {
                cachedState.openai.apiEndpoint = result.apiEndpoint;
            } else {
                cachedState.ollama.apiEndpoint = result.apiEndpoint;
            }
        }
        if (result.apiKey) {
            cachedState.openai.apiKey = result.apiKey;
        }
        if (result.requestTemplate) {
            if (storedServiceType === 'openai') {
                cachedState.openai.requestTemplate = result.requestTemplate;
            } else {
                cachedState.ollama.requestTemplate = result.requestTemplate;
            }
        }
        if (result.extraHeaders) {
            if (!cachedState.openai.extraHeaders) {
                cachedState.openai.extraHeaders = result.extraHeaders;
            }
            if (storedServiceType === 'ollama' && !cachedState.ollama.extraHeaders) {
                cachedState.ollama.extraHeaders = result.extraHeaders;
            }
        }

        const propagateLegacyParam = (key) => {
            if (!(key in PARAM_RULES)) return;
            if (result[key] === undefined || result[key] === null || result[key] === '') return;
            cachedState.ollama[key] = normalizeNumber(result[key], defaultOllama[key], PARAM_RULES[key]);
            cachedState.openai[key] = normalizeNumber(result[key], defaultOpenai[key], PARAM_RULES[key]);
        };

        ['temperature', 'min_p', 'presence_penalty', 'top_k', 'top_p', 'num_ctx', 'num_predict'].forEach(propagateLegacyParam);

        cachedState.serviceType = storedServiceType;
        cachedState.debugMode = !!result.debugMode;

        // ensure dropdowns reflect stored values
        serviceTypeSelect.value = storedServiceType;
        sourceLangSelect.value = cachedState.sourceLang;
        targetLangSelect.value = cachedState.targetLang;
        if (promptLanguageSelect) {
            promptLanguageSelect.value = cachedState.promptLanguage;
        }

        if (storedServiceType !== 'ollama') {
            const fallbackModel = cachedState.ollama.model || FALLBACK_MODELS[0];
            fallbackPopulate(fallbackModel);
        }

        applyServiceSettings(storedServiceType, { reloadModels: storedServiceType === 'ollama' });
        // bind the new tooltip setting if present
        try {
            enableSelectionTooltipCheckbox = document.getElementById('enableSelectionTooltip');
            if (enableSelectionTooltipCheckbox) {
                // default true when undefined
                const enabled = (result.enableSelectionTooltip === undefined) ? true : !!result.enableSelectionTooltip;
                enableSelectionTooltipCheckbox.checked = enabled;
            }
            // selection delay
            const selectionDelayInput = document.getElementById('selectionDelay');
            if (selectionDelayInput) {
                const delay = typeof result.selectionDelay === 'number' ? result.selectionDelay : 160;
                selectionDelayInput.value = delay;
            }
            // no collapse label inputs to populate (labels are inline/static)
        } catch (e) { }

        if (debugModeCheckbox) {
            debugModeCheckbox.checked = cachedState.debugMode;
        }

        if (promptTemplateTextarea) {
            const storedTemplate = typeof result.promptTemplate === 'string'
                ? sanitizePromptTemplate(result.promptTemplate)
                : '';
            if (storedTemplate) {
                promptTemplateTextarea.value = storedTemplate;
            } else {
                promptTemplateTextarea.value = DEFAULT_PROMPT_TEMPLATE;
            }
        }
    });

    saveButton.addEventListener('click', () => {
        const selectedType = ensureServiceType(serviceTypeSelect.value);
        const sourceLang = sourceLangSelect.value || DEFAULT_SOURCE_LANG;
        const targetLang = targetLangSelect.value || DEFAULT_TARGET_LANG;

        cachedState.sourceLang = sourceLang;
        cachedState.targetLang = targetLang;

        let ollamaToSave = Object.assign({}, cachedState.ollama || createDefaultOllamaSettings());
        let openaiToSave = Object.assign({}, cachedState.openai || createDefaultOpenAISettings());

        if (selectedType === 'ollama') {
            const endpoint = normalizeEndpoint(apiEndpointInput.value, DEFAULT_BASE);
            const modelValue = modelSelect.value || ollamaToSave.model || FALLBACK_MODELS[0];
            const defaults = createDefaultOllamaSettings();
            const params = readGenerationParamsFromInputs(defaults);
            ollamaToSave = normalizeServiceGenerationParams(Object.assign({}, ollamaToSave, {
                apiEndpoint: endpoint,
                model: modelValue
            }, params), defaults);
            cachedState.ollama = ollamaToSave;
        } else {
            const endpoint = normalizeEndpoint(apiEndpointInput.value, DEFAULT_OPENAI_ENDPOINT);
            const modelValue = (modelManualInput.value || '').trim() || openaiToSave.model || '';
            const apiKeyValue = apiKeyInput ? apiKeyInput.value : '';
            const requestTemplateValue = requestTemplateInput ? requestTemplateInput.value : '';
            let extraHeadersValue = '';
            if (extraHeadersInput && extraHeadersInput.value.trim()) {
                const raw = extraHeadersInput.value.trim();
                try {
                    const parsed = JSON.parse(raw);
                    extraHeadersValue = JSON.stringify(parsed);
                } catch (err) {
                    setStatus('自定义 Headers JSON 解析失败: ' + err.message, '#d93025');
                    return;
                }
            }

            const defaults = createDefaultOpenAISettings();
            const params = readGenerationParamsFromInputs(defaults);
            openaiToSave = normalizeServiceGenerationParams(Object.assign({}, openaiToSave, {
                apiEndpoint: endpoint,
                model: modelValue,
                apiKey: apiKeyValue,
                requestTemplate: requestTemplateValue,
                extraHeaders: extraHeadersValue
            }, params), defaults);

            cachedState.openai = openaiToSave;
            if (extraHeadersInput) {
                extraHeadersInput.value = formatExtraHeadersForTextarea(openaiToSave.extraHeaders);
            }
        }

        cachedState.serviceType = selectedType;

        const payload = {
            serviceType: selectedType,
            sourceLang,
            targetLang,
            ollamaSettings: ollamaToSave,
            openaiSettings: openaiToSave
        };

        cachedState.debugMode = !!(debugModeCheckbox && debugModeCheckbox.checked);
        payload.debugMode = cachedState.debugMode;
        const enableThinking = getThinkingEnabled();
        payload.enable_thinking = enableThinking;

        const removalKeys = ['model', 'apiEndpoint', 'apiKey', 'requestTemplate', 'extraHeaders', 'temperature', 'min_p', 'presence_penalty', 'top_k', 'top_p', 'num_ctx', 'num_predict', 'enable_thinking', 'think'];

        // include tooltip enable setting
        try {
            if (enableSelectionTooltipCheckbox) {
                payload.enableSelectionTooltip = !!enableSelectionTooltipCheckbox.checked;
            }
            // selection delay
            const selectionDelayInput = document.getElementById('selectionDelay');
            if (selectionDelayInput) {
                const delay = parseInt(selectionDelayInput.value, 10);
                if (!isNaN(delay) && delay >= 0 && delay <= 2000) {
                    payload.selectionDelay = delay;
                }
            }
        } catch (e) { }

        if (promptTemplateTextarea) {
            const sanitizedValue = sanitizePromptTemplate(promptTemplateTextarea.value || '');
            const trimmedValue = sanitizedValue.trim();
            if (trimmedValue) {
                payload.promptTemplate = sanitizedValue;
            } else {
                removalKeys.push('promptTemplate');
            }
        } else {
            removalKeys.push('promptTemplate');
        }

        // collapse button labels are inline/static now; nothing to persist

        storageSet(payload, () => {
            storageRemove(removalKeys, () => { });
            saveButton.textContent = '已保存';
            setTimeout(() => {
                saveButton.textContent = '保存设置';
            }, 1000);
        });

        if (selectedType === 'ollama') {
            loadModels(ollamaToSave.apiEndpoint, ollamaToSave.model, true).catch(() => { });
        }
    });

    apiEndpointInput.addEventListener('change', () => {
        const currentType = ensureServiceType(serviceTypeSelect.value || cachedState.serviceType);
        const trimmed = (apiEndpointInput.value || '').trim();

        if (currentType === 'openai') {
            cachedState.openai = Object.assign({}, cachedState.openai, { apiEndpoint: trimmed });
        } else {
            const endpoint = trimmed || DEFAULT_BASE;
            cachedState.ollama = Object.assign({}, cachedState.ollama, { apiEndpoint: endpoint });
            loadModels(endpoint, cachedState.ollama.model || modelSelect.value).catch(() => { });
        }
    });

    modelSelect.addEventListener('change', () => {
        if (ensureServiceType(serviceTypeSelect.value || cachedState.serviceType) === 'ollama') {
            cachedState.ollama = Object.assign({}, cachedState.ollama, { model: modelSelect.value });
        }
    });

    modelManualInput.addEventListener('input', () => {
        if (ensureServiceType(serviceTypeSelect.value || cachedState.serviceType) === 'openai') {
            cachedState.openai = Object.assign({}, cachedState.openai, { model: modelManualInput.value });
        }
    });

    sourceLangSelect.addEventListener('change', () => {
        cachedState.sourceLang = sourceLangSelect.value || DEFAULT_SOURCE_LANG;
    });

    targetLangSelect.addEventListener('change', () => {
        cachedState.targetLang = targetLangSelect.value || DEFAULT_TARGET_LANG;
    });

    if (promptLanguageSelect) {
        promptLanguageSelect.addEventListener('change', () => {
            cachedState.promptLanguage = promptLanguageSelect.value || DEFAULT_PROMPT_LANGUAGE;
            // 当语言改变时，如果当前模板是默认模板，则自动更新
            if (promptTemplateTextarea) {
                const currentTemplate = promptTemplateTextarea.value.trim();
                const defaultTemplate = getDefaultPromptTemplate(DEFAULT_PROMPT_LANGUAGE);
                const defaultTemplateZh = getDefaultPromptTemplate('zh');
                const defaultTemplateEn = getDefaultPromptTemplate('en');
                // 如果当前模板是默认模板之一，则更新为新语言的默认模板
                if (currentTemplate === defaultTemplateZh || currentTemplate === defaultTemplateEn || currentTemplate === '' || currentTemplate === defaultTemplate) {
                    promptTemplateTextarea.value = getDefaultPromptTemplate(promptLanguageSelect.value);
                }
            }
        });
    }

    serviceTypeSelect.addEventListener('change', () => {
        captureCurrentServiceInputs();
        const newType = ensureServiceType(serviceTypeSelect.value);
        cachedState.serviceType = newType;
        applyServiceSettings(newType, { reloadModels: newType === 'ollama' });
    });

    // Apply recommended sampling presets when thinking mode toggled
    if (enableThinkingCheckbox) {
        enableThinkingCheckbox.addEventListener('change', () => {
            const checked = !!enableThinkingCheckbox.checked;
            // thinking mode preset
            if (checked) {
                if (temperatureInput) temperatureInput.value = '0.6';
                if (topPInput) topPInput.value = '0.95';
                if (topKInput) topKInput.value = '20';
                if (minPInput) minPInput.value = '0';
                if (presencePenaltyInput) presencePenaltyInput.value = '0';
            } else {
                // non-thinking suggested defaults
                if (temperatureInput) temperatureInput.value = '0.7';
                if (topPInput) topPInput.value = '0.8';
                if (topKInput) topKInput.value = '20';
                if (minPInput) minPInput.value = '0';
                if (presencePenaltyInput) presencePenaltyInput.value = '0';
            }

            const currentType = ensureServiceType(serviceTypeSelect.value || cachedState.serviceType);
            if (currentType === 'openai') {
                cachedState.openai = Object.assign({}, cachedState.openai, { enable_thinking: checked });
            } else {
                cachedState.ollama = Object.assign({}, cachedState.ollama, { enable_thinking: checked });
            }
        });
    }

    if (promptTemplateResetButton && promptTemplateTextarea) {
        promptTemplateResetButton.addEventListener('click', () => {
            const currentLanguage = promptLanguageSelect ? promptLanguageSelect.value : DEFAULT_PROMPT_LANGUAGE;
            promptTemplateTextarea.value = getDefaultPromptTemplate(currentLanguage);
            try { promptTemplateTextarea.focus(); } catch (e) { /* ignore */ }
        });
    }

    if (debugModeCheckbox) {
        debugModeCheckbox.addEventListener('change', () => {
            cachedState.debugMode = !!debugModeCheckbox.checked;
        });
    }

    testButton.addEventListener('click', async () => {
        const currentType = ensureServiceType(serviceTypeSelect.value || cachedState.serviceType);
        if (currentType === 'openai') {
            setStatus('OpenAI 模式暂不支持此测试，请使用测试翻译。', '#555');
            return;
        }

        const endpoint = normalizeEndpoint(apiEndpointInput.value, DEFAULT_BASE);
        // For test, assume Ollama /api/tags
        const url = endpoint + (endpoint.includes('/api/tags') ? '' : '/api/tags');
        setStatus('测试中: GET ' + url);
        testButton.disabled = true;
        testButton.textContent = '测试中...';

        try {
            const res = await fetch(url, { method: 'GET' });
            const text = await res.text();
            if (!res.ok) {
                setStatus('失败: ' + res.status + ' ' + res.statusText + '\n响应: ' + text.slice(0, 300), '#d93025');
            } else {
                setStatus('成功: ' + res.status + '\n前 300 字符:\n' + text.slice(0, 300), '#188038');
                loadModels(endpoint, modelSelect.value, true).catch(() => { });
            }
        } catch (err) {
            setStatus('请求错误: ' + (err.message || err), '#d93025');
        } finally {
            testButton.disabled = false;
            testButton.textContent = '测试连接';
        }
    });

    const runTestTranslation = async (text, overrides = {}) => {
        return new Promise((resolve, reject) => {
            const runtime = extensionAPI && extensionAPI.runtime;
            if (!runtime || typeof runtime.connect !== 'function') {
                reject(new Error('扩展运行时不可用，无法执行测试翻译'));
                return;
            }

            let port;
            try {
                port = runtime.connect({ name: 'translate' });
            } catch (err) {
                reject(err instanceof Error ? err : new Error(String(err)));
                return;
            }
            let cumulative = '';
            let settled = false;

            const cleanup = () => {
                if (!settled) {
                    settled = true;
                    try { if (port && typeof port.disconnect === 'function') { port.disconnect(); } } catch (err) { }
                }
            };

            port.onMessage.addListener((msg) => {
                if (!msg || settled) return;
                if (msg.error) {
                    settled = true;
                    cleanup();
                    reject(new Error(msg.error));
                    return;
                }
                if (msg.partial || msg.cumulative) {
                    cumulative = msg.cumulative || msg.partial || cumulative;
                    testResultPre.textContent = cumulative;
                }
                if (msg.done) {
                    settled = true;
                    cleanup();
                    resolve(msg.final || cumulative);
                }
            });

            port.onDisconnect.addListener(() => {
                if (!settled) {
                    settled = true;
                    const errObj = runtime && runtime.lastError;
                    const errMsg = errObj ? (errObj.message || String(errObj)) : '连接已断开';
                    reject(new Error(errMsg));
                }
            });

            try {
                const payload = { text };
                if (overrides.serviceType) payload.serviceType = overrides.serviceType;
                if (overrides.model) payload.model = overrides.model;
                if (overrides.apiEndpoint) payload.apiEndpoint = overrides.apiEndpoint;
                if (overrides.sourceLang) payload.sourceLang = overrides.sourceLang;
                if (overrides.targetLang) payload.targetLang = overrides.targetLang;
                if (overrides.apiKey) payload.apiKey = overrides.apiKey;
                if (overrides.requestTemplate) payload.requestTemplate = overrides.requestTemplate;
                if (overrides.promptTemplate) payload.promptTemplate = overrides.promptTemplate;
                if (overrides.extraHeaders) payload.extraHeaders = overrides.extraHeaders;
                ['temperature', 'min_p', 'presence_penalty', 'top_k', 'top_p', 'num_ctx', 'num_predict', 'enable_thinking', 'think'].forEach((key) => {
                    if (overrides[key] !== undefined && overrides[key] !== null) {
                        payload[key] = overrides[key];
                    }
                });
                if (overrides.debugMode !== undefined) {
                    payload.debugMode = !!overrides.debugMode;
                }
                port.postMessage(payload);
            } catch (err) {
                cleanup();
                reject(err instanceof Error ? err : new Error(String(err)));
            }
        });
    };

    testTranslateButton.addEventListener('click', async () => {
        const text = (testPromptInput.value || '').trim();
        if (!text) {
            testResultPre.textContent = '请输入测试文本';
            return;
        }
        testResultPre.textContent = '测试翻译中...';
        testTranslateButton.disabled = true;
        try {
            const currentType = ensureServiceType(serviceTypeSelect.value || cachedState.serviceType);
            const endpointFallback = currentType === 'openai' ? DEFAULT_OPENAI_ENDPOINT : DEFAULT_BASE;
            const endpoint = normalizeEndpoint(apiEndpointInput.value, endpointFallback);

            const overrides = {
                serviceType: currentType,
                sourceLang: sourceLangSelect.value,
                targetLang: targetLangSelect.value,
                promptLanguage: promptLanguageSelect ? promptLanguageSelect.value : DEFAULT_PROMPT_LANGUAGE,
                apiEndpoint: endpoint,
                model: currentType === 'openai'
                    ? ((modelManualInput.value || '').trim() || cachedState.openai.model || '')
                    : (modelSelect.value || cachedState.ollama.model || FALLBACK_MODELS[0])
            };

            overrides.debugMode = cachedState.debugMode;

            if (promptTemplateTextarea) {
                const liveTemplate = sanitizePromptTemplate(promptTemplateTextarea.value || '');
                if (liveTemplate.trim()) {
                    overrides.promptTemplate = liveTemplate;
                }
            }

            if (currentType === 'openai') {
                const apiKeyVal = apiKeyInput ? (apiKeyInput.value || '') : '';
                let extraHeaders = '';
                if (extraHeadersInput && extraHeadersInput.value.trim()) {
                    try {
                        extraHeaders = JSON.stringify(JSON.parse(extraHeadersInput.value.trim()));
                    } catch (err) {
                        testResultPre.textContent = '自定义 Headers JSON 解析失败: ' + err.message;
                        return;
                    }
                }
                overrides.apiKey = apiKeyVal;
                overrides.requestTemplate = requestTemplateInput ? requestTemplateInput.value : '';
                overrides.extraHeaders = extraHeaders;
            } else {
                if (cachedState.ollama && cachedState.ollama.requestTemplate) {
                    overrides.requestTemplate = cachedState.ollama.requestTemplate;
                }
                if (cachedState.ollama && cachedState.ollama.extraHeaders) {
                    overrides.extraHeaders = cachedState.ollama.extraHeaders;
                }
            }

            const defaults = currentType === 'openai' ? createDefaultOpenAISettings() : createDefaultOllamaSettings();
            const liveParams = readGenerationParamsFromInputs(defaults);
            // include min_p and presence_penalty in test overrides as well
            ['temperature', 'top_k', 'top_p', 'min_p', 'presence_penalty', 'num_ctx', 'num_predict'].forEach((key) => {
                if (liveParams[key] !== undefined && liveParams[key] !== null) {
                    overrides[key] = liveParams[key];
                    if (currentType === 'openai') {
                        cachedState.openai[key] = liveParams[key];
                    } else {
                        cachedState.ollama[key] = liveParams[key];
                    }
                }
            });

            // always include the enable_thinking checkbox state in overrides so background can apply presets
            try {
                overrides.enable_thinking = getThinkingEnabled();
                if (currentType === 'openai') {
                    cachedState.openai.enable_thinking = overrides.enable_thinking;
                } else {
                    cachedState.ollama.enable_thinking = overrides.enable_thinking;
                }
            } catch (e) { }

            const result = await runTestTranslation(text, overrides);
            testResultPre.textContent = result || '[无结果]';
        } catch (err) {
            testResultPre.textContent = '测试翻译失败: ' + (err.message || err);
        } finally {
            testTranslateButton.disabled = false;
        }
    });
});