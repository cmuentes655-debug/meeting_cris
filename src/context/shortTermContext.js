const { EVENT_TYPES } = require('./event');
const { eventStore, charCount } = require('./eventStore');

const DEFAULT_MAX_EVENTS = 20;
const DEFAULT_MAX_TOKENS = 4000;
const CHARS_PER_TOKEN = 4;

// Los eventos de sistema no aportan diálogo relevante a la ventana reciente.
const DEFAULT_EXCLUDED_TYPES = [EVENT_TYPES.SYSTEM_EVENT];

function formatEvent(event) {
    switch (event.type) {
        case EVENT_TYPES.USER_MESSAGE:
            return `[User]: ${event.content}`;
        case EVENT_TYPES.SCREEN_ANALYSIS:
            return `[Screen analysis]: ${event.content}`;
        case EVENT_TYPES.TRANSCRIPT:
            return `[${event.metadata?.speaker || 'Reunión'}]: ${event.content}`;
        default:
            // conversation_turn ya trae el diálogo formateado en content.
            return event.content;
    }
}

/**
 * Contexto reciente de la sesión: ventana deslizante sobre el Event Store
 * con límites de eventos y de tokens aproximados.
 * Su responsabilidad es responder: "¿qué acaba de ocurrir y es relevante ahora?".
 */
function createShortTermContext(options = {}) {
    const maxEvents = options.maxEvents ?? DEFAULT_MAX_EVENTS;
    const maxTokens = options.maxTokens ?? DEFAULT_MAX_TOKENS;
    const excludedTypes = new Set(options.excludedTypes ?? DEFAULT_EXCLUDED_TYPES);
    const store = options.store ?? eventStore;
    const maxChars = maxTokens * CHARS_PER_TOKEN;

    function getEvents() {
        const all = store.getAll();
        const recent = [];
        let totalChars = 0;

        // Recorre desde el evento más reciente hacia atrás aplicando ambos límites.
        // Si un solo evento supera el tope de caracteres, entra igual: nunca se
        // devuelve una ventana vacía habiendo eventos disponibles.
        for (let i = all.length - 1; i >= 0; i--) {
            const event = all[i];
            if (excludedTypes.has(event.type)) continue;
            const size = charCount(event);
            if (recent.length >= maxEvents) break;
            if (totalChars + size > maxChars && recent.length > 0) break;
            recent.unshift(event);
            totalChars += size;
        }
        return recent;
    }

    function toText() {
        const events = getEvents();
        if (events.length === 0) return null;

        // El título de sección lo pone el Context Builder.
        return events.map(formatEvent).filter(Boolean).join('\n');
    }

    function estimatedTokens() {
        let totalChars = 0;
        for (const event of getEvents()) {
            totalChars += charCount(event);
        }
        return Math.ceil(totalChars / CHARS_PER_TOKEN);
    }

    return {
        getEvents,
        toText,
        estimatedTokens,
    };
}

// Singleton usado por el proceso main (patrón de módulo de la app).
const shortTermContext = createShortTermContext();

module.exports = {
    createShortTermContext,
    shortTermContext,
    formatEvent,
    DEFAULT_MAX_EVENTS,
    DEFAULT_MAX_TOKENS,
};
