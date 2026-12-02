// Tests del Context Engine con node:test (sin dependencias externas).
const { test } = require('node:test');
const assert = require('node:assert');
const { createEvent, EVENT_TYPES, EVENT_SOURCES } = require('./event');
const { createEventStore } = require('./eventStore');
const { createShortTermContext } = require('./shortTermContext');
const { buildContext } = require('./contextBuilder');
const { buildSummaryPrompt } = require('./sessionMemory');

function makeConversationEvent(content, timestamp = Date.now()) {
    return createEvent({
        type: EVENT_TYPES.CONVERSATION_TURN,
        source: EVENT_SOURCES.GROQ,
        content,
        metadata: { timestamp },
    });
}

// ============ EVENT ============

test('createEvent produce el shape normalizado', () => {
    const event = createEvent({
        type: EVENT_TYPES.USER_MESSAGE,
        source: EVENT_SOURCES.USER,
        content: 'hola',
        metadata: { extra: 1 },
    });

    assert.equal(typeof event.id, 'string');
    assert.equal(typeof event.timestamp, 'number');
    assert.equal(event.type, 'user_message');
    assert.equal(event.source, 'user');
    assert.equal(event.content, 'hola');
    assert.deepEqual(event.metadata, { extra: 1 });
});

test('createEvent rechaza tipos y fuentes desconocidos', () => {
    assert.throws(() => createEvent({ type: 'fake', source: EVENT_SOURCES.USER }));
    assert.throws(() => createEvent({ type: EVENT_TYPES.USER_MESSAGE, source: 'fake' }));
    assert.throws(() => createEvent({ type: EVENT_TYPES.USER_MESSAGE, source: EVENT_SOURCES.USER, content: 42 }));
});

// ============ EVENT STORE ============

test('eventStore descarta los más antiguos al superar maxEvents (FIFO)', () => {
    const store = createEventStore({ maxEvents: 3 });
    for (let i = 0; i < 10; i++) {
        store.append(makeConversationEvent(`mensaje ${i}`, i));
    }
    assert.equal(store.size(), 3);
    assert.equal(store.getRecent(3)[0].content, 'mensaje 7');
    assert.equal(store.getAll()[0].content, 'mensaje 7');
});

test('eventStore descarta los más antiguos al superar maxChars', () => {
    const store = createEventStore({ maxChars: 100 });
    for (let i = 0; i < 10; i++) {
        store.append(makeConversationEvent('x'.repeat(50), i));
    }
    assert.ok(store.size() >= 1);
    assert.ok(store.totalChars() <= 100);
});

test('eventStore clear y getRecent', () => {
    const store = createEventStore({ maxEvents: 10 });
    store.append(makeConversationEvent('a', 1));
    store.append(makeConversationEvent('b', 2));
    assert.deepEqual(
        store.getRecent(1).map(e => e.content),
        ['b']
    );
    store.clear();
    assert.equal(store.size(), 0);
    assert.equal(store.totalChars(), 0);
});

test('eventStore rechaza eventos con shape inválido', () => {
    const store = createEventStore();
    assert.throws(() => store.append({ id: 1 }));
});

// ============ SHORT-TERM CONTEXT ============

test('shortTermContext excluye eventos de sistema y respeta maxEvents', () => {
    const store = createEventStore({ maxEvents: 100 });
    const ctx = createShortTermContext({ store, maxEvents: 3, maxTokens: 1000 });

    store.append(createEvent({ type: EVENT_TYPES.SYSTEM_EVENT, source: EVENT_SOURCES.SYSTEM, content: 'session_started' }));
    for (let i = 0; i < 10; i++) {
        store.append(makeConversationEvent(`turno ${i}`, i));
    }

    const events = ctx.getEvents();
    assert.equal(events.length, 3);
    assert.equal(events[0].content, 'turno 7');
    assert.ok(events.every(e => e.type !== 'system_event'));
});

test('shortTermContext recorta por tokens antes que por eventos', () => {
    const store = createEventStore({ maxEvents: 100 });
    const ctx = createShortTermContext({ store, maxEvents: 50, maxTokens: 10 });

    for (let i = 0; i < 10; i++) {
        store.append(makeConversationEvent(`[Interviewer]: pregunta ${i}\n[Your answer]: respuesta ${i}`, i));
    }

    const events = ctx.getEvents();
    assert.equal(events.length, 1);
    assert.ok(events[0].content.includes('pregunta 9'));
});

test('shortTermContext toText devuelve null con la ventana vacía', () => {
    const store = createEventStore();
    const ctx = createShortTermContext({ store });
    assert.equal(ctx.toText(), null);
});

// ============ CONTEXT BUILDER ============

test('buildContext combina las tres secciones', () => {
    const block = buildContext({
        sessionMemory: 'Candidate:\n- Python',
        recentEvents: '[Interviewer]: pregunta',
        currentContext: 'sigue',
    });

    assert.ok(block.includes('## Session memory'));
    assert.ok(block.includes('## Recent context'));
    assert.ok(block.includes('## Current context'));
    assert.ok(block.includes('Candidate:\n- Python'));
    assert.ok(block.includes('[Interviewer]: pregunta'));
    assert.ok(block.includes('sigue'));
});

test('buildContext respeta prioridad al recortar por tokens', () => {
    const block = buildContext({
        sessionMemory: 'M'.repeat(400),
        recentEvents: 'R'.repeat(400),
        currentContext: 'C'.repeat(400),
        maxTokens: 150,
    });

    assert.ok(block.includes('## Session memory'));
    assert.ok(!block.includes('## Recent context'));
    assert.ok(!block.includes('## Current context'));
});

test('buildContext omite secciones ausentes y devuelve null si no hay nada', () => {
    const block = buildContext({ sessionMemory: 'solo memoria' });
    assert.ok(block.includes('## Session memory'));
    assert.ok(!block.includes('## Recent context'));
    assert.equal(buildContext({}), null);
});

// ============ SESSION MEMORY ============

test('buildSummaryPrompt incluye resumen anterior y eventos nuevos', () => {
    const prompt = buildSummaryPrompt('Resumen anterior', '[Interviewer]: pregunta 1\n[Your answer]: respuesta 1');
    assert.ok(prompt.includes('Resumen anterior'));
    assert.ok(prompt.includes('pregunta 1'));
    assert.ok(prompt.includes('Updated summary:'));
});

test('buildSummaryPrompt soporta primera generación sin resumen previo', () => {
    const prompt = buildSummaryPrompt(null, '[Interviewer]: hola');
    assert.ok(prompt.includes('No previous summary (first generation).'));
});
