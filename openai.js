// openai.js - OpenAI and compatible API request builder

/**
 * 构建 OpenAI 或兼容服务的 API 请求参数。
 *
 * @param {object} settings - 配置对象
 * @param {string} settings.apiBaseUrl - 服务的根 URL (例如 "https://api.openai.com/v1")
 * @param {string} [settings.apiGeneratePath] - API 的具体路径 (例如 "/chat/completions")。如果以 http/https 开头，则作为完整 URL 使用。
 * @param {string} settings.prompt - 用户输入的提示词。
 * @param {string} settings.model - 要使用的模型名称。
 * @param {string} [settings.apiKey] - API 密钥。
 * @param {boolean} [settings.stream=true] - 是否使用流式响应。
 * @param {string} [settings.requestTemplate] - 一个 JSON 字符串模板，用于构建请求体。
 * @returns {{fetchUrl: string, headers: object, body: string}} - 用于 fetch 的参数。
 */
export function buildOpenAIRequest(settings) {
    const {
        apiBaseUrl,
        apiGeneratePath,
        prompt,
        model,
        apiKey,
        stream = true, // 默认启用流式传输
        requestTemplate
    } = settings;

    // --- 1. 构建最终的请求 URL (更健壮的逻辑) ---
    const sanitizedBaseUrl = (apiBaseUrl || 'https://api.openai.com').replace(/\/$/, '');
    const path = apiGeneratePath || '/chat/completions'; // 默认路径

    let fetchUrl;
    // 如果路径是完整的 URL，则直接使用它，忽略 BaseUrl
    if (path.startsWith('http://') || path.startsWith('https://')) {
        fetchUrl = path;
    } else {
        // 否则，拼接 BaseUrl 和路径
        fetchUrl = `${sanitizedBaseUrl}${path}`;
    }

    // --- 2. 构建请求头 ---
    const headers = {
        'Content-Type': 'application/json'
    };
    if (apiKey) {
        headers['Authorization'] = `Bearer ${apiKey}`;
    }

    // --- 3. 构建请求体 (使用模板，提供最大灵活性) ---
    // Prefer centralized request template if available
    const _etr = (typeof globalThis !== 'undefined' && globalThis.etr_constants) ? globalThis.etr_constants : {};
    const defaultTemplate = requestTemplate || _etr.DEFAULT_OPENAI_REQUEST_TEMPLATE || `{
        "model": "{{model}}",
        "messages": [
            { "role": "user", "content": {{prompt}} }
        ],
        "stream": {{stream}},
        "temperature": {{temperature}},
        "top_p": {{top_p}},
        "max_tokens": {{num_predict}},
        "presence_penalty": {{presence_penalty}},
        "min_p": {{min_p}}
    }`;

    // 使用用户提供的模板，否则使用默认模板
    let bodyStr = requestTemplate || defaultTemplate;

    // 使用占位符替换，确保 JSON 字符串的正确性
    // JSON.stringify 会自动处理引号和特殊字符转义
    const replacements = {
        '{{model}}': JSON.stringify(model),
        '{{prompt}}': JSON.stringify(prompt),
        '{{messages}}': JSON.stringify([{ role: 'user', content: prompt }]), // 兼容需要 messages 对象的模板
        '{{stream}}': String(stream) // stream 是布尔值，不需要引号
    };

    // also support numeric sampling placeholders if provided in settings
    if (typeof settings.temperature !== 'undefined') replacements['{{temperature}}'] = JSON.stringify(settings.temperature);
    if (typeof settings.top_p !== 'undefined') replacements['{{top_p}}'] = JSON.stringify(settings.top_p);
    if (typeof settings.num_predict !== 'undefined') replacements['{{num_predict}}'] = JSON.stringify(settings.num_predict);
    if (typeof settings.presence_penalty !== 'undefined') replacements['{{presence_penalty}}'] = JSON.stringify(settings.presence_penalty);
    if (typeof settings.min_p !== 'undefined') replacements['{{min_p}}'] = JSON.stringify(settings.min_p);

    // 执行替换
    for (const placeholder in replacements) {
        // Use a global RegExp to support environments without replaceAll
        const esc = placeholder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        bodyStr = bodyStr.replace(new RegExp(esc, 'g'), replacements[placeholder]);
    }

    // 尝试解析以验证最终的 body 是否为有效的 JSON
    try {
        JSON.parse(bodyStr);
    } catch (error) {
        console.error("构建的请求体不是有效的 JSON:", bodyStr);
        // 抛出一个更友好的错误，而不是让 fetch 失败
        throw new Error(`请求模板无效或替换后产生错误的 JSON。错误: ${error.message}`);
    }

    return {
        fetchUrl,
        headers,
        body: bodyStr
    };
}