const DEFAULT_MAX_EVENTS = 200;
const DEFAULT_MAX_CHARS = 60000;

// Heurística simple: ~4 caracteres por token.
const CHARS_PER_TOKEN = 4;

function charCount(event) {
    const contentLength = event.content ? event.content.length : 0;
    const metadataLength = event.metadata ? JSON.stringify(event.metadata).length : 0;
    return contentLength + metadataLength;
}

function isValidEvent(event) {
    return (
        event &&
        typeof event.id === 'string' &&
        typeof event.timestamp === 'number' &&
        typeof event.type === 'string' &&
        typeof event.source === 'string' &&
        (event.content === null || typeof event.content === 'string')
    );
}

/**
 * Almacén de eventos en memoria con límites estrictos.
 * Cuando se supera maxEvents o maxChars se descartan los eventos más antiguos (FIFO),
 * de modo que el contexto nunca crece indefinidamente.
 */
function createEventStore(options = {}) {
    const maxEvents = options.maxEvents ?? DEFAULT_MAX_EVENTS;
    const maxChars = options.maxChars ?? DEFAULT_MAX_CHARS;

    let events = [];
    let totalChars = 0;

    function dropOldest() {
        const oldest = events.shift();
        totalChars -= charCount(oldest);
    }

    function trim() {
        while (events.length > maxEvents) {
            dropOldest();
        }
        while (totalChars > maxChars) {
            dropOldest();
        }
    }

    function append(event) {
        if (!isValidEvent(event)) {
            throw new Error('Invalid event shape');
        }
        events.push(event);
        totalChars += charCount(event);
        trim();
        return event;
    }

    function getRecent(n) {
        return events.slice(-n);
    }

    function getAll() {
        return events.slice();
    }

    function clear() {
        events = [];
        totalChars = 0;
    }

    function size() {
        return events.length;
    }

    function estimatedTokens() {
        return Math.ceil(totalChars / CHARS_PER_TOKEN);
    }

    return {
        append,
        getRecent,
        getAll,
        clear,
        size,
        totalChars: () => totalChars,
        estimatedTokens,
    };
}

// Singleton usado por el proceso main (patrón de módulo de la app).
const eventStore = createEventStore();

module.exports = {
    createEventStore,
    eventStore,
    charCount,
    DEFAULT_MAX_EVENTS,
    DEFAULT_MAX_CHARS,
};
