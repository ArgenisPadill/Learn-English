// validate.mjs — Validación pura del contenido fijo de Learn English, Fase 1.
// Sin dependencias. La usa seed.mjs y se puede correr sola en seco.
// Reglas: ADR §9.1 (lección), §9.2 (diccionario), §9.3 (placement + exámenes
// de subida), §7/C3 (contrato del seed) y revisión D2 C1 (topic por pregunta).
// El contenido es JSON versionado en content/; lo cura Geek y lo revisa
// Argenis antes de sembrar (plan D3, paso 0.2). Este validador NO inventa
// contenido: solo comprueba que el que hay cumple el esquema del ADR.
//
// Uso: node scripts/validate.mjs [--content-dir <ruta>]
// Salida: JSON por stdout con { valid, errors, warnings, summary }.
// Exit: 0 si válido (aunque haya avisos), 1 si hay errores.

import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

export const LEVELS = ['A1', 'A2', 'B1', 'B2'];
export const EXPECTED_TOTALS = { lessons: 8, dictionary: 20, placementDocs: 1 };
export const SCORING = {
  method: 'mastery_per_level',
  threshold_percent: 80,
  min_questions_per_level: 5,
  monotonic: true,
  levels: ['A1', 'A2', 'B1', 'B2'],
};

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNonEmptyStr = (v) => typeof v === 'string' && v.trim().length > 0;
const isInt = (v) => Number.isInteger(v);

// ---------------------------------------------------------------------------
// Validadores por documento. Cada uno devuelve un array de errores (cadenas
// con el archivo y el campo). Un array vacío = documento válido.
// ---------------------------------------------------------------------------

function validateQuestion(q, ctx, { needTopic, needLevel, topics }) {
  const errs = [];
  if (!isObj(q)) return [`${ctx}: la pregunta no es un objeto`];
  if (!isNonEmptyStr(q.id)) errs.push(`${ctx}: id de pregunta ausente o vacío`);
  if (!isNonEmptyStr(q.question)) errs.push(`${ctx}: question ausente o vacío`);
  if (!Array.isArray(q.options) || q.options.length < 2) {
    errs.push(`${ctx}: options debe ser un array con al menos 2 opciones`);
  } else if (!q.options.every(isNonEmptyStr)) {
    errs.push(`${ctx}: options tiene una opción vacía o no es texto`);
  }
  if (!isInt(q.answer)) {
    errs.push(`${ctx}: answer debe ser un entero (índice de la opción correcta)`);
  } else if (Array.isArray(q.options) && (q.answer < 0 || q.answer >= q.options.length)) {
    errs.push(`${ctx}: answer=${q.answer} fuera del rango de options (0..${q.options.length - 1})`);
  }
  if (q.explanation !== undefined && !isNonEmptyStr(q.explanation)) {
    errs.push(`${ctx}: explanation, si existe, debe ser texto no vacío`);
  }
  if (needTopic) {
    if (!isNonEmptyStr(q.topic)) {
      errs.push(`${ctx}: topic ausente o vacío (C1: cada pregunta lleva su topic)`);
    } else if (topics && !topics.includes(q.topic)) {
      errs.push(`${ctx}: topic "${q.topic}" no está en topics de la lección (${topics.join(', ')})`);
    }
  }
  if (needLevel) {
    if (!LEVELS.includes(q.level)) {
      errs.push(`${ctx}: level "${q.level}" no es un nivel válido (A1–B2)`);
    }
  }
  return errs;
}

export function validateLesson(doc, file) {
  const errs = [];
  const ctx = `lessons/${path.basename(file)}`;
  if (!isObj(doc)) return [`${ctx}: el documento no es un objeto JSON`];
  if (!isNonEmptyStr(doc.id)) errs.push(`${ctx}: id ausente o vacío`);
  if (!LEVELS.includes(doc.level)) errs.push(`${ctx}: level "${doc.level}" no es válido (A1–B2)`);
  if (!isInt(doc.order) || doc.order < 1) errs.push(`${ctx}: order debe ser un entero ≥ 1`);
  if (!isNonEmptyStr(doc.title)) errs.push(`${ctx}: title ausente o vacío`);
  if (!Array.isArray(doc.topics) || doc.topics.length === 0 || !doc.topics.every(isNonEmptyStr)) {
    errs.push(`${ctx}: topics debe ser un array no vacío de textos`);
  }
  if (!Array.isArray(doc.vocabulary) || doc.vocabulary.length === 0) {
    errs.push(`${ctx}: vocabulary debe ser un array no vacío (RF-05)`);
  } else {
    doc.vocabulary.forEach((w, i) => {
      if (!isObj(w) || !isNonEmptyStr(w.en) || !isNonEmptyStr(w.es)) {
        errs.push(`${ctx}: vocabulary[${i}] necesita en y es (textos no vacíos)`);
      } else if (w.example !== undefined && !isNonEmptyStr(w.example)) {
        errs.push(`${ctx}: vocabulary[${i}].example, si existe, debe ser texto no vacío`);
      }
    });
  }
  if (!Array.isArray(doc.phrases) || doc.phrases.length === 0) {
    errs.push(`${ctx}: phrases debe ser un array no vacío (RF-05)`);
  } else {
    doc.phrases.forEach((p, i) => {
      if (!isObj(p) || !isNonEmptyStr(p.en) || !isNonEmptyStr(p.es)) {
        errs.push(`${ctx}: phrases[${i}] necesita en y es (textos no vacíos)`);
      }
    });
  }
  if (!isObj(doc.grammar) || !isNonEmptyStr(doc.grammar.rule)
    || !isNonEmptyStr(doc.grammar.explanation) || !isNonEmptyStr(doc.grammar.example)) {
    errs.push(`${ctx}: grammar necesita rule, explanation y example (textos no vacíos)`);
  }
  if (!Array.isArray(doc.questions) || doc.questions.length !== 5) {
    errs.push(`${ctx}: questions debe tener exactamente 5 preguntas (RF-05)`);
  } else {
    const seen = new Set();
    doc.questions.forEach((q, i) => {
      const qctx = `${ctx} › questions[${i}] (${isNonEmptyStr(q?.id) ? q.id : 'sin id'})`;
      errs.push(...validateQuestion(q, qctx, { needTopic: true, topics: doc.topics }));
      if (isNonEmptyStr(q?.id)) {
        if (seen.has(q.id)) errs.push(`${ctx}: id de pregunta duplicado dentro de la lección: "${q.id}"`);
        seen.add(q.id);
      }
    });
  }
  return errs;
}

export function validateDictionaryWord(doc, file) {
  const errs = [];
  const ctx = `dictionary/${path.basename(file)}`;
  if (!isObj(doc)) return [`${ctx}: el documento no es un objeto JSON`];
  // C6: el id es la palabra en inglés en minúsculas; el homónimo se desambigua
  // con sufijo en el id (bank-river / bank-money), así que id es en, o
  // en + "-" + sufijo. La comparación es insensible a mayúsculas: «Monday»
  // se guarda con mayúscula (ortografía inglesa correcta) y su id es
  // «monday» (corrección 29 nov 2026: antes se comparaba sensible a
  // mayúsculas y «monday»/«Monday» fallaba).
  if (!isNonEmptyStr(doc.id)) {
    errs.push(`${ctx}: id ausente o vacío`);
  } else if (doc.id !== doc.id.toLowerCase()) {
    errs.push(`${ctx}: id "${doc.id}" debe estar en minúsculas (C6)`);
  } else if (isNonEmptyStr(doc.en) && doc.id !== doc.en.toLowerCase() && !doc.id.startsWith(`${doc.en.toLowerCase()}-`)) {
    errs.push(`${ctx}: id "${doc.id}" no es la palabra en inglés "${doc.en}" en minúsculas ni su homónimo con sufijo (C6)`);
  }
  if (!isNonEmptyStr(doc.en)) errs.push(`${ctx}: en ausente o vacío`);
  if (!isNonEmptyStr(doc.es)) errs.push(`${ctx}: es ausente o vacío`);
  if (!LEVELS.includes(doc.level)) errs.push(`${ctx}: level "${doc.level}" no es válido (A1–B2)`);
  if (doc.example !== undefined && !isNonEmptyStr(doc.example)) {
    errs.push(`${ctx}: example, si existe, debe ser texto no vacío`);
  }
  if (doc.lessons !== undefined) {
    if (!Array.isArray(doc.lessons) || !doc.lessons.every(isNonEmptyStr)) {
      errs.push(`${ctx}: lessons, si existe, debe ser un array de ids de lección`);
    }
  }
  return errs;
}

export function validatePlacement(doc, file) {
  const errs = [];
  const ctx = `placement.json`;
  if (!isObj(doc)) return [`${ctx}: el documento no es un objeto JSON`];
  if (!isNonEmptyStr(doc.id)) errs.push(`${ctx}: id ausente o vacío`);

  // scoring: la regla cerrada por el Director (B5, 20:33). Valores exactos.
  if (!isObj(doc.scoring)) {
    errs.push(`${ctx}: scoring ausente (la regla de asignación vive en el documento, C8)`);
  } else {
    const s = doc.scoring;
    if (s.method !== SCORING.method) errs.push(`${ctx}: scoring.method debe ser "${SCORING.method}"`);
    if (s.threshold_percent !== SCORING.threshold_percent) errs.push(`${ctx}: scoring.threshold_percent debe ser ${SCORING.threshold_percent}`);
    if (s.min_questions_per_level !== SCORING.min_questions_per_level) errs.push(`${ctx}: scoring.min_questions_per_level debe ser ${SCORING.min_questions_per_level}`);
    if (s.monotonic !== SCORING.monotonic) errs.push(`${ctx}: scoring.monotonic debe ser true`);
    if (JSON.stringify(s.levels) !== JSON.stringify(SCORING.levels)) errs.push(`${ctx}: scoring.levels debe ser ["A1","A2","B1","B2"]`);
  }

  // 20 preguntas: 5 por nivel, en orden ascendente A1 → A2 → B1 → B2.
  const norm = (t) => String(t).trim().toLowerCase();
  const placementTexts = new Set();
  const placementIds = new Set();
  if (!Array.isArray(doc.questions) || doc.questions.length !== 20) {
    errs.push(`${ctx}: questions debe tener exactamente 20 preguntas (5 por nivel)`);
  } else {
    const perLevel = { A1: 0, A2: 0, B1: 0, B2: 0 };
    doc.questions.forEach((q, i) => {
      const expectedLevel = LEVELS[Math.floor(i / 5)];
      const qctx = `${ctx} › questions[${i}] (${isNonEmptyStr(q?.id) ? q.id : 'sin id'})`;
      errs.push(...validateQuestion(q, qctx, { needLevel: true }));
      if (q?.level) perLevel[q.level] = (perLevel[q.level] || 0) + 1;
      if (q?.level && q.level !== expectedLevel) {
        errs.push(`${qctx}: level "${q.level}" fuera de orden — la posición ${i} corresponde a ${expectedLevel} (orden ascendente, 5 por nivel)`);
      }
      if (isNonEmptyStr(q?.id)) {
        if (placementIds.has(q.id)) errs.push(`${ctx}: id de pregunta duplicado: "${q.id}"`);
        placementIds.add(q.id);
      }
      if (isNonEmptyStr(q?.question)) placementTexts.add(norm(q.question));
    });
    for (const lv of LEVELS) {
      if (perLevel[lv] !== 5) errs.push(`${ctx}: el nivel ${lv} tiene ${perLevel[lv] || 0} preguntas, deben ser 5`);
    }
  }

  // level_up_exams: 3 juegos de 5 (A1, A2, B1; B2 no tiene examen).
  if (!isObj(doc.level_up_exams)) {
    errs.push(`${ctx}: level_up_exams ausente (3 juegos de 5: A1, A2, B1)`);
  } else {
    const keys = Object.keys(doc.level_up_exams).sort();
    if (JSON.stringify(keys) !== JSON.stringify(['A1', 'A2', 'B1'])) {
      errs.push(`${ctx}: level_up_exams debe tener exactamente las claves A1, A2, B1 (B2 no tiene examen); tiene: ${keys.join(', ') || 'ninguna'}`);
    }
    for (const lv of ['A1', 'A2', 'B1']) {
      const game = doc.level_up_exams[lv];
      if (!Array.isArray(game) || game.length !== 5) {
        errs.push(`${ctx}: level_up_exams.${lv} debe tener exactamente 5 preguntas`);
        continue;
      }
      game.forEach((q, i) => {
        const qctx = `${ctx} › level_up_exams.${lv}[${i}] (${isNonEmptyStr(q?.id) ? q.id : 'sin id'})`;
        errs.push(...validateQuestion(q, qctx, { needLevel: true }));
        if (q?.level && q.level !== lv) {
          errs.push(`${qctx}: level "${q.level}" no coincide con la clave del juego (${lv})`);
        }
        if (isNonEmptyStr(q?.id) && placementIds.has(q.id)) {
          errs.push(`${qctx}: id "${q.id}" ya existe en la prueba de nivel (las preguntas del examen son distintas, no se reutilizan)`);
        }
        if (isNonEmptyStr(q?.question) && placementTexts.has(norm(q.question))) {
          errs.push(`${qctx}: el texto de la pregunta ya está en la prueba de nivel (las preguntas del examen son distintas, no se reutilizan)`);
        }
      });
    }
  }
  return errs;
}

// ---------------------------------------------------------------------------
// Validación de todo el directorio de contenido.
// ---------------------------------------------------------------------------

export async function validateContentDir(contentDir) {
  const errors = [];
  const warnings = [];
  const docs = { lessons: [], dictionary: [], placement: null };
  const lessonIds = new Map(); // id -> archivo
  const lessonOrder = new Map(); // "nivel:order" -> archivo

  async function readJson(file, label) {
    try {
      return JSON.parse(await readFile(file, 'utf8'));
    } catch (e) {
      errors.push(`${label}: JSON inválido — ${e.message}`);
      return null;
    }
  }

  // Lecciones: content/lessons/*.json
  const lessonsDir = path.join(contentDir, 'lessons');
  let lessonFiles = [];
  try {
    lessonFiles = (await readdir(lessonsDir)).filter((f) => f.endsWith('.json')).sort();
  } catch {
    warnings.push(`content/lessons/ no existe o no se puede leer (todavía no hay lecciones curadas)`);
  }
  for (const f of lessonFiles) {
    const doc = await readJson(path.join(lessonsDir, f), `lessons/${f}`);
    if (doc === null) continue;
    errors.push(...validateLesson(doc, f));
    if (isNonEmptyStr(doc?.id)) {
      if (lessonIds.has(doc.id)) {
        errors.push(`lessons/${f}: id duplicado "${doc.id}" (también en ${lessonIds.get(doc.id)})`);
      } else lessonIds.set(doc.id, f);
    }
    if (LEVELS.includes(doc?.level) && isInt(doc?.order)) {
      const key = `${doc.level}:${doc.order}`;
      if (lessonOrder.has(key)) {
        errors.push(`lessons/${f}: order duplicado en el nivel ${doc.level} (order ${doc.order}, también en ${lessonOrder.get(key)}) — el listado por order sería ambiguo`);
      } else lessonOrder.set(key, f);
    }
    docs.lessons.push(doc);
  }

  // Diccionario: content/dictionary/*.json
  const dictDir = path.join(contentDir, 'dictionary');
  let dictFiles = [];
  try {
    dictFiles = (await readdir(dictDir)).filter((f) => f.endsWith('.json')).sort();
  } catch {
    warnings.push(`content/dictionary/ no existe o no se puede leer (todavía no hay palabras curadas)`);
  }
  const dictIds = new Set();
  for (const f of dictFiles) {
    const doc = await readJson(path.join(dictDir, f), `dictionary/${f}`);
    if (doc === null) continue;
    errors.push(...validateDictionaryWord(doc, f));
    if (isNonEmptyStr(doc?.id)) {
      if (dictIds.has(doc.id)) errors.push(`dictionary/${f}: id duplicado "${doc.id}"`);
      dictIds.add(doc.id);
    }
    // lessons[] debe referenciar lecciones que existen en esta siembra.
    if (Array.isArray(doc?.lessons)) {
      for (const lid of doc.lessons) {
        if (isNonEmptyStr(lid) && !lessonIds.has(lid)) {
          errors.push(`dictionary/${f}: lessons referencia a "${lid}", que no es una lección de esta siembra`);
        }
      }
    }
    docs.dictionary.push(doc);
  }

  // Prueba de nivel: content/placement.json (puede no existir todavía: el
  // contenido llega por pasos; eso es un aviso, no un error).
  const placementFile = path.join(contentDir, 'placement.json');
  let placementRaw = null;
  try {
    placementRaw = await readFile(placementFile, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') warnings.push(`content/placement.json no existe todavía (la prueba de nivel no está curada)`);
    else errors.push(`placement.json: no se pudo leer — ${e.message}`);
  }
  if (placementRaw !== null) {
    let doc = null;
    try {
      doc = JSON.parse(placementRaw);
    } catch (e) {
      errors.push(`placement.json: JSON inválido — ${e.message}`);
    }
    if (doc !== null) {
      errors.push(...validatePlacement(doc, 'placement.json'));
      docs.placement = doc;
    }
  }

  // Totales esperados de la Fase 1 (8 + 20 + 1 = 29). Son avisos, no errores:
  // el contenido llega por pasos (plan D3, paso 0.2) y el seed en seco corre
  // sobre lo que hay. QA verifica los totales al cerrar D3.
  const summary = {
    lessons: docs.lessons.length,
    dictionary: docs.dictionary.length,
    placementDocs: docs.placement ? 1 : 0,
    total: docs.lessons.length + docs.dictionary.length + (docs.placement ? 1 : 0),
  };
  if (summary.lessons !== EXPECTED_TOTALS.lessons) {
    warnings.push(`lecciones: hay ${summary.lessons}, se esperan ${EXPECTED_TOTALS.lessons} en la Fase 1`);
  }
  if (summary.dictionary !== EXPECTED_TOTALS.dictionary) {
    warnings.push(`diccionario: hay ${summary.dictionary} palabras, se esperan ${EXPECTED_TOTALS.dictionary} en la Fase 1`);
  }
  if (summary.placementDocs !== EXPECTED_TOTALS.placementDocs) {
    warnings.push(`placement: hay ${summary.placementDocs} documento, se espera ${EXPECTED_TOTALS.placementDocs} en la Fase 1`);
  }

  return { valid: errors.length === 0, errors, warnings, summary, docs };
}

// Ejecución directa: node scripts/validate.mjs [--content-dir <ruta>]
import { fileURLToPath } from 'node:url';
const isMain = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const dirFlag = args.indexOf('--content-dir');
  const contentDir = dirFlag >= 0 && args[dirFlag + 1]
    ? path.resolve(args[dirFlag + 1])
    : path.resolve(path.dirname(process.argv[1]), '..', 'content');
  const result = await validateContentDir(contentDir);
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.valid ? 0 : 1);
}
