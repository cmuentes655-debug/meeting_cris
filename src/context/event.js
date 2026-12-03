const { randomUUID } = require('crypto');

// Tipos de eventos que la aplicación ya produce, normalizados.
const EVENT_TYPES = {
    CONVERSATION_TURN: 'conversation_turn',
    // Segmento de transcripción de una reunión (sin respuesta del asistente).
    TRANSCRIPT: 'transcript',
    USER_MESSAGE: 'user_message',
    SCREEN_ANALYSIS: 'screen_analysis',
    SYSTEM_EVENT: 'system_event',
};

// Fuentes posibles de cada evento (provider o usuario).
const EVENT_SOURCES = {
    GEMINI: 'gemini',
    GROQ: 'groq',
    LOCAL: 'local',
    CLOUD: 'cloud',
    USER: 'user',
    SYSTEM: 'system',
};

/**
 * Crea un evento normalizado de contexto.
 * El shape es estable: id, timestamp, type, source, content, metadata.
 */
function createEvent({ type, source, content = null, metadata = {} }) {
    if (!Object.values(EVENT_TYPES).includes(type)) {
        throw new Error(`Unknown event type: ${type}`);
    }
    if (!Object.values(EVENT_SOURCES).includes(source)) {
        throw new Error(`Unknown event source: ${source}`);
    }
    if (content !== null && typeof content !== 'string') {
        throw new Error('Event content must be a string or null');
    }

    return {
        id: randomUUID(),
        timestamp: Date.now(),
        type,
        source,
        content,
        metadata: metadata || {},
    };
}

module.exports = {
    EVENT_TYPES,
    EVENT_SOURCES,
    createEvent,
};
