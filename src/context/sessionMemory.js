const { eventStore } = require('./eventStore');
const { formatEvent } = require('./shortTermContext');
const { logTransportEvent } = require('../utils/transportLogger');
const { runSummarizer } = require('../utils/llmText');

// Resumen inicial tras 5 turnos; luego cada 5 turnos con un mínimo de 30 s entre generaciones.
const DEFAULT_MIN_TURNS_BETWEEN_UPDATES = 5;
const DEFAULT_MIN_INTERVAL_MS = 30000;
const SUMMARY_MAX_TOKENS = 1024;

const SUMMARY_PROMPT = `You are a session memory summarizer for an assistant that helps during interviews, meetings or calls.
Given the previous summary and the new session events, produce an updated structured summary.

Use this structure:
- Candidate: key facts about the person (skills, experience, tools, role)
- Topics discussed: short list of topics covered
- Previous claims: claims or statements the person made
- Important context: anything notable (limitations, constraints, preferences)

Rules:
- Keep ALL important facts from the previous summary. Do not lose information.
- Add new facts found in the new events.
- Keep it concise and factual. No fluff.
- Write the summary in the same language as the conversation.

Previous summary:
%PREVIOUS%

New events since last summary:
%EVENTS%

Updated summary:`;

function buildSummaryPrompt(previousSummary, eventsText) {
    const previous = previousSummary ? previousSummary : 'No previous summary (first generation).';
    return SUMMARY_PROMPT.replace('%PREVIOUS%', previous).replace('%EVENTS%', eventsText);
}

function serializeEvents(events) {
    return events.map(event => `[${new Date(event.timestamp).toISOString()}] (${event.type}) ${formatEvent(event)}`).join('\n');
}

/**
 * Memoria de sesión: resumen estructurado de lo importante de toda la sesión.
 * Se actualiza periódicamente a partir de los eventos nuevos del Event Store,
 * combinando el resumen anterior con los eventos recientes.
 * No persiste entre ejecuciones y degrada sin romper la app si falla.
 */
function createSessionMemory(options = {}) {
    const minTurns = options.minTurns ?? DEFAULT_MIN_TURNS_BETWEEN_UPDATES;
    const minIntervalMs = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;

    let summary = null;
    let lastUpdated = null;
    let generationCount = 0;
    let lastProcessedTimestamp = 0;
    let lastUpdateTurnCount = -minTurns;
    let isUpdating = false;

    async function update() {
        if (isUpdating) return false;
        isUpdating = true;
        const startTime = Date.now();
        try {
            const events = eventStore.getAll().filter(event => event.timestamp > lastProcessedTimestamp);
            if (events.length === 0) return false;
            if (lastUpdated && Date.now() - lastUpdated < minIntervalMs) return false;

            const prompt = buildSummaryPrompt(summary, serializeEvents(events));
            const newSummary = await runSummarizer(prompt, { maxTokens: SUMMARY_MAX_TOKENS });
            if (!newSummary) return false;

            summary = newSummary;
            lastUpdated = Date.now();
            generationCount += 1;
            lastProcessedTimestamp = events[events.length - 1].timestamp;
            const durationMs = Date.now() - startTime;
            console.log(`[Context] Session memory updated (generation ${generationCount}, ${durationMs}ms, ${summary.length} chars)`);
            logTransportEvent('context.memory_update', {
                generation: generationCount,
                durationMs,
                summaryChars: summary.length,
                newEvents: events.length,
            });
            return true;
        } catch (error) {
            console.error('[Context] Session memory update failed:', error.message);
            return false;
        } finally {
            isUpdating = false;
        }
    }

    function updateIfDue(completedTurns) {
        if (completedTurns - lastUpdateTurnCount < minTurns) return;
        if (lastUpdated && Date.now() - lastUpdated < minIntervalMs) return;
        lastUpdateTurnCount = completedTurns;
        update();
    }

    function get() {
        return { summary, lastUpdated, generationCount };
    }

    function clear() {
        summary = null;
        lastUpdated = null;
        generationCount = 0;
        lastProcessedTimestamp = 0;
        lastUpdateTurnCount = -minTurns;
    }

    return {
        update,
        updateIfDue,
        get,
        clear,
    };
}

// Singleton usado por el proceso main (patrón de módulo de la app).
const sessionMemory = createSessionMemory();

module.exports = {
    createSessionMemory,
    sessionMemory,
    buildSummaryPrompt,
    DEFAULT_MIN_TURNS_BETWEEN_UPDATES,
};
