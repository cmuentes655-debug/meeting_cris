const CHARS_PER_TOKEN = 4;
const DEFAULT_MAX_TOKENS = 6000;

function section(title, body) {
    return body ? `${title}\n${body}` : null;
}

/**
 * Construye el bloque de contexto final para el LLM combinando:
 * 1. Memoria de sesión (lo importante de toda la sesión)
 * 2. Contexto reciente (lo que acaba de ocurrir)
 * 3. Contexto actual (la pregunta/tarea en curso)
 *
 * El resultado está controlado en tamaño: se incluyen las secciones por
 * orden de prioridad y se corta al superar maxTokens (heurística chars/4).
 */
function buildContext({ sessionMemory = null, recentEvents = null, currentContext = null, maxTokens = DEFAULT_MAX_TOKENS } = {}) {
    const sections = [
        section('## Session memory', sessionMemory),
        section('## Recent context', recentEvents),
        section('## Current context', currentContext),
    ].filter(Boolean);

    if (sections.length === 0) return null;

    const maxChars = maxTokens * CHARS_PER_TOKEN;
    const included = [];
    let totalChars = 0;

    for (const item of sections) {
        if (totalChars + item.length > maxChars) break;
        included.push(item);
        totalChars += item.length;
    }

    if (included.length === 0) return null;

    return `Relevant session context:\n${included.join('\n\n')}\n\nUse it to answer accurately, referring to what was discussed before in this session.`;
}

module.exports = {
    buildContext,
    DEFAULT_MAX_TOKENS,
};
