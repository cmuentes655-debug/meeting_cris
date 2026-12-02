const { runSummarizer } = require('../utils/llmText');

// Los artefactos son un JSON pequeño; 2048 tokens sobran para notas y correo.
const ARTIFACTS_MAX_TOKENS = 2048;

// Límite de conversación incluida en el prompt, en caracteres.
const MAX_TRANSCRIPT_CHARS = 20000;

const ARTIFACTS_PROMPT = `You are a post-session assistant. After a call, interview or meeting, you produce the follow-up material the user needs.
Use the session summary and the conversation transcript below.

Return ONLY a valid JSON object, with no markdown fences and no extra text, using this exact shape:
{
  "notes": "A concise structured summary of the meeting in markdown: key points, decisions and relevant context.",
  "actionItems": ["Concrete next step with owner if known", "..."],
  "openQuestions": ["Unresolved question worth following up", "..."],
  "followUpEmail": {
    "subject": "Short subject line",
    "body": "A ready-to-send follow-up email in markdown, professional and concise."
  }
}

Rules:
- Write everything in the same language as the conversation.
- Keep notes factual and compact.
- actionItems and openQuestions must be arrays of strings; use an empty array if there is nothing.
- Do not invent facts that are not present in the summary or transcript.

Session summary:
%SUMMARY%

Conversation transcript:
%TRANSCRIPT%

JSON:`;

function formatConversation(conversationHistory = []) {
    const turns = Array.isArray(conversationHistory) ? conversationHistory : [];
    const lines = turns.map(turn => {
        const parts = [];
        if (turn.transcription) parts.push(`[Interviewer]: ${turn.transcription}`);
        if (turn.ai_response) parts.push(`[Your answer]: ${turn.ai_response}`);
        return parts.join('\n');
    });
    return lines.filter(Boolean).join('\n\n');
}

function buildArtifactsPrompt({ summary = null, conversationHistory = [], transcript = null } = {}) {
    const transcriptText = transcript ?? formatConversation(conversationHistory);
    const clippedTranscript =
        transcriptText.length > MAX_TRANSCRIPT_CHARS
            ? `[...inicio de la conversación omitido...]\n\n${transcriptText.slice(-MAX_TRANSCRIPT_CHARS)}`
            : transcriptText;

    return ARTIFACTS_PROMPT.replace('%SUMMARY%', summary || 'No session summary available.')
        .replace('%TRANSCRIPT%', clippedTranscript || 'No conversation recorded.')
        .trim();
}

function asStringArray(value) {
    if (!Array.isArray(value)) return [];
    return value
        .map(item => (typeof item === 'string' ? item.trim() : ''))
        .filter(Boolean);
}

function normalizeFollowUpEmail(value) {
    if (!value || typeof value !== 'object') return null;
    const subject = typeof value.subject === 'string' ? value.subject.trim() : '';
    const body = typeof value.body === 'string' ? value.body.trim() : '';
    if (!subject && !body) return null;
    return { subject, body };
}

function extractJson(raw) {
    if (typeof raw !== 'string') return null;
    const start = raw.indexOf('{');
    const end = raw.lastIndexOf('}');
    if (start === -1 || end === -1 || end <= start) return null;
    try {
        return JSON.parse(raw.slice(start, end + 1));
    } catch {
        return null;
    }
}

/**
 * Convierte la respuesta cruda del modelo en artefactos estructurados.
 * Si no se puede parsear el JSON, conserva el texto como notas en lugar de
 * perder la información.
 */
function parseArtifacts(raw) {
    const parsed = extractJson(raw);
    if (!parsed || typeof parsed !== 'object') {
        return {
            notes: typeof raw === 'string' ? raw.trim() : '',
            actionItems: [],
            openQuestions: [],
            followUpEmail: null,
            parseFailed: true,
        };
    }

    return {
        notes: typeof parsed.notes === 'string' ? parsed.notes.trim() : '',
        actionItems: asStringArray(parsed.actionItems),
        openQuestions: asStringArray(parsed.openQuestions),
        followUpEmail: normalizeFollowUpEmail(parsed.followUpEmail),
        parseFailed: false,
    };
}

/**
 * Genera los artefactos de cierre de sesión. El summarizer se inyecta para
 * poder testear y para reutilizar el proveedor configurado (Groq o Gemini).
 */
async function generateSessionArtifacts({ summary = null, conversationHistory = [], summarize = runSummarizer } = {}) {
    const prompt = buildArtifactsPrompt({ summary, conversationHistory });
    const raw = await summarize(prompt, { maxTokens: ARTIFACTS_MAX_TOKENS });
    if (!raw) return null;
    return parseArtifacts(raw);
}

module.exports = {
    ARTIFACTS_MAX_TOKENS,
    MAX_TRANSCRIPT_CHARS,
    formatConversation,
    buildArtifactsPrompt,
    parseArtifacts,
    generateSessionArtifacts,
};
