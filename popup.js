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
    const openOptionsBtn = document.getElementById('openOptions');
    const saveButton = document.getElementById('save');
    const testButton = document.getElementById('test');
    const statusDiv = document.getElementById('status');
    const testPromptInput = document.getElementById('testPrompt');
    const testTranslateButton = document.getElementById('testTranslate');
    const testResultPre = document.getElementById('testResult');

    const DEFAULT_BASE = 'http://localhost:11434';
    const FALLBACK_MODELS = ['llama3:latest', 'gpt-oss:latest', 'qwen3-coder-30b:latest'];

    const setStatus = (text, color = '#555') => {
        statusDiv.textContent = text;
        statusDiv.style.color = color;
    };

    const normalizeEndpoint = (value) => {
        const trimmed = (value || '').trim();
        const endpoint = trimmed || DEFAULT_BASE;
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

    if (openOptionsBtn) {
        openOptionsBtn.addEventListener('click', () => {
            try {
                chrome.runtime.openOptionsPage(() => {
                    if (chrome.runtime.lastError) {
                        setStatus('无法打开设置页面: ' + chrome.runtime.lastError.message, '#d93025');
                    }
                });
            } catch (err) {
                setStatus('无法打开设置页面: ' + (err.message || err), '#d93025');
            }
        });
    }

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

    chrome.storage.sync.get(['model', 'serviceType', 'sourceLang', 'targetLang', 'apiEndpoint', 'apiKey', 'requestTemplate', 'extraHeaders'], (result) => {
        if (result.sourceLang) {
            sourceLangSelect.value = result.sourceLang;
        }
        if (result.targetLang) {
            targetLangSelect.value = result.targetLang;
        }
        if (result.serviceType) serviceTypeSelect.value = result.serviceType;

        const initialEndpoint = result.apiEndpoint || DEFAULT_BASE;
        apiEndpointInput.value = initialEndpoint;
        if (result.apiKey) apiKeyInput.value = result.apiKey;
        if (result.requestTemplate) requestTemplateInput.value = result.requestTemplate;
        if (extraHeadersInput) {
            if (result.extraHeaders) {
                if (typeof result.extraHeaders === 'string') {
                    extraHeadersInput.value = result.extraHeaders;
                } else {
                    try {
                        extraHeadersInput.value = JSON.stringify(result.extraHeaders, null, 2);
                    } catch (err) {
                        extraHeadersInput.value = String(result.extraHeaders);
                    }
                }
            } else {
                extraHeadersInput.value = '';
            }
        }
        // show/hide OpenAI-specific fields
        const isOpenAI = serviceTypeSelect.value === 'openai';
        openaiSettings.style.display = isOpenAI ? 'block' : 'none';

        // show model UI accordingly
        if (!isOpenAI) {
            modelSelect.style.display = '';
            modelManualInput.style.display = 'none';
        } else {
            modelSelect.style.display = 'none';
            modelManualInput.style.display = 'block';
            if (result.model) modelManualInput.value = result.model;
        }

        loadModels(initialEndpoint, result.model || modelSelect.value).catch((err) => {
            console.error('初始化模型列表失败:', err);
        });
    });

    saveButton.addEventListener('click', () => {
        const model = modelSelect.value || FALLBACK_MODELS[0];
        const sourceLang = sourceLangSelect.value;
        const targetLang = targetLangSelect.value;
        const apiEndpoint = normalizeEndpoint(apiEndpointInput.value);
        const apiKey = (apiKeyInput && apiKeyInput.value) ? apiKeyInput.value : '';
        let extraHeaders = '';
        if (extraHeadersInput && extraHeadersInput.value.trim()) {
            const raw = extraHeadersInput.value.trim();
            try {
                const parsed = JSON.parse(raw);
                extraHeaders = JSON.stringify(parsed);
            } catch (err) {
                setStatus('自定义 Headers JSON 解析失败: ' + err.message, '#d93025');
                return;
            }
        }

        const requestTemplate = requestTemplateInput.value || '';
        const serviceType = serviceTypeSelect.value || 'ollama';
        const modelToSave = serviceType === 'ollama' ? modelSelect.value : (modelManualInput.value || modelSelect.value);

        chrome.storage.sync.set({
            model: modelToSave,
            serviceType,
            sourceLang,
            targetLang,
            apiEndpoint,
            apiKey,
            requestTemplate,
            extraHeaders
            // devMode has been removed
        }, () => {
            saveButton.textContent = '已保存';
            setTimeout(() => {
                saveButton.textContent = '保存设置';
            }, 1000);
        });

        loadModels(apiEndpoint, model, true).catch(() => { });
    });

    apiEndpointInput.addEventListener('change', () => {
        loadModels(apiEndpointInput.value, modelSelect.value).catch(() => { });
    });

    serviceTypeSelect.addEventListener('change', () => {
        const isOpenAI = serviceTypeSelect.value === 'openai';
        openaiSettings.style.display = isOpenAI ? 'block' : 'none';

        if (!isOpenAI) {
            modelSelect.style.display = '';
            modelManualInput.style.display = 'none';
            // refresh models for Ollama
            loadModels(apiEndpointInput.value, modelSelect.value).catch(() => { });
        } else {
            modelSelect.style.display = 'none';
            modelManualInput.style.display = 'block';
        }
    });

    testButton.addEventListener('click', async () => {
        const endpoint = normalizeEndpoint(apiEndpointInput.value);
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
    }); const runTestTranslation = async (text, overrides = {}) => {
        return new Promise((resolve, reject) => {
            const port = chrome.runtime.connect({ name: 'translate' });
            let cumulative = '';
            let settled = false;

            const cleanup = () => {
                if (!settled) {
                    settled = true;
                    try { port.disconnect(); } catch (err) { }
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
                    const errMsg = chrome.runtime.lastError ? chrome.runtime.lastError.message : '连接已断开';
                    reject(new Error(errMsg));
                }
            });

            try {
                const payload = { text };
                if (overrides.model) payload.model = overrides.model;
                if (overrides.apiEndpoint) payload.apiEndpoint = overrides.apiEndpoint;
                if (overrides.sourceLang) payload.sourceLang = overrides.sourceLang;
                if (overrides.targetLang) payload.targetLang = overrides.targetLang;
                if (overrides.apiKey) payload.apiKey = overrides.apiKey;
                if (overrides.requestTemplate) payload.requestTemplate = overrides.requestTemplate;
                if (overrides.extraHeaders) payload.extraHeaders = overrides.extraHeaders;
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
            // include explicit source/target so test uses chosen languages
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
            const result = await runTestTranslation(text, {
                sourceLang: sourceLangSelect.value,
                targetLang: targetLangSelect.value,
                apiKey: apiKeyVal,
                extraHeaders: extraHeaders
            });
            testResultPre.textContent = result || '[无结果]';
        } catch (err) {
            testResultPre.textContent = '测试翻译失败: ' + (err.message || err);
        } finally {
            testTranslateButton.disabled = false;
        }
    });
});