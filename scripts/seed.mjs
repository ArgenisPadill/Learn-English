// seed.mjs — Siembra manual de Learn English, Fase 1 (ADR §7, contrato C3/C14;
// plan D3 §2). Paso manual del runbook: NUNCA auto-seed en arranque.
// Uso (o vía scripts/seed.sh, que es el envoltorio del runbook):
//   node scripts/seed.mjs --dry-run            valida los JSON sin escribir
//   node scripts/seed.mjs --apply              valida, respalda, siembra en Atlas
//   node scripts/seed.mjs --help
// Variables de entorno:
//   MONGODB_URI   cadena de Atlas (backend/.env o entorno; solo para --apply,
//                   nunca se imprime ni se escribe en ningún archivo)
//   MONGODB_DB    base de datos (por defecto: la de la URI, si la trae;
//                   si no, "learn-english")
//   SEED_CONTENT_DIR  directorio de contenido (por defecto <repo>/content)
// Reglas de seguridad del seed:
//   1. Valida TODO antes de conectar: si un documento es inválido, falla sin
//      escribir nada (ni siquiera abre la conexión a Atlas).
//   2. Respalda lessons/dictionary/placement antes de escribir (salvo
//      --no-backup); el borrado de huérfanos es reversible desde Git.
//   3. Solo toca lessons, dictionary y placement. Nunca escribe en drafts,
//      counters, progress ni mistakes (estas dos últimas se crean vacías).
//   4. El borrado de huérfanos solo se aplica a una colección cuando su
//      fuente tiene al menos un documento: una siembra parcial (contenido
//      todavía por curar) nunca borra lo que ya hay.
// Exit: 0 ok; 1 error de validación; 2 error de configuración o de conexión.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoClient } from 'mongodb';
import { validateContentDir } from './validate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_DB = 'learn-english';
// Colecciones que el seed gestiona (ADR §7) y sus índices (ADR §9.6).
const MANAGED = {
  lessons: [{ key: { id: 1 }, unique: true }, { key: { order: 1 } }],
  dictionary: [{ key: { id: 1 }, unique: true }],
  placement: [{ key: { id: 1 }, unique: true }],
};
// Colecciones que se crean vacías y nunca se escriben en la Fase 1.
const RESERVED = {
  drafts: [{ key: { id: 1 }, unique: true }, { key: { status: 1 } }],
  counters: [{ key: { id: 1 }, unique: true }],
  progress: [],
  mistakes: [],
};

function parseArgs(argv) {
  const args = { mode: null, contentDir: null, backupDir: null, noBackup: false, db: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--dry-run') args.mode = 'dry-run';
    else if (a === '--apply') args.mode = 'apply';
    else if (a === '--no-backup') args.noBackup = true;
    else if (a === '--help' || a === '-h') args.mode = 'help';
    else if (a === '--content-dir') args.contentDir = argv[++i];
    else if (a === '--backup-dir') args.backupDir = argv[++i];
    else if (a === '--db') args.db = argv[++i];
    else throw new Error(`Argumento desconocido: ${a}`);
  }
  return args;
}

function usage() {
  console.log(`Uso: node scripts/seed.mjs --dry-run | --apply [opciones]

  --dry-run            Valida los JSON de content/ sin escribir nada (no
                       necesita MONGODB_URI ni conexión a Atlas).
  --apply              Valida, respalda y siembra en Atlas (necesita
                       MONGODB_URI). Falla sin escribir si algo es inválido.
  --content-dir <ruta> Directorio de contenido (por defecto <repo>/content).
  --backup-dir <ruta>  Directorio del respaldo (por defecto <repo>/backups).
  --no-backup          No respalda antes de escribir (no recomendado).
  --db <nombre>        Base de datos (por defecto MONGODB_DB, si no la base
                       de la URI, si no "learn-english").
  --help               Esta ayuda.`);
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

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

async function ensureCollectionsAndIndexes(db) {
  const existing = new Set((await db.listCollections().toArray()).map((c) => c.name));
  const created = [];
  for (const name of [...Object.keys(MANAGED), ...Object.keys(RESERVED)]) {
    if (!existing.has(name)) {
      await db.createCollection(name);
      created.push(name);
    }
  }
  const indexes = [];
  for (const [name, specs] of Object.entries({ ...MANAGED, ...RESERVED })) {
    for (const spec of specs) {
      await db.collection(name).createIndex(spec.key, { unique: !!spec.unique });
      indexes.push(`${name}:${JSON.stringify(spec.key)}${spec.unique ? ' (único)' : ''}`);
    }
  }
  return { created, indexes };
}

async function backup(db, backupDir) {
  await mkdir(backupDir, { recursive: true });
  const file = path.join(backupDir, `seed-${stamp()}.json`);
  const data = { backedUpAt: new Date().toISOString(), collections: {} };
  for (const name of Object.keys(MANAGED)) {
    data.collections[name] = await db.collection(name).find({}).toArray();
  }
  await writeFile(file, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  return file;
}

async function upsertAll(db, docs) {
  const stats = {};
  for (const [coll, list] of Object.entries(docs)) {
    let inserted = 0, modified = 0, unchanged = 0;
    for (const doc of list) {
      const r = await db.collection(coll).replaceOne({ id: doc.id }, doc, { upsert: true });
      if (r.upsertedCount) inserted++;
      else if (r.modifiedCount) modified++;
      else unchanged++;
    }
    stats[coll] = { inserted, modified, unchanged, total: list.length };
  }
  return stats;
}

async function deleteOrphans(db, docs, warnings) {
  const deleted = {};
  for (const [coll, list] of Object.entries(docs)) {
    if (list.length === 0) {
      warnings.push(`${coll}: fuente vacía — no se borran huérfanos (la siembra parcial no borra lo que ya hay)`);
      deleted[coll] = [];
      continue;
    }
    const ids = list.map((d) => d.id);
    const orphans = await db.collection(coll).find({ id: { $nin: ids } }, { projection: { id: 1 } }).toArray();
    if (orphans.length) {
      await db.collection(coll).deleteMany({ id: { $nin: ids } });
    }
    deleted[coll] = orphans.map((o) => o.id);
  }
  return deleted;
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
  if (!args.mode || args.mode === 'help') {
    usage();
    process.exit(args.mode === 'help' ? 0 : 2);
  }

  const contentDir = path.resolve(args.contentDir || process.env.SEED_CONTENT_DIR || path.join(ROOT, 'content'));

  // Paso 1 — validar TODO antes de tocar Atlas (C3: falla sin escribir nada).
  const result = await validateContentDir(contentDir);
  if (result.warnings.length) {
    console.log('Avisos:');
    for (const w of result.warnings) console.log(`  - ${w}`);
  }
  if (!result.valid) {
    console.error(`\nVALIDACIÓN FALLIDA (${result.errors.length} error(es)). No se escribe nada.`);
    for (const e of result.errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  console.log(`Validación OK: ${result.summary.lessons} lecciones, ${result.summary.dictionary} palabras, ${result.summary.placementDocs} documento(s) de placement (${result.summary.total} en total).`);

  if (args.mode === 'dry-run') {
    console.log('Seed en seco: válido, sin escribir nada.');
    process.exit(0);
  }

  // Paso 2 — modo real: MONGODB_URI obligatoria (nunca se imprime).
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('FALTA MONGODB_URI — definirla en el entorno o en backend/.env (valor del baúl seguro, custom.mongodb).');
    process.exit(2);
  }
  const dbName = dbNameFrom(uri, args.db);
  const backupDir = path.resolve(args.backupDir || path.join(ROOT, 'backups'));
  // Los documentos ya validados vienen del resultado de la validación.
  const toSeed = {
    lessons: result.docs.lessons,
    dictionary: result.docs.dictionary,
    placement: result.docs.placement ? [result.docs.placement] : [],
  };

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  try {
    await client.connect();
    const db = client.db(dbName);
    console.log(`Conectado a Atlas. Base de datos: ${dbName}.`);

    // Paso 3 — respaldo antes de escribir (R4).
    let backupFile = null;
    if (!args.noBackup) {
      backupFile = await backup(db, backupDir);
      console.log(`Respaldo previo en ${backupFile}`);
    } else {
      console.log('AVISO: respaldo desactivado con --no-backup.');
    }

    // Paso 4 — colecciones e índices (idempotente).
    const setup = await ensureCollectionsAndIndexes(db);
    if (setup.created.length) console.log(`Colecciones creadas: ${setup.created.join(', ')}`);
    console.log(`Índices asegurados: ${setup.indexes.length}`);

    // Paso 5 — upsert por id + borrado de huérfanos.
    const stats = await upsertAll(db, toSeed);
    for (const [coll, s] of Object.entries(stats)) {
      console.log(`${coll}: ${s.inserted} insertados, ${s.modified} modificados, ${s.unchanged} sin cambios (${s.total} en total)`);
    }
    const warnings = [];
    const deleted = await deleteOrphans(db, toSeed, warnings);
    for (const w of warnings) console.log(`Aviso: ${w}`);
    for (const [coll, ids] of Object.entries(deleted)) {
      if (ids.length) console.log(`${coll}: huérfanos borrados (${ids.length}): ${ids.join(', ')}`);
    }

    // Paso 6 — verificación de conteos.
    for (const [coll, list] of Object.entries(toSeed)) {
      const count = await db.collection(coll).countDocuments();
      const expected = list.length;
      console.log(`${coll}: ${count} documento(s) en Atlas (esperados: ${expected})${count === expected ? '' : '  <-- NO COINCIDE'}`);
      if (count !== expected) throw new Error(`El conteo de ${coll} no coincide con la fuente (${count} frente a ${expected})`);
    }
    console.log('Seed completado. Verificación de conteos OK.');
    process.exit(0);
  } catch (e) {
    console.error(`Error en la siembra: ${e.message}`);
    if (/server selection timed out|ServerSelectionTimeout/i.test(e.message)) {
      console.error('Pista: en Atlas, un timeout casi siempre significa que la IP no está en la lista de acceso (access list), no que la contraseña esté mal (skill mongodb, Gotchas).');
    }
    process.exit(2);
  } finally {
    await client.close().catch(() => {});
  }
}

main();
