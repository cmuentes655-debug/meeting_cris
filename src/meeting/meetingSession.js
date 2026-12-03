const os = require('os');
const path = require('path');
const { EVENT_TYPES, EVENT_SOURCES, recordEvent, sessionMemory } = require('../context');
const { createSegmentBuffer } = require('./segmentBuffer');
const { createTranscriptWriter, formatClock } = require('./transcriptWriter');

const LIVE_VIEW_SEGMENTS = 12;

function getDefaultOutputDir() {
    return path.join(os.homedir(), 'Documents', 'meeting_cris', 'reuniones');
}

function resolveOutputDir(configuredDir) {
    return configuredDir && configuredDir.trim() ? configuredDir.trim() : getDefaultOutputDir();
}

function formatLiveLine(segment) {
    const label = segment.speaker ? ` ${segment.speaker}` : '';
    return `**[${formatClock(new Date(segment.timestamp))}]${label}:** ${segment.text}`;
}

/**
 * Sesión de reunión: recibe la transcripción de Gemini Live, la agrupa en segmentos,
 * la escribe en disco, la registra en el Context Engine y mantiene resumen.md al día.
 * Las dependencias se inyectan para poder probarla sin Electron ni red.
 */
function createMeetingSession({
    outputDir,
    onLiveUpdate = () => {},
    writerFactory = createTranscriptWriter,
    memory = sessionMemory,
    record = recordEvent,
    bufferOptions = {},
} = {}) {
    let writer = null;
    let buffer = null;
    let segmentCount = 0;
    let recentSegments = [];

    function renderLiveView() {
        const lines = recentSegments.map(formatLiveLine);
        const partial = buffer ? buffer.peek() : { text: '' };
        if (partial.text) lines.push(`_${partial.speaker ? partial.speaker + ': ' : ''}${partial.text}..._`);
        return lines.join('\n\n');
    }

    function notify() {
        try {
            onLiveUpdate(renderLiveView());
        } catch (error) {
            console.warn('[Meeting] Live update failed:', error.message);
        }
    }

    function writeSummaryIfUpdated(updatePromise) {
        return Promise.resolve(updatePromise)
            .then(updated => {
                if (updated && writer) writer.writeSummary(memory.get().summary);
                return Boolean(updated);
            })
            .catch(error => {
                console.warn('[Meeting] Summary update failed:', error.message);
                return false;
            });
    }

    function handleSegment(segment) {
        if (writer) writer.appendSegment(segment);
        record(EVENT_TYPES.TRANSCRIPT, EVENT_SOURCES.GEMINI, segment.text, { speaker: segment.speaker });
        segmentCount += 1;
        recentSegments = [...recentSegments, segment].slice(-LIVE_VIEW_SEGMENTS);
        writeSummaryIfUpdated(memory.updateIfDue(segmentCount));
        notify();
    }

    function start({ title = 'Reunión' } = {}) {
        writer = writerFactory({ baseDir: resolveOutputDir(outputDir), title });
        buffer = createSegmentBuffer({ onFlush: handleSegment, ...bufferOptions });
        segmentCount = 0;
        recentSegments = [];
        console.log('[Meeting] Transcript at', writer.transcriptPath);
        return { dir: writer.dir, transcriptPath: writer.transcriptPath, summaryPath: writer.summaryPath };
    }

    // Acepta el inputTranscription de Gemini Live: con diarización trae results
    // (transcript + speakerId); sin ella, solo text.
    function ingestTranscription(inputTranscription) {
        if (!buffer || !inputTranscription) return;
        if (Array.isArray(inputTranscription.results) && inputTranscription.results.length > 0) {
            for (const result of inputTranscription.results) {
                if (!result.transcript) continue;
                const speaker = result.speakerId ? `Hablante ${result.speakerId}` : null;
                buffer.push(` ${result.transcript}`, speaker);
            }
        } else if (typeof inputTranscription.text === 'string') {
            buffer.push(inputTranscription.text, null);
        }
        notify();
    }

    function note(text) {
        if (!writer) return;
        if (buffer) buffer.flush();
        writer.appendNote(text);
    }

    async function stop() {
        if (!writer) return null;
        if (buffer) buffer.flush();
        await writeSummaryIfUpdated(memory.update({ force: true }));
        writer.appendNote('Fin de la sesión');
        const paths = { dir: writer.dir, transcriptPath: writer.transcriptPath, summaryPath: writer.summaryPath };
        writer = null;
        buffer = null;
        return paths;
    }

    return {
        start,
        stop,
        note,
        ingestTranscription,
        isActive: () => writer !== null,
        getSegmentCount: () => segmentCount,
    };
}

module.exports = {
    createMeetingSession,
    resolveOutputDir,
    getDefaultOutputDir,
};
