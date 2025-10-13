(function (root) {
    if (root && root.etr_constants) return;

    const DEFAULT_PROMPT_LANGUAGE = 'zh';

    const PROMPT_TEMPLATES = {
        zh: [
            '你是一位专业翻译。将以下文本翻译为 **{{targetLangName}}**，并完美保留原始格式。直接输出译文，不要添加任何额外内容和备注。',
            '---',
            '{{text}}'
        ].join('\n'),
        en: [
            'Translate to **{{targetLangName}}**. Preserve original formatting. Output only the translation, do not add any extra content.',
            '---',
            '{{text}}'
        ].join('\n'),
        ja: [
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
        temperature: 0.90,
        top_k: 128,
        top_p: 0.7,
        min_p: 0,
        presence_penalty: 0,
        enable_thinking: false,
        think: false,
        num_ctx: 32768,
        num_predict: 12800
    };

    const DEFAULT_OPENAI_SETTINGS = {
        model: 'gpt-4o-mini',
        apiEndpoint: 'https://api.openai.com/v1/chat/completions',
        apiKey: '',
        requestTemplate: '',
        extraHeaders: '',
        temperature: 0.90,
        top_k: 128,
        top_p: 0.7,
        min_p: 0,
        presence_penalty: 0,
        enable_thinking: false,
        think: false,
        num_ctx: 32768,
        num_predict: 12800
    };

    const DEFAULT_COMMON_SETTINGS = {
        serviceType: 'ollama',
        sourceLang: 'zh',
        targetLang: 'en'
    };

    const DEFAULT_BASE = 'http://localhost:11434';
    const DEFAULT_OPENAI_ENDPOINT = 'https://api.openai.com/v1/chat/completions';

    const FALLBACK_MODELS = ['llama3:latest', 'gpt-oss:latest', 'qwen3-coder-30b:latest'];

    const etr_constants = {
        PROMPT_TEMPLATES,
        DEFAULT_PROMPT_LANGUAGE,
        getDefaultPromptTemplate,
        DEFAULT_PROMPT_TEMPLATE,
        DEFAULT_OLLAMA_SETTINGS,
        DEFAULT_OPENAI_SETTINGS,
        DEFAULT_COMMON_SETTINGS,
        DEFAULT_BASE,
        DEFAULT_OPENAI_ENDPOINT,
        FALLBACK_MODELS
    };

    if (root) root.etr_constants = etr_constants;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
