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

    // UI / runtime constants (candidates for centralization)
    const STORAGE_PREFIX = 'etranslate:';
    // UI-local values (left in their modules by default): MOUSE_THROTTLE_MS, ICON_SIZE, ICON_MARGIN
    const MAX_TRANSLATE_LENGTH = 25600;
    const MAX_AUTO_TRANSLATE_PER_SEC = 1;
    const MIN_SELECTION_DISTANCE = 5;
    const MAX_SELECTION_TIME = 2000;

    // OpenAI / request-related defaults that were previously local
    const DEFAULT_OPENAI_REQUEST_TEMPLATE = `{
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

    // Storage fallback prefix used by some modules
    const STORAGE_FALLBACK_PREFIX = 'etranslate:settings:';

    // Other library-level defaults
    const MIN_NUM_PREDICT = 512;

    const REASONING_MODEL_HINTS = [
        'deepseek-r1',
        'deepseek-r0',
        'deepseek-reasoner',
        'o1',
        'o3',
        'o4',
        'reason',
        'think',
        'qwen3',
        'qwen2',
        'claude-3.7-sonnet-thinking',
        'claude-3.7-haiku-thinking',
        'claude-3.6-sonnet-thinking',
        'gemini-1.5-pro-exp',
        'gemini-1.5-flash-thinking',
        'gemini-2.0-flash-thinking'
    ];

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
        ,
        // added UI constants
        STORAGE_PREFIX,
        MAX_TRANSLATE_LENGTH,
        MAX_AUTO_TRANSLATE_PER_SEC,
        MIN_SELECTION_DISTANCE,
        MAX_SELECTION_TIME,
        // added OpenAI/request and misc defaults
        DEFAULT_OPENAI_REQUEST_TEMPLATE,
        STORAGE_FALLBACK_PREFIX,
        MIN_NUM_PREDICT,
        REASONING_MODEL_HINTS
    };

    if (root) root.etr_constants = etr_constants;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
