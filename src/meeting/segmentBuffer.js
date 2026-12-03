// Gemini Live entrega la transcripción en fragmentos de pocas palabras. El búfer los
// agrupa en segmentos legibles y los cierra tras un silencio, al cambiar de hablante
// o al superar un tamaño máximo, sin depender de los turnos del modelo (en modo
// reunión el modelo no responde y los turnos no son fiables como delimitador).
const DEFAULT_IDLE_MS = 2500;
const DEFAULT_MAX_CHARS = 1200;

function normalizeText(text) {
    return text.replace(/\s+/g, ' ').trim();
}

/**
 * @param {object} options
 * @param {(segment: {text: string, speaker: string|null, timestamp: number}) => void} options.onFlush
 * @param {number} [options.idleMs]
 * @param {number} [options.maxChars]
 * @param {{setTimeout: Function, clearTimeout: Function}} [options.timers]
 * @param {() => number} [options.now]
 */
function createSegmentBuffer({ onFlush, idleMs = DEFAULT_IDLE_MS, maxChars = DEFAULT_MAX_CHARS, timers = globalThis, now = () => Date.now() }) {
    let text = '';
    let speaker = null;
    let startedAt = null;
    let timer = null;

    function clearTimer() {
        if (timer) {
            timers.clearTimeout(timer);
            timer = null;
        }
    }

    function flush() {
        clearTimer();
        const content = normalizeText(text);
        const segment = content ? { text: content, speaker, timestamp: startedAt } : null;
        text = '';
        speaker = null;
        startedAt = null;
        if (segment) {
            try {
                onFlush(segment);
            } catch (error) {
                console.warn('[Meeting] Segment flush handler failed:', error.message);
            }
        }
        return segment;
    }

    function push(chunk, chunkSpeaker = null) {
        if (typeof chunk !== 'string' || chunk.trim() === '') return;
        if (text && chunkSpeaker !== speaker) flush();
        if (!text) {
            startedAt = now();
            speaker = chunkSpeaker;
        }
        text += chunk;
        if (text.length >= maxChars) {
            flush();
            return;
        }
        clearTimer();
        timer = timers.setTimeout(flush, idleMs);
    }

    function peek() {
        return { text: normalizeText(text), speaker };
    }

    return { push, flush, peek };
}

module.exports = {
    createSegmentBuffer,
    DEFAULT_IDLE_MS,
    DEFAULT_MAX_CHARS,
};
