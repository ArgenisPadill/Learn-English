// batch-generate.mjs — Generación local por lotes de Learn English, Fase 1.
// (ADR §7/§10.1, RF-28/CA-29/CA-30, C11/C17; plan D3 §1, paso 3.)
// Script LOCAL del desarrollador: NUNCA es un endpoint público. Genera
// lecciones con Gemini y las escribe como BORRADORES en la colección
// `drafts` (status draft, kind lesson); la publicación solo tras la
// revisión de Argenis (comando `approve` + `publish`).
//
// Uso:
//   node scripts/batch-generate.mjs generate --level A2|B1|B2 --count N [--context <archivo.json>] [--dry-run]
//   node scripts/batch-generate.mjs list [--status draft|approved|rejected]
//   node scripts/batch-generate.mjs approve --id <draft-id> [--by <nombre>]
//   node scripts/batch-generate.mjs reject --id <draft-id> [--by <nombre>]
//   node scripts/batch-generate.mjs publish --id <draft-id> --as <lesson-id>
//   node scripts/batch-generate.mjs --help
//
// Variables de entorno (o backend/.env vía scripts/batch-generate.sh):
//   GEMINI_API_KEY  clave de Gemini (solo para `generate`; nunca se imprime)
//   MONGODB_URI     cadena de Atlas (nunca se imprime)
//   MONGODB_DB      base de datos (por defecto: la de la URI, si no "learn-english")
//
// Presupuesto (ADR §3/C15, modelo por defecto gemini-3.5-flash-lite):
//   - Tope diario del 80%: 400 llamadas/día (de 500 RPD verificadas).
//   - Tope por minuto del 80%: 12 llamadas/min; el script espera 5 s entre
//     llamadas para no superarlo por construcción.
//   - Cada llamada a Gemini que devuelve 2xx cuenta en `counters`
//     (id `gemini-flash-lite-YYYY-MM-DD`, fecha del día en hora del
//     Pacífico, que es cuando se reinicia la RPD). Antes de generar se
//     comprueba que el contador + N no supera el tope; si lo supera, el
//     script se niega sin llamar.
//   - Máximo 10 lecciones por invocación (guardia manual; el tope duro es
//     el diario). El script usa solo el modelo por defecto; la alternativa
//     (gemini-3.8-flash) es para los endpoints en tiempo de ejecución.
//
// Revisión y publicación (RF-28): el borrador se revisa fuera de aquí
// (Argenis lo lee y dice sí o no); `approve` marca reviewed_by y
// reviewed_at; `publish` solo acepta borradores aprobados, asigna el id
// final (`--as`), el order siguiente del nivel y los ids de pregunta
// `<lesson-id>-q1…q5`, valida la lección final con el mismo validador del
// seed y la inserta en `lessons`. El borrador queda con status approved
// y los campos `published_as` / `published_at` (el enum del ADR §9.4 es
// draft|approved|rejected; publicar no cambia el status del borrador).
//
// Seguridad: nunca se imprime GEMINI_API_KEY ni MONGODB_URI, ni cuerpos
// de petición. El contenido generado se valida antes de escribirse: si
// no pasa, no se escribe (la llamada sí contó en el contador, porque
// consumió cuota).
//
// Exit: 0 ok; 1 error de validación; 2 error de configuración, de
// conexión, de cuota o de estado (p. ej. publicar un borrador no aprobado).

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';
import { validateLesson } from './validate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_DB = 'learn-english';
const PROMPT_FILE = path.join(ROOT, 'backend', 'prompts', 'generate.json');
const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const GEMINI_API_REVISION = '2026-05-20';
const DAILY_CAP = 400; // 80% de 500 RPD (Flash-Lite 3.x, ADR §3)
const MIN_INTERVAL_MS = 5000; // 60 s / 12 por minuto (tope del 80%)
const MAX_PER_RUN = 10;
const GENERABLE_LEVELS = ['A2', 'B1', 'B2']; // A1 es contenido fijo curado

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNonEmptyStr = (v) => typeof v === 'string' && v.trim().length > 0;
const isInt = (v) => Number.isInteger(v);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function usage() {
  console.log(`Uso: node scripts/batch-generate.mjs <comando> [opciones]

  generate --level A2|B1|B2 --count N [--context <archivo.json>] [--dry-run]
      Genera N lecciones con Gemini y las escribe como borradores
      (drafts, status draft, kind lesson). El contexto es el resumen del
      avance en JSON (nivel, temas y preguntas falladas, palabras
      falladas, puntuaciones); sin --context se usa un resumen vacío.
      --dry-run no llama a Gemini ni escribe nada: solo muestra el plan.
  list [--status draft|approved|rejected]
      Lista los borradores (con su estado, nivel, título y publicación).
  approve --id <draft-id> [--by <nombre>]
      Marca un borrador como aprobado (revisión de Argenis; --by por
      defecto "Argenis"). Solo desde status draft.
  reject --id <draft-id> [--by <nombre>]
      Marca un borrador como rechazado. Solo desde status draft.
  publish --id <draft-id> --as <lesson-id>
      Publica un borrador APROBADO en lessons con el id final dado.
      Asigna el order siguiente del nivel y los ids de pregunta.
      Solo desde status approved y con un id que no exista en lessons.
  --help  Esta ayuda.`);
}

function dbNameFrom(uri, override) {
  if (override) return override;
  if (process.env.MONGODB_DB) return process.env.MONGODB_DB;
  try {
    const p = new URL(uri).pathname.replace(/^\//, '');
    if (p) return decodeURIComponent(p);
  } catch { /* URI inválida: se detecta al conectar */ }
  return DEFAULT_DB;
}

/// Fecha de hoy en hora del Pacífico (la RPD se reinicia a medianoche
/// del Pacífico, ADR §8). Formato YYYY-MM-DD.
function pacificDate() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function counterIdFor(model, date) {
  const key = model === 'gemini-3.5-flash-lite' ? 'flash-lite'
    : model === 'gemini-3.8-flash' ? 'flash' : null;
  if (!key) return null;
  return `gemini-${key}-${date}`;
}

async function loadPrompt() {
  let raw;
  try {
    raw = await readFile(PROMPT_FILE, 'utf8');
  } catch (e) {
    throw new Error(`no se pudo leer el prompt de generación (${PROMPT_FILE}): ${e.message}`);
  }
  let prompt;
  try {
    prompt = JSON.parse(raw);
  } catch (e) {
    throw new Error(`el prompt de generación no es JSON válido: ${e.message}`);
  }
  if (prompt.model_default !== 'gemini-3.5-flash-lite') {
    throw new Error(`el prompt trae model_default=${prompt.model_default}, debe ser gemini-3.5-flash-lite (ADR §8)`);
  }
  if (!isNonEmptyStr(prompt.system_instruction) || !isNonEmptyStr(prompt.input_template)) {
    throw new Error('el prompt de generación está incompleto (system_instruction o input_template vacío)');
  }
  if (!prompt.input_template.includes('{level}') || !prompt.input_template.includes('{context}')) {
    throw new Error('el input_template del prompt no contiene los marcadores {level} y {context}');
  }
  if (!isObj(prompt.response_format)) {
    throw new Error('el prompt de generación no trae response_format (salida JSON estructurada)');
  }
  return prompt;
}

// ---------------------------------------------------------------------------
// Validación del contenido generado (espejo de validateLesson, sin id/order
// ni ids de pregunta: se asignan al publicar; con los conteos exactos del
// prompt: 10 palabras, 5 frases, 5 preguntas, 4 opciones).
// ---------------------------------------------------------------------------

function validateGeneratedLesson(content) {
  const errs = [];
  const ctx = 'lección generada';
  if (!isObj(content)) return [`${ctx}: no es un objeto JSON`];
  if (!GENERABLE_LEVELS.includes(content.level)) {
    errs.push(`${ctx}: level "${content.level}" no es válido para generación (A2–B2)`);
  }
  if (!isNonEmptyStr(content.title)) errs.push(`${ctx}: title ausente o vacío`);
  if (!Array.isArray(content.topics) || content.topics.length === 0 || !content.topics.every(isNonEmptyStr)) {
    errs.push(`${ctx}: topics debe ser un array no vacío de textos`);
  }
  if (!Array.isArray(content.vocabulary) || content.vocabulary.length !== 10) {
    errs.push(`${ctx}: vocabulary debe tener exactamente 10 palabras (tiene ${content.vocabulary?.length ?? 0})`);
  } else {
    content.vocabulary.forEach((w, i) => {
      if (!isObj(w) || !isNonEmptyStr(w.en) || !isNonEmptyStr(w.es) || !isNonEmptyStr(w.example)) {
        errs.push(`${ctx}: vocabulary[${i}] necesita en, es y example (textos no vacíos)`);
      }
    });
  }
  if (!Array.isArray(content.phrases) || content.phrases.length !== 5) {
    errs.push(`${ctx}: phrases debe tener exactamente 5 frases (tiene ${content.phrases?.length ?? 0})`);
  } else {
    content.phrases.forEach((p, i) => {
      if (!isObj(p) || !isNonEmptyStr(p.en) || !isNonEmptyStr(p.es)) {
        errs.push(`${ctx}: phrases[${i}] necesita en y es (textos no vacíos)`);
      }
    });
  }
  if (!isObj(content.grammar) || !isNonEmptyStr(content.grammar.rule)
    || !isNonEmptyStr(content.grammar.explanation) || !isNonEmptyStr(content.grammar.example)) {
    errs.push(`${ctx}: grammar necesita rule, explanation y example (textos no vacíos)`);
  }
  if (!Array.isArray(content.questions) || content.questions.length !== 5) {
    errs.push(`${ctx}: questions debe tener exactamente 5 preguntas (tiene ${content.questions?.length ?? 0})`);
  } else {
    content.questions.forEach((q, i) => {
      const qctx = `${ctx} › questions[${i}]`;
      if (!isObj(q)) { errs.push(`${qctx}: no es un objeto`); return; }
      if (!isNonEmptyStr(q.question)) errs.push(`${qctx}: question ausente o vacío`);
      if (!isNonEmptyStr(q.topic)) {
        errs.push(`${qctx}: topic ausente o vacío`);
      } else if (Array.isArray(content.topics) && !content.topics.includes(q.topic)) {
        errs.push(`${qctx}: topic "${q.topic}" no está en topics de la lección (${content.topics.join(', ')})`);
      }
      if (!Array.isArray(q.options) || q.options.length !== 4 || !q.options.every(isNonEmptyStr)) {
        errs.push(`${qctx}: options debe tener exactamente 4 opciones (textos no vacíos)`);
      }
      if (!isInt(q.answer)) {
        errs.push(`${qctx}: answer debe ser un entero (índice de la opción correcta)`);
      } else if (Array.isArray(q.options) && (q.answer < 0 || q.answer >= q.options.length)) {
        errs.push(`${qctx}: answer=${q.answer} fuera del rango de options (0..${q.options.length - 1})`);
      }
      if (!isNonEmptyStr(q.explanation)) errs.push(`${qctx}: explanation ausente o vacío`);
    });
  }
  return errs;
}

// ---------------------------------------------------------------------------
// Llamada a Gemini (Interactions API). Nunca se imprime la clave ni el
// cuerpo de la petición. Devuelve el texto de la respuesta.
// ---------------------------------------------------------------------------

function extractText(response) {
  if (Array.isArray(response.steps)) {
    let out = '';
    for (const step of response.steps) {
      if (step?.type !== 'model_output' || !Array.isArray(step.content)) continue;
      for (const part of step.content) {
        if (typeof part?.text === 'string') out += part.text;
      }
    }
    if (out.trim()) return out;
  }
  if (typeof response.output_text === 'string' && response.output_text.trim()) {
    return response.output_text;
  }
  throw new Error('la respuesta de Gemini no trajo texto utilizable');
}

function extractJsonText(text) {
  let t = text.trim();
  if (!t.startsWith('```')) return t;
  t = t.slice(3).trimStart();
  if (t.startsWith('json') || t.startsWith('JSON')) t = t.slice(4).trimStart();
  const end = t.lastIndexOf('```');
  if (end >= 0) t = t.slice(0, end).trim();
  return t;
}

async function callGemini({ apiKey, model, systemInstruction, input, responseFormat }) {
  const body = {
    model,
    input,
    system_instruction: systemInstruction,
    store: false,
    response_format: responseFormat,
  };
  let response;
  try {
    response = await fetch(`${GEMINI_API_BASE}/interactions`, {
      method: 'POST',
      headers: {
        'x-goog-api-key': apiKey,
        'Api-Revision': GEMINI_API_REVISION,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120000),
    });
  } catch (e) {
    throw new Error(`error de red al llamar a Gemini: ${e.message}`);
  }
  if (response.status === 429) {
    const retryAfter = response.headers.get('retry-after');
    throw Object.assign(
      new Error(`Gemini devolvió 429 (límite alcanzado)${retryAfter ? ` — Retry-After: ${retryAfter} s` : ''}; no se reintenta, se para el lote`),
      { httpStatus: 429 },
    );
  }
  if (!response.ok) {
    throw Object.assign(
      new Error(`Gemini devolvió el estado ${response.status}`),
      { httpStatus: response.status },
    );
  }
  let json;
  try {
    json = await response.json();
  } catch (e) {
    throw new Error(`la respuesta de Gemini no era JSON: ${e.message}`);
  }
  return extractText(json);
}

// ---------------------------------------------------------------------------
// MongoDB: colecciones e índices de drafts y counters (idempotente).
// ---------------------------------------------------------------------------

async function ensureCollections(db) {
  const existing = new Set((await db.listCollections().toArray()).map((c) => c.name));
  for (const name of ['drafts', 'counters']) {
    if (!existing.has(name)) await db.createCollection(name);
  }
  await db.collection('drafts').createIndex({ id: 1 }, { unique: true });
  await db.collection('drafts').createIndex({ status: 1 });
  await db.collection('counters').createIndex({ id: 1 }, { unique: true });
}

async function readCounter(db, counterId) {
  const doc = await db.collection('counters').findOne({ id: counterId });
  return doc?.count ?? 0;
}

async function incrementCounter(db, { counterId, model, date }) {
  await db.collection('counters').updateOne(
    { id: counterId },
    { $setOnInsert: { model, date, count: 0 }, $inc: { count: 1 } },
    { upsert: true },
  );
}

// ---------------------------------------------------------------------------
// Argumentos
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const args = { command: null, level: null, count: null, contextFile: null, id: null, as: null, by: null, status: null, dryRun: false, db: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') args.command = 'help';
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--level') args.level = argv[++i];
    else if (a === '--count') args.count = Number(argv[++i]);
    else if (a === '--context') args.contextFile = argv[++i];
    else if (a === '--id') args.id = argv[++i];
    else if (a === '--as') args.as = argv[++i];
    else if (a === '--by') args.by = argv[++i];
    else if (a === '--status') args.status = argv[++i];
    else if (a === '--db') args.db = argv[++i];
    else if (!a.startsWith('-') && !args.command) args.command = a;
    else throw new Error(`Argumento desconocido: ${a}`);
  }
  return args;
}

// ---------------------------------------------------------------------------
// Comandos
// ---------------------------------------------------------------------------

async function cmdGenerate(args) {
  if (!args.level || !GENERABLE_LEVELS.includes(args.level)) {
    throw Object.assign(new Error('--level debe ser A2, B1 o B2 (A1 es contenido fijo curado)'), { exitCode: 2 });
  }
  const count = args.count ?? 1;
  if (!Number.isInteger(count) || count < 1 || count > MAX_PER_RUN) {
    throw Object.assign(new Error(`--count debe ser un entero entre 1 y ${MAX_PER_RUN}`), { exitCode: 2 });
  }
  const prompt = await loadPrompt();
  const model = prompt.model_default;

  let context = {
    level: args.level,
    failed_topics: [],
    failed_questions: [],
    failed_words: [],
    quiz_scores: {},
    completed_lessons: [],
  };
  if (args.contextFile) {
    let raw;
    try {
      raw = await readFile(path.resolve(args.contextFile), 'utf8');
    } catch (e) {
      throw Object.assign(new Error(`no se pudo leer el contexto (${args.contextFile}): ${e.message}`), { exitCode: 2 });
    }
    try {
      context = JSON.parse(raw);
    } catch (e) {
      throw Object.assign(new Error(`el contexto no es JSON válido: ${e.message}`), { exitCode: 2 });
    }
    if (!isObj(context)) throw Object.assign(new Error('el contexto debe ser un objeto JSON'), { exitCode: 2 });
    context.level = args.level;
  }

  const date = pacificDate();
  const counterId = counterIdFor(model, date);
  if (!counterId) throw Object.assign(new Error(`modelo no reconocido para el contador: ${model}`), { exitCode: 2 });

  if (args.dryRun) {
    console.log(`Generación en seco (sin llamar a Gemini, sin escribir nada):`);
    console.log(`  Modelo: ${model} (prompt ${prompt.id} v${prompt.version})`);
    console.log(`  Nivel: ${args.level} — lecciones: ${count}`);
    console.log(`  Tope diario del 80%: ${DAILY_CAP} llamadas/día (contador ${counterId}; el conteo real no se lee en seco)`);
    console.log(`  Ritmo: 5 s entre llamadas (tope 12/min). Borradores a drafts con status draft.`);
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw Object.assign(new Error('FALTA GEMINI_API_KEY — definirla en el entorno o en backend/.env (valor del baúl seguro, custom.gemini).'), { exitCode: 2 });
  }
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw Object.assign(new Error('FALTA MONGODB_URI — definirla en el entorno o en backend/.env (valor del baúl seguro, custom.mongodb).'), { exitCode: 2 });
  }
  const input = prompt.input_template
    .split('{level}').join(args.level)
    .split('{context}').join(JSON.stringify(context));

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  try {
    await client.connect();
    const db = client.db(dbNameFrom(uri, args.db));
    await ensureCollections(db);

    const used = await readCounter(db, counterId);
    if (used + count > DAILY_CAP) {
      throw Object.assign(
        new Error(`Tope diario del 80% superado: ya van ${used} llamadas hoy (${date}, Pacífico) y se piden ${count} más (tope ${DAILY_CAP}). No se llama a Gemini.`),
        { exitCode: 2 },
      );
    }
    console.log(`Contador de hoy (${counterId}): ${used}/${DAILY_CAP}. Se generan ${count} lección(es) de ${args.level}.`);

    let written = 0;
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14); // YYYYMMDDHHMMSS (UTC)
    for (let i = 0; i < count; i++) {
      if (i > 0) await sleep(MIN_INTERVAL_MS);
      let text;
      try {
        text = await callGemini({ apiKey, model, systemInstruction: prompt.system_instruction, input, responseFormat: prompt.response_format });
      } catch (e) {
        console.error(`Llamada ${i + 1}/${count} falló: ${e.message}`);
        break; // Sin reintentos: el lote se para y se reporta lo escrito.
      }
      // La llamada 2xx contó en la cuota (C15), aunque el contenido no pase.
      await incrementCounter(db, { counterId, model, date });
      let content;
      try {
        content = JSON.parse(extractJsonText(text));
      } catch (e) {
        console.error(`Llamada ${i + 1}/${count}: la respuesta no era JSON válido (${e.message}). No se escribe borrador.`);
        continue;
      }
      const errs = validateGeneratedLesson(content);
      if (errs.length) {
        console.error(`Llamada ${i + 1}/${count}: contenido inválido, no se escribe borrador:`);
        for (const e of errs) console.error(`  - ${e}`);
        continue;
      }
      let draftId = `draft-gen-${args.level.toLowerCase()}-${stamp}-${i + 1}`;
      let suffix = 0;
      while (await db.collection('drafts').findOne({ id: draftId }, { projection: { id: 1 } })) {
        suffix += 1;
        draftId = `draft-gen-${args.level.toLowerCase()}-${stamp}-${i + 1}-${suffix}`;
      }
      await db.collection('drafts').insertOne({
        id: draftId,
        kind: 'lesson',
        status: 'draft',
        content,
        created_by: 'gemini',
        reviewed_by: null,
        created_at: new Date().toISOString(),
        reviewed_at: null,
      });
      written += 1;
      console.log(`Borrador ${written}/${count}: ${draftId} — "${content.title}" (${content.level})`);
    }
    console.log(`Generación terminada: ${written} borrador(es) de ${count} pedidos (contador de hoy: ${used + written} llamadas contadas; las llamadas con contenido inválido también cuentan).`);
    if (written < count) {
      console.log('Revisa los errores de arriba; los borradores escritos son válidos. Nada se publica sin revisión (RF-28).');
    }
  } finally {
    await client.close().catch(() => {});
  }
}

async function cmdList(args) {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw Object.assign(new Error('FALTA MONGODB_URI — definirla en el entorno o en backend/.env.'), { exitCode: 2 });
  const filter = {};
  if (args.status) {
    if (!['draft', 'approved', 'rejected'].includes(args.status)) {
      throw Object.assign(new Error('--status debe ser draft, approved o rejected'), { exitCode: 2 });
    }
    filter.status = args.status;
  }
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  try {
    await client.connect();
    const db = client.db(dbNameFrom(uri, args.db));
    const drafts = await db.collection('drafts').find(filter).sort({ created_at: -1 }).toArray();
    if (!drafts.length) {
      console.log('No hay borradores con ese filtro.');
      return;
    }
    for (const d of drafts) {
      const pub = d.published_as ? ` — publicado como ${d.published_as} (${d.published_at ?? 'sin fecha'})` : '';
      console.log(`${d.id} [${d.status}] ${d.content?.level ?? '?'} — "${d.content?.title ?? '(sin título)'}" — creado ${d.created_at ?? '?'} por ${d.created_by ?? '?'}${d.reviewed_by ? ` — revisado por ${d.reviewed_by} (${d.reviewed_at ?? 'sin fecha'})` : ''}${pub}`);
    }
  } finally {
    await client.close().catch(() => {});
  }
}

async function cmdReview(args, status) {
  if (!args.id) throw Object.assign(new Error('--id es obligatorio'), { exitCode: 2 });
  const uri = process.env.MONGODB_URI;
  if (!uri) throw Object.assign(new Error('FALTA MONGODB_URI — definirla en el entorno o en backend/.env.'), { exitCode: 2 });
  const reviewer = args.by || 'Argenis';
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  try {
    await client.connect();
    const db = client.db(dbNameFrom(uri, args.db));
    const draft = await db.collection('drafts').findOne({ id: args.id });
    if (!draft) throw Object.assign(new Error(`no existe el borrador ${args.id}`), { exitCode: 2 });
    if (draft.status !== 'draft') {
      throw Object.assign(new Error(`el borrador ${args.id} ya está en status ${draft.status}; solo se revisa desde draft`), { exitCode: 2 });
    }
    await db.collection('drafts').updateOne(
      { id: args.id },
      { $set: { status, reviewed_by: reviewer, reviewed_at: new Date().toISOString() } },
    );
    console.log(`Borrador ${args.id} marcado como ${status} por ${reviewer}.`);
  } finally {
    await client.close().catch(() => {});
  }
}

async function cmdPublish(args) {
  if (!args.id) throw Object.assign(new Error('--id es obligatorio'), { exitCode: 2 });
  if (!args.as) throw Object.assign(new Error('--as <lesson-id> es obligatorio (id final de la lección)'), { exitCode: 2 });
  const uri = process.env.MONGODB_URI;
  if (!uri) throw Object.assign(new Error('FALTA MONGODB_URI — definirla en el entorno o en backend/.env.'), { exitCode: 2 });
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  try {
    await client.connect();
    const db = client.db(dbNameFrom(uri, args.db));
    await ensureCollections(db);
    const draft = await db.collection('drafts').findOne({ id: args.id });
    if (!draft) throw Object.assign(new Error(`no existe el borrador ${args.id}`), { exitCode: 2 });
    if (draft.status !== 'approved') {
      throw Object.assign(new Error(`el borrador ${args.id} está en status ${draft.status}; solo se publica desde approved (revisión de Argenis, RF-28)`), { exitCode: 2 });
    }
    if (await db.collection('lessons').findOne({ id: args.as }, { projection: { id: 1 } })) {
      throw Object.assign(new Error(`ya existe una lección con id ${args.as} en lessons`), { exitCode: 2 });
    }
    const level = draft.content?.level;
    if (!GENERABLE_LEVELS.includes(level)) {
      throw Object.assign(new Error(`el borrador no trae un nivel generable (A2–B2): ${level}`), { exitCode: 2 });
    }
    const last = await db.collection('lessons').find({ level }).sort({ order: -1 }).limit(1).toArray();
    const order = (last[0]?.order ?? 0) + 1;
    const lesson = {
      ...draft.content,
      id: args.as,
      order,
      generated: true,
      questions: draft.content.questions.map((q, i) => ({ ...q, id: `${args.as}-q${i + 1}` })),
    };
    const errs = validateLesson(lesson, `${args.as}.json`);
    if (errs.length) {
      throw Object.assign(new Error(`la lección final no pasa el validador del seed; no se publica:\n  - ${errs.join('\n  - ')}`), { exitCode: 1 });
    }
    await db.collection('lessons').insertOne(lesson);
    await db.collection('drafts').updateOne(
      { id: args.id },
      { $set: { published_as: args.as, published_at: new Date().toISOString() } },
    );
    console.log(`Publicado: ${args.as} (nivel ${level}, order ${order}, generado) desde el borrador ${args.id}.`);
  } finally {
    await client.close().catch(() => {});
  }
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`Error: ${e.message}`);
    usage();
    process.exit(2);
  }
  if (!args.command || args.command === 'help') {
    usage();
    process.exit(args.command === 'help' ? 0 : 2);
  }
  try {
    switch (args.command) {
      case 'generate': await cmdGenerate(args); break;
      case 'list': await cmdList(args); break;
      case 'approve': await cmdReview(args, 'approved'); break;
      case 'reject': await cmdReview(args, 'rejected'); break;
      case 'publish': await cmdPublish(args); break;
      default:
        console.error(`Comando desconocido: ${args.command}`);
        usage();
        process.exit(2);
    }
    process.exit(0);
  } catch (e) {
    console.error(`Error: ${e.message}`);
    if (/server selection timed out|ServerSelectionTimeout/i.test(e.message)) {
      console.error('Pista: en Atlas, un timeout casi siempre significa que la IP no está en la lista de acceso (access list), no que la contraseña esté mal (skill mongodb, Gotchas).');
    }
    process.exit(e.exitCode ?? 2);
  }
}

// Ejecución directa: node scripts/batch-generate.mjs …
// (El mismo patrón que validate.mjs: al importarlo desde una prueba no se
// ejecuta el CLI y se pueden usar las funciones exportadas.)
const isMain = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) main();

export { validateGeneratedLesson, extractText, extractJsonText, pacificDate, counterIdFor, DAILY_CAP, MIN_INTERVAL_MS, MAX_PER_RUN, GENERABLE_LEVELS };
