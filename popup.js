// popup.js - 插件设置

document.addEventListener('DOMContentLoaded', () => {
    const modelSelect = document.getElementById('model');
    const sourceLangSelect = document.getElementById('sourceLang');
    const targetLangSelect = document.getElementById('targetLang');
    const apiBaseInput = document.getElementById('apiBaseUrl');
    const serviceTypeSelect = document.getElementById('serviceType');
    const modelManualInput = document.getElementById('modelManual');
    const apiKeyInput = document.getElementById('apiKey');
    const apiGeneratePathInput = document.getElementById('apiGeneratePath');
    const requestTemplateInput = document.getElementById('requestTemplate');
    const openaiSettings = document.getElementById('openaiSettings');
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

    const normalizeBase = (value) => {
        const trimmed = (value || '').trim();
        const base = trimmed || DEFAULT_BASE;
        return base.replace(/\/$/, '');
    };

    const populateModels = (models, preferred) => {
        modelSelect.innerHTML = '';
        models.forEach((name) => {
            const option = document.createElement('option');
            option.value = name;
            option.textContent = name;
            modelSelect.appendChild(option);
        });

        if (preferred && models.includes(preferred)) {
            modelSelect.value = preferred;
        } else if (models.length > 0) {
            modelSelect.value = models[0];
        }

        modelSelect.disabled = models.length === 0;
    };

    const fallbackPopulate = (preferred) => {
        const chosen = preferred && FALLBACK_MODELS.includes(preferred) ? preferred : FALLBACK_MODELS[0];
        populateModels(FALLBACK_MODELS, chosen);
    };

    const loadModels = async (baseUrl, preferred, silent = false) => {
        const normalized = normalizeBase(baseUrl);
        if (!silent) setStatus('正在获取模型列表...');

        try {
            const res = await fetch(normalized + '/api/tags', { method: 'GET' });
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

            const models = (data.models || [])
                .map((item) => item && (item.name || item.model))
                .filter((name, index, arr) => typeof name === 'string' && name && arr.indexOf(name) === index);

            if (!models.length) {
                throw new Error('模型列表为空');
            }

            populateModels(models, preferred);
            if (!silent) {
                setStatus(`模型加载成功，共 ${models.length} 个`);
            }
        } catch (err) {
            console.warn('加载模型列表失败:', err);
            fallbackPopulate(preferred);
            if (!silent) {
                setStatus('获取模型失败: ' + (err.message || err), '#d93025');
            }
        }
    };

    chrome.storage.sync.get(['model', 'serviceType', 'sourceLang', 'targetLang', 'apiBaseUrl', 'apiKey', 'apiGeneratePath', 'requestTemplate'], (result) => {
        if (result.sourceLang) {
            sourceLangSelect.value = result.sourceLang;
        }
        if (result.targetLang) {
            targetLangSelect.value = result.targetLang;
        }
        if (result.serviceType) serviceTypeSelect.value = result.serviceType;

        const initialBase = result.apiBaseUrl || DEFAULT_BASE;
        apiBaseInput.value = initialBase;
        if (result.apiKey) apiKeyInput.value = result.apiKey;
        if (result.apiGeneratePath) document.getElementById('apiGeneratePath').value = result.apiGeneratePath;
        if (result.requestTemplate) document.getElementById('requestTemplate').value = result.requestTemplate;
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

        loadModels(initialBase, result.model || modelSelect.value).catch((err) => {
            console.error('初始化模型列表失败:', err);
        });
    });

    saveButton.addEventListener('click', () => {
        const model = modelSelect.value || FALLBACK_MODELS[0];
        const sourceLang = sourceLangSelect.value;
        const targetLang = targetLangSelect.value;
        const apiBaseUrl = normalizeBase(apiBaseInput.value);
        const apiKey = (apiKeyInput && apiKeyInput.value) ? apiKeyInput.value : '';

        const apiGeneratePath = document.getElementById('apiGeneratePath').value || '';
        const requestTemplate = document.getElementById('requestTemplate').value || '';
        const serviceType = serviceTypeSelect.value || 'ollama';
        const modelToSave = serviceType === 'ollama' ? modelSelect.value : (modelManualInput.value || modelSelect.value);

        chrome.storage.sync.set({
            model: modelToSave,
            serviceType,
            sourceLang,
            targetLang,
            apiBaseUrl,
            apiKey,
            apiGeneratePath,
            requestTemplate
        }, () => {
            saveButton.textContent = '已保存';
            setTimeout(() => {
                saveButton.textContent = '保存设置';
            }, 1000);
        });

        loadModels(apiBaseUrl, model, true).catch(() => { });
    });

    apiBaseInput.addEventListener('change', () => {
        loadModels(apiBaseInput.value, modelSelect.value).catch(() => { });
    });

    serviceTypeSelect.addEventListener('change', () => {
        const isOpenAI = serviceTypeSelect.value === 'openai';
        openaiSettings.style.display = isOpenAI ? 'block' : 'none';

        if (!isOpenAI) {
            modelSelect.style.display = '';
            modelManualInput.style.display = 'none';
            // refresh models for Ollama
            loadModels(apiBaseInput.value, modelSelect.value).catch(() => { });
        } else {
            modelSelect.style.display = 'none';
            modelManualInput.style.display = 'block';
        }
    });

    testButton.addEventListener('click', async () => {
        const base = normalizeBase(apiBaseInput.value);
        const url = base + '/api/tags';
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
                loadModels(base, modelSelect.value, true).catch(() => { });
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
                if (overrides.apiBaseUrl) payload.apiBaseUrl = overrides.apiBaseUrl;
                if (overrides.sourceLang) payload.sourceLang = overrides.sourceLang;
                if (overrides.targetLang) payload.targetLang = overrides.targetLang;
                if (overrides.apiKey) payload.apiKey = overrides.apiKey;
                if (overrides.apiGeneratePath) payload.apiGeneratePath = overrides.apiGeneratePath;
                if (overrides.requestTemplate) payload.requestTemplate = overrides.requestTemplate;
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
            const result = await runTestTranslation(text, {
                sourceLang: sourceLangSelect.value,
                targetLang: targetLangSelect.value,
                apiKey: apiKeyVal
            });
            testResultPre.textContent = result || '[无结果]';
        } catch (err) {
            testResultPre.textContent = '测试翻译失败: ' + (err.message || err);
        } finally {
            testTranslateButton.disabled = false;
        }
    });
});