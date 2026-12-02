// Tests de Knowledge Packs con node:test (sin dependencias externas).
const { test } = require('node:test');
const assert = require('node:assert');
const {
    PACK_TYPES,
    normalizePack,
    normalizePacks,
    getEnabledPacks,
    composeKnowledgeContext,
} = require('./knowledgePacks');

test('normalizePack corrige campos inválidos sin lanzar', () => {
    const pack = normalizePack({ type: 'desconocido', content: 42, enabled: false });
    assert.equal(pack.type, PACK_TYPES.CUSTOM);
    assert.equal(pack.content, '');
    assert.equal(pack.enabled, false);
    assert.equal(typeof pack.id, 'string');
    assert.equal(pack.priority, 0);
});

test('normalizePacks tolera entradas que no son array', () => {
    assert.deepEqual(normalizePacks(null), []);
    assert.deepEqual(normalizePacks('x'), []);
});

test('getEnabledPacks descarta deshabilitados y vacíos y ordena por prioridad', () => {
    const packs = [
        { id: 'a', name: 'A', type: PACK_TYPES.RESUME, content: 'uno', priority: 1 },
        { id: 'b', name: 'B', type: PACK_TYPES.PRICING, content: 'dos', priority: 5 },
        { id: 'c', name: 'C', type: PACK_TYPES.NOTES, content: 'tres', enabled: false, priority: 9 },
        { id: 'd', name: 'D', type: PACK_TYPES.NOTES, content: '   ', priority: 9 },
    ];

    const enabled = getEnabledPacks(packs);
    assert.deepEqual(
        enabled.map(pack => pack.name),
        ['B', 'A']
    );
});

test('composeKnowledgeContext combina packs y texto libre', () => {
    const result = composeKnowledgeContext({
        freeText: 'Soy desarrollador backend',
        packs: [{ name: 'CV', type: PACK_TYPES.RESUME, content: 'Python y FastAPI', priority: 2 }],
    });

    assert.ok(result.text.includes('## CV (Resume / CV)'));
    assert.ok(result.text.includes('Python y FastAPI'));
    assert.ok(result.text.includes('## Additional context'));
    assert.ok(result.text.includes('Soy desarrollador backend'));
    assert.deepEqual(result.usedPacks, ['CV']);
    assert.equal(result.truncated, false);
});

test('composeKnowledgeContext devuelve null sin contenido', () => {
    const result = composeKnowledgeContext({});
    assert.equal(result.text, null);
    assert.deepEqual(result.usedPacks, []);
});

test('composeKnowledgeContext sin packs conserva el texto libre tal cual', () => {
    const result = composeKnowledgeContext({ freeText: '  solo contexto  ' });
    assert.equal(result.text, 'solo contexto');
    assert.deepEqual(result.usedPacks, []);
});

test('composeKnowledgeContext trunca cuando supera el presupuesto', () => {
    const result = composeKnowledgeContext({
        packs: [{ name: 'Largo', type: PACK_TYPES.PORTFOLIO, content: 'x'.repeat(2000) }],
        maxTokens: 100,
    });

    assert.ok(result.truncated);
    assert.ok(result.text.length <= 100 * 4);
    assert.ok(result.text.includes('truncado'));
    assert.deepEqual(result.usedPacks, ['Largo']);
});
