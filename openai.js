// openai.js - OpenAI specific request builder
export function buildOpenAIRequest(baseOrUrl, prompt, model, apiKey) {
    // baseOrUrl may be a base (https://api.openai.com) or a full path; normalize
    const base = (baseOrUrl || 'https://api.openai.com').replace(/\/$/, '');
    const fetchUrl = base.endsWith('/v1') || /\/v1\//.test(base) ? base : base + '/v1/chat/completions';

    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

    const body = JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], stream: true });
    return { fetchUrl, headers, body };
}
