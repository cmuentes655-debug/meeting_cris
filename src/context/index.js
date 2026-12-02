const { EVENT_TYPES, EVENT_SOURCES, createEvent } = require('./event');
const { createEventStore, eventStore } = require('./eventStore');
const { createShortTermContext, shortTermContext } = require('./shortTermContext');
const { createSessionMemory, sessionMemory } = require('./sessionMemory');
const { buildContext } = require('./contextBuilder');
const { PACK_TYPES, PACK_TYPE_LABELS, normalizePack, normalizePacks, getEnabledPacks, composeKnowledgeContext } = require('./knowledgePacks');
const { generateSessionArtifacts, parseArtifacts, buildArtifactsPrompt } = require('./sessionArtifacts');

/**
 * Registra un evento en el store singleton sin lanzar excepciones.
 * Si el Context Engine falla, la aplicación debe seguir funcionando con normalidad.
 */
function recordEvent(type, source, content = null, metadata = {}) {
    try {
        const event = createEvent({ type, source, content, metadata });
        return eventStore.append(event);
    } catch (error) {
        console.warn('[Context] Failed to record event:', error.message);
        return null;
    }
}

module.exports = {
    EVENT_TYPES,
    EVENT_SOURCES,
    createEvent,
    createEventStore,
    eventStore,
    createShortTermContext,
    shortTermContext,
    createSessionMemory,
    sessionMemory,
    buildContext,
    recordEvent,
    PACK_TYPES,
    PACK_TYPE_LABELS,
    normalizePack,
    normalizePacks,
    getEnabledPacks,
    composeKnowledgeContext,
    generateSessionArtifacts,
    parseArtifacts,
    buildArtifactsPrompt,
};
