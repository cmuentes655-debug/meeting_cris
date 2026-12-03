const { eventStore } = require('./eventStore');
const { formatEvent } = require('./shortTermContext');
const { logTransportEvent } = require('../utils/transportLogger');
const { runSummarizer } = require('../utils/llmText');

// En reuniones llegan segmentos de transcripción cada pocos segundos: se resume cada
// 8 segmentos con un mínimo de 60 s entre generaciones para cuidar la cuota gratuita.
const DEFAULT_MIN_TURNS_BETWEEN_UPDATES = 8;
const DEFAULT_MIN_INTERVAL_MS = 60000;
const SUMMARY_MAX_TOKENS = 2048;

const SUMMARY_PROMPT = `You are the live note-taker of a team planning meeting (business development: sales and marketing, with the Research area present).
Given the previous summary and the new transcript segments, produce an updated structured summary in markdown.

Use this structure:
## Temas tratados
## Decisiones
## Compromisos (quién, qué, cuándo)
## Preguntas abiertas
## Menciones o preguntas para Investigación / desarrollo
## Cifras, fechas y nombres mencionados

Rules:
- Keep ALL important facts from the previous summary. Do not lose information.
- Add new facts found in the new segments. Update items that changed.
- The transcript comes from speech recognition: ignore filler words and fix obvious recognition errors only when the meaning is clear.
- Speaker labels (Hablante N) are automatic and may be wrong; do not invent real names.
- Keep it concise and factual. Do not invent anything that is not in the transcript.
- Write the summary in Spanish.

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

    // force ignora el intervalo mínimo (resumen final al cerrar la reunión).
    async function update({ force = false } = {}) {
        if (isUpdating) return false;
        isUpdating = true;
        const startTime = Date.now();
        try {
            const events = eventStore.getAll().filter(event => event.timestamp > lastProcessedTimestamp);
            if (events.length === 0) return false;
            if (!force && lastUpdated && Date.now() - lastUpdated < minIntervalMs) return false;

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

    // Devuelve una promesa que resuelve true si el resumen cambió.
    function updateIfDue(completedTurns) {
        if (completedTurns - lastUpdateTurnCount < minTurns) return Promise.resolve(false);
        if (lastUpdated && Date.now() - lastUpdated < minIntervalMs) return Promise.resolve(false);
        lastUpdateTurnCount = completedTurns;
        return update();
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
