const { GoogleGenAI } = require('@google/genai');
const { getGroqApiKey, getApiKey, getConfig, incrementLimitCount, incrementCharUsage, getAvailableModel } = require('../storage');

const DEFAULT_MAX_TOKENS = 1024;

async function summarizeWithGroq(prompt, maxTokens = DEFAULT_MAX_TOKENS) {
    const groqApiKey = getGroqApiKey();
    const model = getConfig().groqModel;

    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${groqApiKey}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            model,
            messages: [{ role: 'user', content: prompt }],
            temperature: 0.2,
            max_completion_tokens: maxTokens,
        }),
    });

    if (!response.ok) {
        throw new Error(`Groq summary HTTP ${response.status}`);
    }

    const json = await response.json();
    const summaryText = json.choices?.[0]?.message?.content?.trim() || '';
    if (summaryText) {
        const modelKey = model.split('/').pop();
        incrementCharUsage('groq', modelKey, prompt.length + summaryText.length);
    }
    return summaryText;
}

async function summarizeWithGemini(prompt) {
    const apiKey = getApiKey();
    const model = getAvailableModel();

    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
        model,
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
    });

    incrementLimitCount(model);
    return response.text?.trim() || '';
}

// El resumidor prioriza Groq (rápido y barato); sin él, cae a Gemini.
async function runSummarizer(prompt, options = {}) {
    if (getGroqApiKey()) {
        return summarizeWithGroq(prompt, options.maxTokens ?? DEFAULT_MAX_TOKENS);
    }
    if (getApiKey()) {
        return summarizeWithGemini(prompt);
    }
    throw new Error('No summarizer provider configured (Groq or Gemini API key required)');
}

module.exports = {
    runSummarizer,
    summarizeWithGroq,
    summarizeWithGemini,
    DEFAULT_MAX_TOKENS,
};
