// Tests de los artefactos de cierre de sesión con node:test.
const { test } = require('node:test');
const assert = require('node:assert');
const {
    formatConversation,
    buildArtifactsPrompt,
    parseArtifacts,
    generateSessionArtifacts,
} = require('./sessionArtifacts');

const SAMPLE_JSON = JSON.stringify({
    notes: 'Reunión sobre automatización.',
    actionItems: ['Enviar propuesta el viernes'],
    openQuestions: ['¿Quién aprueba el presupuesto?'],
    followUpEmail: { subject: 'Propuesta', body: 'Gracias por la llamada.' },
});

test('formatConversation arma el diálogo por turnos', () => {
    const text = formatConversation([{ transcription: 'hola', ai_response: 'buenas' }]);
    assert.ok(text.includes('[Interviewer]: hola'));
    assert.ok(text.includes('[Your answer]: buenas'));
});

test('buildArtifactsPrompt incluye resumen y conversación', () => {
    const prompt = buildArtifactsPrompt({
        summary: 'Resumen previo',
        conversationHistory: [{ transcription: 'pregunta', ai_response: 'respuesta' }],
    });
    assert.ok(prompt.includes('Resumen previo'));
    assert.ok(prompt.includes('pregunta'));
    assert.ok(prompt.includes('JSON:'));
});

test('parseArtifacts extrae el JSON aunque venga con texto alrededor', () => {
    const raw = `Aquí tienes:\n\`\`\`json\n${SAMPLE_JSON}\n\`\`\`\nGracias`;
    const artifacts = parseArtifacts(raw);
    assert.equal(artifacts.parseFailed, false);
    assert.equal(artifacts.notes, 'Reunión sobre automatización.');
    assert.deepEqual(artifacts.actionItems, ['Enviar propuesta el viernes']);
    assert.equal(artifacts.followUpEmail.subject, 'Propuesta');
});

test('parseArtifacts degrada conservando el texto si no hay JSON', () => {
    const artifacts = parseArtifacts('texto plano sin json');
    assert.equal(artifacts.parseFailed, true);
    assert.equal(artifacts.notes, 'texto plano sin json');
    assert.deepEqual(artifacts.actionItems, []);
    assert.equal(artifacts.followUpEmail, null);
});

test('parseArtifacts normaliza arrays con entradas inválidas', () => {
    const artifacts = parseArtifacts(JSON.stringify({ actionItems: ['ok', 42, '  ', null] }));
    assert.deepEqual(artifacts.actionItems, ['ok']);
});

test('generateSessionArtifacts usa el summarizer inyectado', async () => {
    let receivedPrompt = null;
    const summarize = async prompt => {
        receivedPrompt = prompt;
        return SAMPLE_JSON;
    };

    const artifacts = await generateSessionArtifacts({
        summary: 'resumen',
        conversationHistory: [{ transcription: 'a', ai_response: 'b' }],
        summarize,
    });

    assert.ok(receivedPrompt.includes('resumen'));
    assert.equal(artifacts.notes, 'Reunión sobre automatización.');
});

test('generateSessionArtifacts devuelve null si el modelo no responde', async () => {
    const artifacts = await generateSessionArtifacts({ summarize: async () => '' });
    assert.equal(artifacts, null);
});
