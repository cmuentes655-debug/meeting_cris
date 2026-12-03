const fs = require('fs');
const path = require('path');

const TRANSCRIPT_FILE = 'transcript.md';
const SUMMARY_FILE = 'resumen.md';

function pad(value) {
    return String(value).padStart(2, '0');
}

function formatClock(date) {
    return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function formatFolderName(date) {
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}`;
}

function formatSegment({ text, speaker = null, timestamp }) {
    const label = speaker ? ` ${speaker}` : '';
    return `**[${formatClock(new Date(timestamp))}]${label}:** ${text}\n\n`;
}

// Dos sesiones iniciadas en el mismo minuto no deben mezclarse en la misma carpeta.
function resolveSessionDir(baseDir, startedAt, fsImpl) {
    const baseName = formatFolderName(startedAt);
    let dir = path.join(baseDir, baseName);
    let suffix = 2;
    while (fsImpl.existsSync(dir)) {
        dir = path.join(baseDir, `${baseName}-${suffix}`);
        suffix += 1;
    }
    return dir;
}

/**
 * Escribe la transcripción y el resumen de una reunión en disco mientras ocurre,
 * para que se puedan leer desde fuera de la app (por ejemplo, desde un asistente
 * de código en otra terminal). Ningún error de disco se propaga a la app.
 */
function createTranscriptWriter({ baseDir, title = 'Reunión', startedAt = new Date(), fsImpl = fs }) {
    const dir = resolveSessionDir(baseDir, startedAt, fsImpl);
    fsImpl.mkdirSync(dir, { recursive: true });

    const transcriptPath = path.join(dir, TRANSCRIPT_FILE);
    const summaryPath = path.join(dir, SUMMARY_FILE);

    fsImpl.writeFileSync(transcriptPath, `# Transcripción: ${title}\n\nInicio: ${startedAt.toLocaleString('es-CO')}\n\n`, 'utf8');

    function append(content) {
        try {
            fsImpl.appendFileSync(transcriptPath, content, 'utf8');
            return true;
        } catch (error) {
            console.warn('[Meeting] Failed to append transcript:', error.message);
            return false;
        }
    }

    function appendSegment(segment) {
        return append(formatSegment(segment));
    }

    function appendNote(note, date = new Date()) {
        return append(`_[${formatClock(date)}] ${note}_\n\n`);
    }

    // Escritura atómica: quien lea el archivo nunca ve un resumen a medias. Si el
    // rename falla (archivo abierto por otro proceso en Windows) se sobrescribe directo.
    function writeSummary(summary, date = new Date()) {
        if (!summary) return false;
        const content = `# Resumen en vivo\n\n_Actualizado: ${formatClock(date)}_\n\n${summary}\n`;
        const tmpPath = `${summaryPath}.tmp`;
        try {
            fsImpl.writeFileSync(tmpPath, content, 'utf8');
            try {
                fsImpl.renameSync(tmpPath, summaryPath);
            } catch {
                fsImpl.writeFileSync(summaryPath, content, 'utf8');
                fsImpl.rmSync(tmpPath, { force: true });
            }
            return true;
        } catch (error) {
            console.warn('[Meeting] Failed to write summary:', error.message);
            return false;
        }
    }

    return { dir, transcriptPath, summaryPath, appendSegment, appendNote, writeSummary };
}

module.exports = {
    createTranscriptWriter,
    formatSegment,
    formatFolderName,
    formatClock,
    TRANSCRIPT_FILE,
    SUMMARY_FILE,
};
