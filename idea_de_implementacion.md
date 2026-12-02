# Contexto del proyecto: agregar memoria contextual a Cheating Daddy

Estoy trabajando sobre el repositorio original de Cheating Daddy:

https://github.com/sohzm/cheating-daddy

Quiero modificarlo para convertirlo progresivamente en un asistente de escritorio con mejor memoria/contexto durante una sesión.

IMPORTANTE:
- NO quiero empezar copiando Glass.
- NO quiero hacer una reescritura completa.
- NO quiero introducir todavía una base de datos, embeddings, RAG, PGVector, Firebase ni memoria persistente entre sesiones.
- Quiero mantener la arquitectura existente de Cheating Daddy tanto como sea posible.
- Primero debemos entender el código existente y hacer cambios pequeños, aislados y fáciles de probar.
- Estoy trabajando en Windows.
- La aplicación final será una aplicación de escritorio compilada, pero durante el desarrollo debemos ejecutarla directamente desde el código fuente. No necesitamos generar un .exe después de cada cambio.

## Objetivo

Agregar inicialmente dos niveles de contexto:

### Nivel 1 — Short-term Context

Mantener los eventos recientes relevantes de la sesión.

Ejemplo:

Interviewer:
"¿Qué diferencia hay entre async y threading?"

Candidate:
"Async permite manejar tareas concurrentes..."

Interviewer:
"¿Y cuándo usarías cada uno?"

Cuando llegue la última pregunta, el LLM debe recibir suficiente contexto reciente para entender que "cada uno" se refiere a async y threading.

No queremos enviar indefinidamente toda la conversación.

Inicialmente podemos utilizar una ventana limitada de eventos o tokens.

---

### Nivel 2 — Session Memory

Mantener un resumen estructurado de lo importante que ha ocurrido durante toda la sesión.

Ejemplo:

SESSION MEMORY

Candidate:
- Python developer
- Experience with FastAPI
- PostgreSQL
- Docker

Topics discussed:
- REST APIs
- async programming
- authentication

Previous claims:
- Uses JWT authentication
- Uses Pydantic for validation

Important context:
- Candidate said Kubernetes experience is limited.

La memoria debe actualizarse periódicamente a partir de los eventos de la sesión.

La idea conceptual es:

events
    ↓
short-term context
    ↓
periodic summarization
    ↓
session memory

Y cuando haya una nueva interacción:

session memory
+
recent context
+
current screen/audio context
+
current user/interviewer question
    ↓
context builder
    ↓
LLM

## Arquitectura conceptual que buscamos

Cheating Daddy ya debería encargarse de:

- screen capture
- audio capture
- speech-to-text
- LLM provider
- overlay/UI
- interacción del usuario

Nosotros queremos introducir una capa nueva:

Cheating Daddy
│
├── Screen Capture
├── Audio Capture
├── STT
├── LLM
├── Overlay
│
└── Context Engine
    │
    ├── Event Store
    ├── Short-term Context
    ├── Session Memory
    └── Context Builder

El nombre puede cambiar si la arquitectura existente sugiere algo mejor.

## Antes de modificar código

Primero inspecciona cuidadosamente el repositorio.

Necesito que encuentres:

1. Punto donde se captura audio.
2. Punto donde audio se convierte en texto.
3. Punto donde se captura/procesa la pantalla.
4. Punto donde se mantiene el estado de la conversación.
5. Punto donde se construye el prompt/contexto que recibe el LLM.
6. Punto donde se realiza la llamada al LLM.
7. Cómo se manejan actualmente las sesiones/conversaciones.
8. Qué framework de escritorio utiliza.
9. Cómo se ejecuta en desarrollo en Windows.
10. Cómo se genera el instalador/.exe.

No modifiques nada todavía.

Primero dame:

### A. Mapa de arquitectura actual

Explica los componentes principales y cómo se comunican.

### B. Flujo actual de una interacción

Por ejemplo:

audio/screen
→ ...
→ ...
→ LLM
→ respuesta
→ UI

### C. Archivos relevantes

Indica los archivos concretos que tendríamos que tocar y por qué.

### D. Punto de integración recomendado

Quiero saber exactamente dónde introducirías el Context Engine y por qué ese punto es el correcto.

### E. Riesgos

Busca especialmente:

- estado global
- concurrencia
- eventos duplicados
- race conditions
- problemas de latencia
- crecimiento ilimitado del contexto
- consumo excesivo de tokens
- problemas de memoria
- acoplamiento con la UI
- problemas específicos de Electron/Windows

No propongas una solución compleja solamente porque sea posible.

## Primera implementación

Después del análisis, quiero implementar solamente:

### Event

Crear una representación normalizada de eventos de contexto.

Un evento podría conceptualmente contener:

- id
- timestamp
- type
- source
- content
- metadata

Tipos posibles inicialmente:

- user_message
- assistant_message
- transcript
- screen_context
- system_event

Pero NO agregues tipos innecesarios.

Primero verifica qué eventos ya existen en la aplicación y reutilízalos cuando sea posible.

### Short-term Context

Crear un componente que mantenga los eventos recientes.

Debe tener límites claros.

Por ejemplo:

- máximo de eventos
- o máximo aproximado de tokens
- o ambos

No quiero que la conversación pueda crecer indefinidamente.

### Session Memory

Crear un componente separado que represente el resumen de la sesión.

Debe actualizarse periódicamente, no necesariamente después de cada evento.

La frecuencia inicial puede ser configurable.

No necesitamos memoria persistente entre ejecuciones.

Cuando cierro la aplicación, la memoria puede desaparecer.

### Context Builder

Crear una función/componente responsable de construir el contexto final que será enviado al LLM.

Conceptualmente:

build_context(
    session_memory,
    recent_events,
    current_context
)

Debe producir un contexto controlado en tamaño.

## Principios de implementación

Prioridades:

1. Simplicidad.
2. Código mantenible.
3. Bajo acoplamiento.
4. Tipado claro.
5. Tests.
6. Fácil de eliminar o reemplazar.
7. No romper la funcionalidad existente.
8. No agregar infraestructura innecesaria.

No quiero:

- database
- vector database
- embeddings
- RAG
- Redis
- Firebase
- microservices
- agentes múltiples
- arquitectura distribuida

en esta primera etapa.

## Memoria vs historial

No confundas estos conceptos.

Historial:

"Estos son los últimos mensajes."

Session memory:

"Esto es lo importante que sabemos de toda la sesión."

Short-term context:

"Esto es lo que acaba de ocurrir y probablemente sea relevante ahora."

Queremos mantener esas responsabilidades separadas.

## Importante sobre Glass

Existe otro proyecto relacionado:

https://github.com/pickle-com/glass

Glass es un fork de Cheating Daddy que evolucionó hacia mayor contexto, memoria, reuniones, etc.

Lo estamos usando solamente como referencia conceptual.

NO quiero copiar su arquitectura completa.

Quiero identificar qué ideas vale la pena implementar sobre la base de Cheating Daddy.

## Criterio de éxito del MVP

Una sesión debería poder funcionar así:

1. El usuario inicia Cheating Daddy.
2. Se inicia una sesión.
3. El sistema recibe audio/pantalla/mensajes normalmente.
4. Los eventos se registran en el contexto.
5. Los últimos eventos forman el Short-term Context.
6. Periódicamente se genera/actualiza Session Memory.
7. Una nueva pregunta utiliza:
   - pregunta actual
   - contexto reciente
   - memoria de sesión
8. El LLM responde teniendo en cuenta cosas ocurridas anteriormente.
9. El contexto no crece indefinidamente.
10. La aplicación continúa funcionando como antes si el Context Engine falla.

Ese último punto es importante:

### El Context Engine debe degradar correctamente.

Si falla la generación del resumen, el asistente debería seguir funcionando con el contexto disponible.

No quiero que una excepción del sistema de memoria rompa todo Cheating Daddy.

## Forma de trabajo

Trabaja incrementalmente.

FASE 0:
Analizar repo y arquitectura actual.

FASE 1:
Diseñar Event/Context Engine sin modificar todavía demasiado código.

FASE 2:
Implementar Short-term Context.

FASE 3:
Integrarlo con el flujo actual del LLM.

FASE 4:
Implementar Session Memory.

FASE 5:
Integrar Session Memory + Short-term Context mediante Context Builder.

FASE 6:
Tests y medición de:
- tokens
- latencia
- tamaño de contexto
- frecuencia de summarization

No avances automáticamente de una fase a otra.

Primero analiza el repositorio y explícame la arquitectura actual y el punto de integración que recomiendas.