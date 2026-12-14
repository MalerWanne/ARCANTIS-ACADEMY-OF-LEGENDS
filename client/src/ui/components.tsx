import { useEffect, useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import { rankByKey, schoolByKey, RARITIES, type Rarity, type SchoolKey } from '@shared/data';
import { RANK_GLYPHS, SCHOOL_GLYPHS } from './glyphs';

/* ---------- Ornamentrahmen ---------- */

function Corner({ className }: { className: string }) {
  return (
    <svg className={`frame-corner ${className}`} viewBox="0 0 40 40" aria-hidden="true">
      <path d="M2 38 V10 Q2 2 10 2 H38" fill="none" stroke="var(--c-gold)" strokeWidth="1.6" />
      <path d="M7 38 V13 Q7 7 13 7 H38" fill="none" stroke="var(--c-gold-deep)" strokeWidth="1" />
      <path d="M10 2 Q14 10 2 10" fill="none" stroke="var(--c-gold)" strokeWidth="1.2" />
      <path d="M13 13 l3.2 -5 3.2 5 -3.2 5z" fill="var(--c-gold)" transform="translate(-3 -3)" />
      <circle cx="22" cy="2" r="1.4" fill="var(--c-gold-bright)" />
      <circle cx="2" cy="22" r="1.4" fill="var(--c-gold-bright)" />
    </svg>
  );
}

export function Frame({ title, children, variant = 'window', className = '', as: Tag = 'section', labelledBy }: {
  title?: ReactNode; children: ReactNode; variant?: 'window' | 'panel' | 'parchment'; className?: string; as?: 'section' | 'div' | 'aside' | 'form'; labelledBy?: string;
}) {
  const id = useId();
  return (
    <Tag className={`frame frame--${variant} ${className}`} aria-labelledby={title ? (labelledBy ?? id) : undefined}>
      <Corner className="tl" /><Corner className="tr" /><Corner className="bl" /><Corner className="br" />
      {title && <h2 className="frame-plaque" id={labelledBy ?? id}>{title}</h2>}
      <div className="frame-body">{children}</div>
    </Tag>
  );
}

/* ---------- Schaltflächen ---------- */

export function Button({ variant = 'primary', size = 'md', busy = false, children, className = '', ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost'; size?: 'sm' | 'md' | 'lg'; busy?: boolean;
}) {
  return (
    <button className={`btn btn--${variant} btn--${size} ${busy ? 'is-busy' : ''} ${className}`} aria-busy={busy || undefined} {...rest} disabled={rest.disabled || busy}>
      <span className="btn-label">{children}</span>
    </button>
  );
}

/* ---------- Eingabefeld ---------- */

export function Field({ label, error, hint, ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string | undefined; hint?: string }) {
  const id = useId();
  return (
    <div className={`field ${error ? 'has-error' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-invalid={error ? true : undefined} aria-describedby={error || hint ? `${id}-msg` : undefined} {...rest} />
      {(error || hint) && <p id={`${id}-msg`} className={error ? 'field-error' : 'field-hint'} role={error ? 'alert' : undefined}>{error ?? hint}</p>}
    </div>
  );
}

/* ---------- Rangabzeichen ---------- */

export function RankBadge({ rank, showName = true, size = 'md' }: { rank: string; showName?: boolean; size?: 'sm' | 'md' | 'lg' }) {
  const r = rankByKey(rank);
  return (
    <span className={`rank-badge rank-badge--${size} rank--${r.key}`} style={{ '--rank-a': r.primary, '--rank-b': r.secondary } as React.CSSProperties} title={r.name}>
      <svg viewBox="0 0 24 24" aria-hidden="true" style={{ '--glyph-accent': r.secondary } as React.CSSProperties}>
        <g fill="var(--rank-a)">{RANK_GLYPHS[r.symbol]}</g>
      </svg>
      {showName ? <span className="rank-name">{r.name}</span> : <span className="visually-hidden">{r.name}</span>}
    </span>
  );
}

/* ---------- Schulsiegel ---------- */

export function SchoolSigil({ school, size = 48, active = false }: { school: SchoolKey; size?: number; active?: boolean }) {
  const s = schoolByKey(school);
  const gid = `sg-${school}`;
  return (
    <svg className={`school-sigil ${active ? 'is-active' : ''}`} width={size} height={size} viewBox="0 0 48 48" role="img" aria-label={`Siegel der Schule ${s.name}`}>
      <defs>
        <radialGradient id={gid} cx="50%" cy="40%" r="65%">
          <stop offset="0%" stopColor={s.colors[0]} stopOpacity="0.55" />
          <stop offset="100%" stopColor="#0b1020" stopOpacity="1" />
        </radialGradient>
      </defs>
      <circle cx="24" cy="24" r="22.5" fill={`url(#${gid})`} stroke="var(--c-gold)" strokeWidth="1.2" />
      <circle cx="24" cy="24" r="19" fill="none" stroke={s.colors[1]} strokeWidth="0.8" strokeDasharray="1.5 2.5" opacity="0.8" />
      <g transform="translate(12 12)" fill={s.colors[0]} color={s.colors[0]}>{SCHOOL_GLYPHS[school]}</g>
    </svg>
  );
}

/* ---------- Ressourcenbalken ---------- */

export function ResourceBar({ kind, value, max, label }: { kind: 'health' | 'mana' | 'xp'; value: number; max: number; label: string }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    <div className={`rbar rbar--${kind}`} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <div className="rbar-fill" style={{ width: `${pct}%` }} />
      <span className="rbar-text">{value.toLocaleString('de-DE')} / {max.toLocaleString('de-DE')}</span>
    </div>
  );
}

/** Arkane Energie als Edelstein-Reihe (max. 10). */
export function EnergyGems({ value, max = 10 }: { value: number; max?: number }) {
  return (
    <div className="energy" role="meter" aria-label="Arkane Energie" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      {Array.from({ length: max }, (_, i) => <span key={i} className={i < value ? 'gem is-on' : 'gem'} />)}
    </div>
  );
}

/* ---------- Seltenheit, Inventarplatz ---------- */

export function rarityColor(r: Rarity): string {
  return RARITIES.find((x) => x.key === r)?.color ?? '#9AA0AE';
}

export function InventorySlot({ rarity, children, label, count }: { rarity?: Rarity; children?: ReactNode; label: string; count?: number }) {
  return (
    <button className={`slot ${rarity ? `slot--${rarity}` : 'slot--empty'}`} style={rarity && rarity !== 'transcendent' ? { '--rarity': rarityColor(rarity) } as React.CSSProperties : undefined} aria-label={label}>
      {children}
      {count !== undefined && count > 1 && <span className="slot-count">{count}</span>}
    </button>
  );
}

/* ---------- Zauberkarte ---------- */

export function SpellCard({ name, school, art, energy, mana, kind, text, rarity = 'rare', accuracy }: {
  name: string; school: SchoolKey; art?: string; energy: number; mana: number; kind: string; text: string; rarity?: Rarity; accuracy: number;
}) {
  const s = schoolByKey(school);
  return (
    <article className="spell-card" style={{ '--school-a': s.colors[0], '--school-b': s.colors[1], '--rarity': rarityColor(rarity) } as React.CSSProperties} aria-label={`Zauber ${name}`}>
      <div className="spell-art">{art ? <img src={art} alt="" loading="lazy" /> : null}</div>
      <span className="spell-cost" title="Arkane Energie"><span>{energy}</span></span>
      <span className="spell-mana" title="Mana">{mana}</span>
      <span className="spell-school"><SchoolSigil school={school} size={30} /></span>
      <h3 className="spell-name">{name}</h3>
      <p className="spell-kind">{kind} · {accuracy} % Treffer</p>
      <p className="spell-text">{text}</p>
      <span className="spell-rarity" title={RARITIES.find((r) => r.key === rarity)?.name} />
    </article>
  );
}

/* ---------- NPC-Dialog mit Schreibanimation ---------- */

export function useTypewriter(text: string, speedMs = 22, enabled = true): [string, boolean, () => void] {
  const [count, setCount] = useState(enabled ? 0 : text.length);
  const [source, setSource] = useState({ text, enabled });
  if (source.text !== text || source.enabled !== enabled) {
    // Zurücksetzen beim Textwechsel während des Renderns (React-Muster statt Effekt)
    setSource({ text, enabled });
    setCount(enabled ? 0 : text.length);
  }
  useEffect(() => {
    if (count >= text.length) return;
    const t = window.setTimeout(() => setCount((c) => c + 1), speedMs);
    return () => window.clearTimeout(t);
  }, [count, text, speedMs]);
  return [text.slice(0, count), count >= text.length, () => setCount(text.length)];
}

export function NpcDialog({ speaker, title, portrait, portraitClass = '', text, choices, reducedMotion = false }: {
  speaker: string; title?: string; portrait: string; portraitClass?: string; text: string; choices: { label: string; onSelect: () => void }[]; reducedMotion?: boolean;
}) {
  const [shown, done, skip] = useTypewriter(text, 20, !reducedMotion);
  return (
    <div className="npc-dialog" role="dialog" aria-label={`Gespräch mit ${speaker}`}>
      <img className={`npc-portrait ${portraitClass}`} src={portrait} alt={`Porträt von ${speaker}`} />
      <Frame variant="panel" className="npc-box">
        <p className="npc-speaker">{speaker}{title && <span className="npc-title"> {title}</span>}</p>
        <p className="npc-text" aria-live="polite" onClick={skip}>{shown}{!done && <span className="caret" aria-hidden="true" />}</p>
        {done && (
          <ul className="npc-choices">
            {choices.map((c) => <li key={c.label}><button onClick={c.onSelect}>{c.label}</button></li>)}
          </ul>
        )}
      </Frame>
    </div>
  );
}

/* ---------- Tooltip ---------- */

export function Tooltip({ label, children }: { label: string; children: ReactNode }) {
  return <span className="tooltip" data-tip={label} tabIndex={0}>{children}</span>;
}
