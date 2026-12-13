import { useMemo, useState } from 'react';
import { APPEARANCE_FIELDS, CHARACTER_OPTIONS, SCHOOLS, defaultAppearance, schoolByKey, type Appearance, type AppearanceField, type SchoolKey } from '@shared/data';
import { Api, ApiError } from '../../net/api';
import { useSession } from '../../state/session';
import { audio } from '../../audio/engine';
import { Button, Field, SchoolSigil } from '../../ui/components';
import { Modal } from '../../ui/Modal';
import { Paperdoll } from '../../ui/Paperdoll';
import { QUIZ, scoreQuiz } from '../content';

type Step = 'look' | 'school' | 'name';
const STEPS: [Step, string][] = [['look', 'Erscheinung'], ['school', 'Magieschule'], ['name', 'Name']];

const GROUPS: { label: string; fields: [AppearanceField, string][] }[] = [
  { label: 'Körper', fields: [['body', 'Statur'], ['skin', 'Hautfarbe']] },
  { label: 'Gesicht', fields: [['face', 'Gesichtsform'], ['eyes', 'Augen'], ['eyeColor', 'Augenfarbe']] },
  { label: 'Haare', fields: [['hair', 'Frisur'], ['hairColor', 'Haarfarbe']] },
  { label: 'Kleidung', fields: [['outfit', 'Startkleidung'], ['robeColor', 'Robenfarbe']] },
];

function randomLook(): Appearance {
  const out = {} as Appearance;
  APPEARANCE_FIELDS.forEach((f) => {
    const opts = CHARACTER_OPTIONS[f];
    out[f] = opts[Math.floor(Math.random() * opts.length)]!.key;
  });
  return out;
}

function Quiz({ onResult, onClose }: { onResult: (s: SchoolKey) => void; onClose: () => void }) {
  const [answers, setAnswers] = useState<number[]>([]);
  const step = answers.length;
  const result = step >= QUIZ.length ? (scoreQuiz(answers) as SchoolKey) : null;
  return (
    <Modal title="Der sprechende Kompass" onClose={onClose}>
      {result ? (
        <div className="quiz-result">
          <SchoolSigil school={result} size={96} active />
          <p>Die Nadel kommt zur Ruhe. Sie zeigt auf <strong>{schoolByKey(result).name}</strong>.</p>
          <p className="panel-muted">„{schoolByKey(result).motto}“</p>
          <div className="row-end">
            <Button variant="ghost" onClick={() => setAnswers([])}>Noch einmal</Button>
            <Button onClick={() => onResult(result)}>{schoolByKey(result).name} wählen</Button>
          </div>
        </div>
      ) : (
        <div className="quiz">
          <p className="quiz-progress">Frage {step + 1} von {QUIZ.length}</p>
          <h3>{QUIZ[step]!.q}</h3>
          <ul>
            {QUIZ[step]!.answers.map((a, i) => (
              <li key={a.text}><button onClick={() => { audio.click('soft'); setAnswers([...answers, i]); }}>{a.text}</button></li>
            ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}

export function CharacterCreate() {
  const { go, refreshCharacters, select } = useSession();
  const [step, setStep] = useState<Step>('look');
  const [group, setGroup] = useState(0);
  const [look, setLook] = useState<Appearance>(defaultAppearance);
  const [school, setSchool] = useState<SchoolKey>('inferno');
  const [name, setName] = useState('');
  const [quiz, setQuiz] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const s = schoolByKey(school);
  const stepIndex = STEPS.findIndex(([k]) => k === step);
  const nameLen = useMemo(() => [...name.trim()].length, [name]);

  const create = async () => {
    setBusy(true);
    setErrors({});
    setMessage(null);
    try {
      const res = await Api.createCharacter(name, school, look);
      audio.click('confirm');
      await refreshCharacters();
      select(res.character.id);
      go('characters');
    } catch (e) {
      audio.click('error');
      if (e instanceof ApiError) {
        setErrors(e.fieldErrors);
        if (e.code !== 'validation') setMessage(e.message);
        if (e.fieldErrors.name) setStep('name');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="create" style={{ '--school-a': s.colors[0], '--school-b': s.colors[1] } as React.CSSProperties}>
      <div className="charsel-bg" aria-hidden="true" />
      <header className="screen-head">
        <button className="back" onClick={() => (stepIndex > 0 ? setStep(STEPS[stepIndex - 1]![0]) : go('characters'))} aria-label="Zurück">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5 L8 12 L15 19" stroke="currentColor" strokeWidth="2" fill="none" /></svg>
        </button>
        <h1>Erschaffe deinen Magier</h1>
        <ol className="steps">
          {STEPS.map(([k, label], i) => <li key={k} className={i === stepIndex ? 'is-current' : i < stepIndex ? 'is-done' : ''} aria-current={i === stepIndex ? 'step' : undefined}>{label}</li>)}
        </ol>
      </header>

      <div className="create-body">
        <section className="create-preview" aria-label="Vorschau">
          <div className="preview-circle" aria-hidden="true" />
          <Paperdoll appearance={look} school={school} />
          <p className="preview-caption">{name.trim() || 'Namenloser Novize'} · {s.name}</p>
        </section>

        <section className="create-panel">
          {step === 'look' && (
            <>
              <div className="tabs" role="tablist">
                {GROUPS.map((g, i) => <button key={g.label} role="tab" aria-selected={i === group} className={i === group ? 'is-on' : ''} onClick={() => setGroup(i)}>{g.label}</button>)}
                <button className="tabs-random" onClick={() => { audio.click('soft'); setLook(randomLook()); }} title="Zufällige Erscheinung">Zufall</button>
              </div>
              <div className="options" role="tabpanel">
                {GROUPS[group]!.fields.map(([field, label]) => (
                  <fieldset key={field} className="option-group">
                    <legend>{label}</legend>
                    <div className={CHARACTER_OPTIONS[field][0]?.color ? 'swatches' : 'chips'}>
                      {CHARACTER_OPTIONS[field].map((o) => (
                        <button key={o.key} className={look[field] === o.key ? 'is-on' : ''} aria-pressed={look[field] === o.key}
                          aria-label={o.label ?? o.key} title={o.label} style={o.color ? { '--sw': o.color } as React.CSSProperties : undefined}
                          onClick={() => setLook({ ...look, [field]: o.key })}>
                          {o.color ? null : o.label}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                ))}
              </div>
              <div className="row-end"><Button onClick={() => setStep('school')}>Weiter zur Magieschule</Button></div>
            </>
          )}

          {step === 'school' && (
            <>
              <div className="school-grid" role="radiogroup" aria-label="Magieschule">
                {SCHOOLS.map((sc) => (
                  <button key={sc.key} role="radio" aria-checked={school === sc.key} className={school === sc.key ? 'is-on' : ''} onClick={() => { audio.click('soft'); setSchool(sc.key); }}>
                    <SchoolSigil school={sc.key} size={52} active={school === sc.key} />
                    <span>{sc.name}</span>
                  </button>
                ))}
              </div>
              <article className="school-detail">
                <h2>{s.name} <small>{s.element}</small></h2>
                <p className="school-motto">„{s.motto}“</p>
                <p>{s.role}.</p>
                <p className="panel-muted">Lehrkraft: {s.teacher}</p>
              </article>
              {errors.school && <p className="field-error" role="alert">{errors.school}</p>}
              <div className="row-split">
                <Button variant="secondary" size="sm" onClick={() => setQuiz(true)}>Schulquiz starten</Button>
                <Button onClick={() => setStep('name')}>Weiter zum Namen</Button>
              </div>
            </>
          )}

          {step === 'name' && (
            <form className="name-step" onSubmit={(e) => { e.preventDefault(); void create(); }}>
              <Field label="Name deines Magiers" value={name} maxLength={CHARACTER_OPTIONS.name.max} onChange={(e) => setName(e.target.value)} autoComplete="off"
                error={errors.name} hint={`${nameLen}/${CHARACTER_OPTIONS.name.max} Zeichen · Buchstaben, ein Leerzeichen, Bindestrich oder Apostroph`} />
              <dl className="summary">
                <dt>Magieschule</dt><dd>{s.name}</dd>
                <dt>Startkleidung</dt><dd>{CHARACTER_OPTIONS.outfit.find((o) => o.key === look.outfit)?.label}</dd>
              </dl>
              <p className="panel-muted">Die Schule bestimmt deine ersten Zauber und deinen Lehrer. Später kannst du eine zweite Schule erlernen.</p>
              {Object.keys(errors).filter((k) => k.startsWith('appearance')).length > 0 && <p className="field-error">Bitte prüfe deine Erscheinung.</p>}
              {message && <p className="panel-error" role="alert">{message}</p>}
              <div className="row-end"><Button type="submit" size="lg" busy={busy} disabled={nameLen < CHARACTER_OPTIONS.name.min}>Magier erschaffen</Button></div>
            </form>
          )}
        </section>
      </div>
      {quiz && <Quiz onClose={() => setQuiz(false)} onResult={(r) => { setSchool(r); setQuiz(false); }} />}
    </div>
  );
}
