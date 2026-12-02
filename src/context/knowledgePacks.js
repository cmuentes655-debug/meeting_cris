const { randomUUID } = require('crypto');

// Tipos de documento que el usuario puede adjuntar a una sesión.
const PACK_TYPES = {
    RESUME: 'resume',
    JOB_DESCRIPTION: 'job_description',
    PORTFOLIO: 'portfolio',
    PRICING: 'pricing',
    CASE_STUDY: 'case_study',
    PROPOSAL: 'proposal',
    NOTES: 'notes',
    CUSTOM: 'custom',
};

const PACK_TYPE_LABELS = {
    [PACK_TYPES.RESUME]: 'Resume / CV',
    [PACK_TYPES.JOB_DESCRIPTION]: 'Job description',
    [PACK_TYPES.PORTFOLIO]: 'Portfolio',
    [PACK_TYPES.PRICING]: 'Pricing',
    [PACK_TYPES.CASE_STUDY]: 'Case study',
    [PACK_TYPES.PROPOSAL]: 'Proposal',
    [PACK_TYPES.NOTES]: 'Notes',
    [PACK_TYPES.CUSTOM]: 'Custom',
};

const DEFAULT_PRIORITY = 0;

// Presupuesto por defecto para los packs, en tokens aproximados.
const DEFAULT_MAX_TOKENS = 4000;

// Heurística simple: ~4 caracteres por token.
const CHARS_PER_TOKEN = 4;

const TRUNCATION_MARKER = '\n\n[... documento truncado por límite de contexto ...]';

function isKnownType(type) {
    return Object.values(PACK_TYPES).includes(type);
}

/**
 * Normaliza un pack a un shape estable. Nunca lanza: los campos inválidos se
 * corrigen o se descartan, para que un pack malformado no rompa la sesión.
 */
function normalizePack(input = {}) {
    const type = isKnownType(input.type) ? input.type : PACK_TYPES.CUSTOM;
    return {
        id: typeof input.id === 'string' && input.id ? input.id : randomUUID(),
        name: typeof input.name === 'string' && input.name.trim() ? input.name.trim() : PACK_TYPE_LABELS[type],
        type,
        content: typeof input.content === 'string' ? input.content : '',
        enabled: input.enabled !== false,
        priority: Number.isFinite(input.priority) ? input.priority : DEFAULT_PRIORITY,
    };
}

function normalizePacks(packs) {
    if (!Array.isArray(packs)) return [];
    return packs.map(normalizePack);
}

function getEnabledPacks(packs) {
    return normalizePacks(packs)
        .filter(pack => pack.enabled && pack.content.trim().length > 0)
        // Mayor prioridad primero; a igual prioridad, orden estable por nombre.
        .sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name));
}

function sectionHeader(pack) {
    const label = PACK_TYPE_LABELS[pack.type] || PACK_TYPE_LABELS[PACK_TYPES.CUSTOM];
    return `## ${pack.name} (${label})`;
}

/**
 * Compone el bloque de contexto de conocimiento para el system prompt.
 * Combina los packs habilitados con el texto libre previo y respeta un
 * presupuesto de tokens: incluye por prioridad y trunca lo que no quepa.
 *
 * Devuelve el texto compuesto y los packs usados, o null si no hay nada.
 */
function composeKnowledgeContext({ freeText = '', packs = [], maxTokens = DEFAULT_MAX_TOKENS } = {}) {
    const maxChars = maxTokens * CHARS_PER_TOKEN;
    const enabled = getEnabledPacks(packs);
    const trimmedFreeText = typeof freeText === 'string' ? freeText.trim() : '';

    if (enabled.length === 0 && !trimmedFreeText) {
        return { text: null, usedPacks: [], truncated: false };
    }

    // Sin packs, el texto libre se usa tal cual (comportamiento previo).
    if (enabled.length === 0) {
        return { text: trimmedFreeText, usedPacks: [], truncated: false };
    }

    const sections = enabled.map(pack => ({
        name: pack.name,
        text: `${sectionHeader(pack)}\n${pack.content.trim()}`,
    }));

    if (trimmedFreeText) {
        sections.push({ name: 'Additional context', text: `## Additional context\n${trimmedFreeText}` });
    }

    const included = [];
    const usedPacks = [];
    let totalChars = 0;
    let truncated = false;

    for (const sectionItem of sections) {
        const remaining = maxChars - totalChars;
        if (remaining <= 0) {
            truncated = true;
            break;
        }

        if (sectionItem.text.length <= remaining) {
            included.push(sectionItem.text);
            totalChars += sectionItem.text.length;
            if (sectionItem.name !== 'Additional context') usedPacks.push(sectionItem.name);
            continue;
        }

        // El documento no cabe entero: se incluye lo que quepa con un marcador,
        // salvo que el espacio restante sea demasiado pequeño para aportar valor.
        if (remaining > TRUNCATION_MARKER.length + 40) {
            const keep = remaining - TRUNCATION_MARKER.length;
            included.push(sectionItem.text.slice(0, keep) + TRUNCATION_MARKER);
            totalChars += remaining;
            if (sectionItem.name !== 'Additional context') usedPacks.push(sectionItem.name);
            truncated = true;
        } else {
            truncated = true;
        }
        break;
    }

    if (included.length === 0) {
        return { text: null, usedPacks: [], truncated: true };
    }

    return { text: included.join('\n\n'), usedPacks, truncated };
}

module.exports = {
    PACK_TYPES,
    PACK_TYPE_LABELS,
    DEFAULT_PRIORITY,
    DEFAULT_MAX_TOKENS,
    CHARS_PER_TOKEN,
    TRUNCATION_MARKER,
    normalizePack,
    normalizePacks,
    getEnabledPacks,
    composeKnowledgeContext,
};
