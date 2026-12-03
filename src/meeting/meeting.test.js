const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createSegmentBuffer } = require('./segmentBuffer');
const { createTranscriptWriter, formatSegment, formatFolderName } = require('./transcriptWriter');
const { createMeetingSession, resolveOutputDir, getDefaultOutputDir } = require('./meetingSession');
const { parseApiKeys } = require('../storage');

function makeTempDir() {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'meeting-test-'));
}

// Temporizadores manuales: permiten disparar el cierre por silencio sin esperar.
function createFakeTimers() {
    const pending = new Map();
    let nextId = 1;
    return {
        setTimeout(fn) {
            const id = nextId++;
            pending.set(id, fn);
            return id;
        },
        clearTimeout(id) {
            pending.delete(id);
        },
        runAll() {
            const fns = [...pending.values()];
            pending.clear();
            fns.forEach(fn => fn());
        },
        size: () => pending.size,
    };
}

function createFakeMemory({ updateResult = false, summary = 'Resumen' } = {}) {
    const calls = { updateIfDue: [], update: [] };
    return {
        calls,
        updateIfDue(count) {
            calls.updateIfDue.push(count);
            return Promise.resolve(updateResult);
        },
        update(options) {
            calls.update.push(options);
            return Promise.resolve(true);
        },
        get: () => ({ summary }),
    };
}

// ============ SEGMENT BUFFER ============

test('segmentBuffer agrupa fragmentos y los cierra tras el silencio', () => {
    const timers = createFakeTimers();
    const flushed = [];
    const buffer = createSegmentBuffer({ onFlush: s => flushed.push(s), timers, now: () => 1000 });

    buffer.push('Hola');
    buffer.push(' a todos,  ');
    buffer.push(' empezamos');
    assert.equal(flushed.length, 0);
    assert.equal(buffer.peek().text, 'Hola a todos, empezamos');

    timers.runAll();
    assert.deepEqual(flushed, [{ text: 'Hola a todos, empezamos', speaker: null, timestamp: 1000 }]);
    assert.equal(buffer.peek().text, '');
});

test('segmentBuffer cierra el segmento al cambiar de hablante', () => {
    const timers = createFakeTimers();
    const flushed = [];
    const buffer = createSegmentBuffer({ onFlush: s => flushed.push(s), timers });

    buffer.push('pregunta', 'Hablante 1');
    buffer.push('respuesta', 'Hablante 2');
    assert.equal(flushed.length, 1);
    assert.equal(flushed[0].speaker, 'Hablante 1');
    buffer.flush();
    assert.equal(flushed[1].speaker, 'Hablante 2');
});

test('segmentBuffer corta al superar el tamaño máximo e ignora fragmentos vacíos', () => {
    const timers = createFakeTimers();
    const flushed = [];
    const buffer = createSegmentBuffer({ onFlush: s => flushed.push(s), timers, maxChars: 10 });

    buffer.push('   ');
    buffer.push(null);
    assert.equal(timers.size(), 0);
    buffer.push('0123456789AB');
    assert.equal(flushed.length, 1);
    assert.equal(timers.size(), 0);
});

test('segmentBuffer no propaga errores del manejador', () => {
    const buffer = createSegmentBuffer({
        onFlush: () => {
            throw new Error('boom');
        },
        timers: createFakeTimers(),
    });
    buffer.push('texto');
    assert.doesNotThrow(() => buffer.flush());
});

// ============ TRANSCRIPT WRITER ============

test('formatSegment y formatFolderName producen el formato esperado', () => {
    const date = new Date(2026, 11, 3, 9, 5, 7);
    assert.equal(formatSegment({ text: 'hola', speaker: 'Hablante 1', timestamp: date.getTime() }), '**[09:05:07] Hablante 1:** hola\n\n');
    assert.equal(formatSegment({ text: 'hola', timestamp: date.getTime() }), '**[09:05:07]:** hola\n\n');
    assert.equal(formatFolderName(date), '2026-12-03_0905');
});

test('transcriptWriter crea la carpeta, escribe segmentos y resumen', () => {
    const baseDir = makeTempDir();
    const startedAt = new Date(2026, 11, 3, 9, 0, 0);
    const writer = createTranscriptWriter({ baseDir, title: 'Planeación', startedAt });

    writer.appendSegment({ text: 'primer punto', speaker: null, timestamp: startedAt.getTime() });
    writer.appendNote('Reconexión', startedAt);
    writer.writeSummary('## Temas tratados\n- Presupuesto', startedAt);
    writer.writeSummary('## Temas tratados\n- Presupuesto\n- Metas', startedAt);

    const transcript = fs.readFileSync(writer.transcriptPath, 'utf8');
    assert.ok(transcript.startsWith('# Transcripción: Planeación'));
    assert.ok(transcript.includes('**[09:00:00]:** primer punto'));
    assert.ok(transcript.includes('_[09:00:00] Reconexión_'));

    const summary = fs.readFileSync(writer.summaryPath, 'utf8');
    assert.ok(summary.includes('- Metas'));
    assert.equal(fs.existsSync(`${writer.summaryPath}.tmp`), false);
    assert.equal(writer.writeSummary(''), false);
});

test('transcriptWriter no mezcla dos sesiones del mismo minuto', () => {
    const baseDir = makeTempDir();
    const startedAt = new Date(2026, 11, 3, 9, 0, 0);
    const first = createTranscriptWriter({ baseDir, startedAt });
    const second = createTranscriptWriter({ baseDir, startedAt });
    assert.notEqual(first.dir, second.dir);
    assert.ok(second.dir.endsWith('2026-12-03_0900-2'));
});

// ============ API KEYS ============

test('parseApiKeys separa varias claves por coma, espacio o salto de línea', () => {
    assert.deepEqual(parseApiKeys('k1, k2\nk3;  k4 '), ['k1', 'k2', 'k3', 'k4']);
    assert.deepEqual(parseApiKeys('una-sola'), ['una-sola']);
    assert.deepEqual(parseApiKeys(''), []);
    assert.deepEqual(parseApiKeys(undefined), []);
});

// ============ MEETING SESSION ============

test('resolveOutputDir usa la carpeta configurada o la predeterminada', () => {
    assert.equal(resolveOutputDir('  C:\\reuniones  '), 'C:\\reuniones');
    assert.equal(resolveOutputDir(''), getDefaultOutputDir());
    assert.equal(resolveOutputDir(undefined), getDefaultOutputDir());
});

test('meetingSession escribe segmentos, registra eventos y actualiza el resumen', async () => {
    const outputDir = makeTempDir();
    const timers = createFakeTimers();
    const memory = createFakeMemory({ updateResult: true, summary: '## Decisiones\n- Lanzar campaña' });
    const recorded = [];
    const liveViews = [];
    const session = createMeetingSession({
        outputDir,
        memory,
        record: (type, source, content, metadata) => recorded.push({ type, source, content, metadata }),
        onLiveUpdate: view => liveViews.push(view),
        bufferOptions: { timers },
    });

    const paths = session.start({ title: 'Desarrollo de negocios' });
    session.ingestTranscription({ text: 'Buenos días' });
    assert.ok(liveViews.at(-1).includes('_Buenos días..._'));

    session.ingestTranscription({ results: [{ transcript: 'vamos con ventas', speakerId: 2 }] });
    session.ingestTranscription({ results: [{ transcript: 'de acuerdo', speakerId: 2 }] });
    timers.runAll();
    await new Promise(resolve => setImmediate(resolve));

    assert.equal(session.getSegmentCount(), 2);
    assert.deepEqual(
        recorded.map(e => [e.type, e.content, e.metadata.speaker]),
        [
            ['transcript', 'Buenos días', null],
            ['transcript', 'vamos con ventas de acuerdo', 'Hablante 2'],
        ]
    );
    assert.deepEqual(memory.calls.updateIfDue, [1, 2]);

    const transcript = fs.readFileSync(paths.transcriptPath, 'utf8');
    assert.ok(transcript.includes('Hablante 2:** vamos con ventas de acuerdo'));
    assert.ok(fs.readFileSync(paths.summaryPath, 'utf8').includes('Lanzar campaña'));

    session.ingestTranscription({ text: 'último punto' });
    const closed = await session.stop();
    assert.deepEqual(memory.calls.update, [{ force: true }]);
    assert.equal(closed.transcriptPath, paths.transcriptPath);
    assert.ok(fs.readFileSync(paths.transcriptPath, 'utf8').includes('último punto'));
    assert.equal(session.isActive(), false);
});

test('meetingSession ignora transcripción sin sesión iniciada', async () => {
    const session = createMeetingSession({ memory: createFakeMemory(), record: () => {} });
    assert.doesNotThrow(() => session.ingestTranscription({ text: 'hola' }));
    assert.equal(await session.stop(), null);
});
