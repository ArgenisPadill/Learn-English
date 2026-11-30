# Comprobación de contrato: lo que leen mis parsers (lessons.ts, tutor.ts,
# levelup.ts) contra los JSON reales de content/ (forma §9.1 del ADR).
import json, glob, os

BASE = '/home/hatch/workspace/learn-english-app/content'
fails = []
def check(name, cond, detail=''):
    print(('OK   ' if cond else 'FALLO') + f' {name}' + (f' — {detail}' if detail and not cond else ''))
    if not cond:
        fails.append(name)

# 1) Lecciones: forma §9.1 completa, 5 preguntas, answer dentro de rango.
lesson_files = sorted(glob.glob(f'{BASE}/lessons/*.json'))
check('hay 8 lecciones', len(lesson_files) == 8, f'hay {len(lesson_files)}')
all_ids = []
for path in lesson_files:
    d = json.load(open(path))
    name = os.path.basename(path)
    for field in ('id', 'level', 'order', 'title', 'topics', 'vocabulary', 'phrases', 'grammar', 'questions'):
        check(f'{name} trae {field}', field in d)
    check(f'{name} tiene 5 preguntas', len(d['questions']) == 5, str(len(d.get('questions', []))))
    for q in d['questions']:
        check(f"{name}/{q.get('id')} answer en rango",
              isinstance(q.get('answer'), int) and 0 <= q['answer'] < len(q.get('options', [])),
              str(q.get('answer')))
        for f in ('id', 'topic', 'question', 'options', 'answer'):
            check(f"{name}/{q.get('id')} trae {f}", f in q)
    for v in d['vocabulary']:
        check(f"{name} vocabulario trae en/es",
              'en' in v and 'es' in v)
        check(f"{name} vocabulario example es opcional (str si existe)",
              'example' not in v or isinstance(v['example'], str))
    for ph in d['phrases']:
        check(f"{name} frases traen en/es", 'en' in ph and 'es' in ph)
    check(f"{name} gramática trae rule/explanation/example",
          all(k in d['grammar'] for k in ('rule', 'explanation', 'example')))
    check(f"{name} level válido", d['level'] in ('A1', 'A2', 'B1', 'B2'))
    all_ids.append(d['id'])

# 2) Ids únicos y niveles: 5 de A1 + 1 de A2/B1/B2.
check('ids de lección únicos', len(set(all_ids)) == len(all_ids))
levels = {}
for path in lesson_files:
    d = json.load(open(path))
    levels[d['level']] = levels.get(d['level'], 0) + 1
check('5 A1 + 1 A2 + 1 B1 + 1 B2', levels == {'A1': 5, 'A2': 1, 'B1': 1, 'B2': 1}, str(levels))

# 3) Placement: 20 preguntas + level_up_exams A1/A2/B1 x 5 con la forma
#    que lee fetchLevelUpExam ({id, question, options, answer}).
p = json.load(open(f'{BASE}/placement.json'))
check('placement trae 20 preguntas', len(p['questions']) == 20, str(len(p.get('questions', []))))
check('placement trae scoring', 'scoring' in p)
check('placement scoring 80% / mín. 5 por nivel', p['scoring'].get('threshold_percent') == 80 and p['scoring'].get('min_questions_per_level') == 5, str(p.get('scoring')))
exams = p.get('level_up_exams', {})
check('level_up_exams trae A1/A2/B1', sorted(exams.keys()) == ['A1', 'A2', 'B1'], str(sorted(exams.keys())))
for lvl, qs in exams.items():
    check(f'examen {lvl} tiene 5 preguntas', len(qs) == 5, str(len(qs)))
    for q in qs:
        check(f'examen {lvl}/{q.get("id")} forma de examen',
              all(k in q for k in ('id', 'question', 'options', 'answer')) and
              isinstance(q['answer'], int) and 0 <= q['answer'] < len(q['options']))
# Las preguntas de examen no se solapan con las de la prueba de nivel.
exam_ids = {q['id'] for qs in exams.values() for q in qs}
placement_ids = {q['id'] for q in p['questions']}
check('exámenes distintos de la prueba de nivel', exam_ids.isdisjoint(placement_ids))

# 4) Diccionario: 20 palabras con la forma que leerá el paso 4.
words = sorted(glob.glob(f'{BASE}/dictionary/*.json'))
check('diccionario tiene 20 palabras', len(words) == 20, str(len(words)))
for path in words:
    d = json.load(open(path))
    check(f"diccionario/{os.path.basename(path)} trae en/es",
          'en' in d and 'es' in d)

print()
print('CONTRATO OK — TODO PASA' if not fails else f'{len(fails)} FALLOS DE CONTRATO')
raise SystemExit(0 if not fails else 1)
