import type { ReactElement } from 'react';
import { optionColor, schoolByKey, type Appearance, type SchoolKey } from '@shared/data';

/**
 * Geschichtete Vektor-Paperdoll (eigene Kunst). Jede Ebene ist einzeln einfärbbar,
 * damit Ausrüstung später als zusätzliche Ebene ergänzt werden kann.
 * Koordinatensystem: 200 × 300, Kopfmitte bei (100, 92).
 */

export function shade(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const f = (c: number) => clamp(amount < 0 ? c * (1 + amount) : c + (255 - c) * amount);
  const r = f((n >> 16) & 255), g = f((n >> 8) & 255), b = f(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

const BODY_SCALE: Record<string, { x: number; y: number; dy: number }> = {
  slender: { x: 0.86, y: 1.02, dy: -4 },
  average: { x: 1, y: 1, dy: 0 },
  sturdy: { x: 1.18, y: 0.98, dy: 2 },
  small: { x: 0.94, y: 0.9, dy: 22 },
};

function headPath(face: string): string {
  switch (face) {
    case 'angular': return 'M60 84 Q60 44 100 44 Q140 44 140 84 L136 112 Q128 132 100 138 Q72 132 64 112 Z';
    case 'round': return 'M56 92 Q56 46 100 46 Q144 46 144 92 Q144 136 100 136 Q56 136 56 92 Z';
    case 'long': return 'M64 88 Q64 42 100 42 Q136 42 136 88 Q136 126 120 136 Q110 142 100 142 Q90 142 80 136 Q64 126 64 88 Z';
    case 'heart': return 'M58 84 Q58 44 100 44 Q142 44 142 84 Q142 110 124 124 L100 140 L76 124 Q58 110 58 84 Z';
    default: return 'M60 88 Q60 44 100 44 Q140 44 140 88 Q140 124 118 134 Q108 138 100 138 Q92 138 82 134 Q60 124 60 88 Z';
  }
}

function Eyes({ style, color }: { style: string; color: string }) {
  const iris = color;
  const dark = shade(color, -0.55);
  const eye = (cx: number, mirror: 1 | -1) => {
    const tilt = style === 'sly' ? -8 * mirror : style === 'sharp' ? -12 * mirror : 0;
    const ry = style === 'wide' ? 9 : style === 'sharp' ? 5 : style === 'sleepy' ? 4.5 : 7.5;
    const rx = style === 'wide' ? 8 : 7;
    return (
      <g transform={`rotate(${tilt} ${cx} 98)`}>
        <ellipse cx={cx} cy={98} rx={rx} ry={ry} fill="#fdf8ee" />
        <circle cx={cx} cy={style === 'sleepy' ? 100 : 98.5} r={style === 'wide' ? 6 : 5} fill={iris} />
        <circle cx={cx} cy={style === 'sleepy' ? 100 : 98.5} r={2.3} fill={dark} />
        <circle cx={cx - 2} cy={96} r={1.6} fill="#fff" />
        {(style === 'calm' || style === 'sleepy') && <path d={`M${cx - rx - 1} ${98 - ry * 0.2} Q${cx} ${98 - ry - 3} ${cx + rx + 1} ${98 - ry * 0.2} L${cx + rx + 1} ${90 - ry} L${cx - rx - 1} ${90 - ry} Z`} fill="var(--pd-skin)" />}
        <path d={`M${cx - rx - 1} ${98 - ry * 0.25} Q${cx} ${98 - ry - 2.5} ${cx + rx + 1} ${98 - ry * 0.25}`} stroke="#2a1d1a" strokeWidth={2} fill="none" strokeLinecap="round" />
      </g>
    );
  };
  const browY = style === 'wide' ? 82 : style === 'sharp' ? 86 : 84;
  const browTilt = style === 'sharp' || style === 'sly' ? 6 : style === 'sleepy' ? -3 : 0;
  return (
    <g>
      {eye(82, 1)}
      {eye(118, -1)}
      <path d={`M73 ${browY + browTilt * 0.3} Q82 ${browY - 4} 91 ${browY + browTilt * 0.6}`} stroke="var(--pd-brow)" strokeWidth={3} strokeLinecap="round" fill="none" />
      <path d={`M127 ${browY + browTilt * 0.3} Q118 ${browY - 4} 109 ${browY + browTilt * 0.6}`} stroke="var(--pd-brow)" strokeWidth={3} strokeLinecap="round" fill="none" />
    </g>
  );
}

function HairBack({ style }: { style: string }): ReactElement | null {
  switch (style) {
    case 'long': return <path d="M54 92 Q50 40 100 36 Q150 40 146 92 L150 182 Q130 192 118 178 L118 130 L82 130 L82 178 Q70 192 50 182 Z" fill="var(--pd-hair)" />;
    case 'braid': return (
      <g fill="var(--pd-hair)">
        <path d="M56 92 Q52 40 100 36 Q148 40 144 92 L140 120 L60 120 Z" />
        {[0, 1, 2, 3, 4].map((i) => <ellipse key={i} cx={138 + (i % 2) * 3} cy={130 + i * 16} rx={9 - i * 0.6} ry={10} stroke="var(--pd-hair-dark)" strokeWidth={1.5} />)}
        <path d="M134 206 l6 14 6 -14z" />
      </g>
    );
    case 'ponytail': return (
      <g fill="var(--pd-hair)">
        <path d="M58 90 Q54 40 100 38 Q146 40 142 90 L138 110 L62 110 Z" />
        <path d="M136 58 Q176 70 166 128 Q160 160 172 182 Q144 170 146 128 Q148 96 132 76 Z" />
      </g>
    );
    case 'bob': return <path d="M54 94 Q50 38 100 36 Q150 38 146 94 L148 138 Q132 146 122 136 L122 118 L78 118 L78 136 Q68 146 52 138 Z" fill="var(--pd-hair)" />;
    case 'curls': return (
      <g fill="var(--pd-hair)">
        {[[58, 70], [52, 96], [56, 122], [142, 70], [148, 96], [144, 122], [74, 46], [100, 38], [126, 46]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={17} />)}
      </g>
    );
    case 'bun': return <g fill="var(--pd-hair)"><circle cx={100} cy={30} r={18} /><path d="M86 30 Q100 22 114 30" stroke="var(--pd-hair-dark)" strokeWidth={2} fill="none" /></g>;
    default: return null;
  }
}

function HairFront({ style }: { style: string }): ReactElement | null {
  const shine = <path d="M76 56 Q92 46 112 50" stroke="rgba(255,255,255,0.28)" strokeWidth={4} fill="none" strokeLinecap="round" />;
  switch (style) {
    case 'short': return <g><path d="M58 88 Q56 40 100 38 Q144 40 142 88 Q132 66 116 64 Q104 74 84 68 Q70 70 58 88 Z" fill="var(--pd-hair)" />{shine}</g>;
    case 'tousled': return <g><path d="M56 92 Q52 38 100 36 Q148 38 144 92 L136 72 L128 82 L122 64 L112 76 L104 60 L94 76 L84 62 L78 80 L68 68 L64 86 Z" fill="var(--pd-hair)" />{shine}</g>;
    case 'long':
    case 'braid':
    case 'ponytail': return <g><path d="M56 96 Q52 38 100 38 Q148 38 144 96 Q138 70 120 62 Q108 74 100 62 Q90 76 76 64 Q62 72 56 96 Z" fill="var(--pd-hair)" />{shine}</g>;
    case 'bun': return <g><path d="M58 88 Q56 42 100 40 Q144 42 142 88 Q136 62 100 58 Q64 62 58 88 Z" fill="var(--pd-hair)" />{shine}</g>;
    case 'curls': return <g fill="var(--pd-hair)">{[[70, 62], [86, 54], [102, 52], [118, 56], [132, 66]].map(([x, y]) => <circle key={`${x}`} cx={x} cy={y} r={12} />)}</g>;
    case 'mohawk': return <g><path d="M60 92 Q58 50 100 46 Q142 50 140 92 Q130 70 100 68 Q70 70 60 92 Z" fill="var(--pd-hair-dark)" opacity={0.55} /><path d="M88 70 Q84 30 100 14 Q116 30 112 70 Q100 62 88 70 Z" fill="var(--pd-hair)" />{shine}</g>;
    case 'bob': return <g><path d="M54 100 Q50 38 100 38 Q150 38 146 100 Q140 66 100 62 L92 74 L86 62 Q62 66 54 100 Z" fill="var(--pd-hair)" />{shine}</g>;
    case 'shaved': return <path d="M60 90 Q58 46 100 44 Q142 46 140 90 Q130 64 100 62 Q70 64 60 90 Z" fill="var(--pd-hair)" opacity={0.55} />;
    default: return null;
  }
}

function Outfit({ style, trim }: { style: string; trim: string }) {
  const robe = 'var(--pd-robe)';
  const robeDark = 'var(--pd-robe-dark)';
  switch (style) {
    case 'traveler':
      return (
        <g>
          <path d="M66 150 Q100 140 134 150 L156 290 L44 290 Z" fill={robeDark} />
          <path d="M74 150 Q100 144 126 150 L140 290 L60 290 Z" fill={robe} />
          <path d="M52 158 Q100 132 148 158 L160 218 Q100 200 40 218 Z" fill={robeDark} stroke={trim} strokeWidth={2} />
          <circle cx={100} cy={152} r={6} fill="var(--c-gold)" stroke="#6b4a1c" strokeWidth={1.5} />
          <path d="M100 160 V290" stroke={shade('#000000', 0)} strokeOpacity={0.25} strokeWidth={2} />
        </g>
      );
    case 'scholar':
      return (
        <g>
          <path d="M80 240 L78 292 H96 L98 240 Z M102 240 L104 292 H122 L120 240 Z" fill="#2a2433" />
          <path d="M70 148 Q100 140 130 148 L140 248 L60 248 Z" fill={robe} />
          <path d="M92 148 L100 176 L108 148" fill="#efe6d2" />
          <rect x={62} y={208} width={76} height={9} fill="#5a3b1d" />
          <rect x={94} y={206} width={12} height={13} fill="var(--c-gold)" />
          <path d="M60 248 L140 248" stroke={trim} strokeWidth={4} />
          <rect x={120} y={214} width={16} height={20} fill={shade('#7a3b2a', 0)} stroke="var(--c-gold)" strokeWidth={1} />
        </g>
      );
    case 'apprentice':
      return (
        <g>
          <path d="M80 236 L78 280 H98 L99 236 Z M101 236 L102 280 H122 L120 236 Z" fill="#3a2f2a" />
          <path d="M74 272 H100 V290 H70 Z M100 272 H126 L130 290 H100 Z" fill="#4a2f1c" />
          <path d="M70 148 Q100 140 130 148 L136 240 L64 240 Z" fill={robe} />
          <path d="M70 160 L132 214 L128 226 L66 172 Z" fill={trim} />
          <path d="M92 148 Q100 158 108 148" stroke="#efe6d2" strokeWidth={4} fill="none" />
        </g>
      );
    default: // novice
      return (
        <g>
          <path d="M66 156 Q100 120 134 156 L128 168 Q100 146 72 168 Z" fill={robeDark} />
          <path d="M68 150 Q100 140 132 150 L150 290 L50 290 Z" fill={robe} />
          <path d="M90 148 L100 196 L110 148" fill={robeDark} />
          <path d="M90 148 L100 196 L110 148" stroke={trim} strokeWidth={3} fill="none" />
          <path d="M50 290 L150 290" stroke={trim} strokeWidth={6} />
          <path d="M84 210 Q100 216 116 210" stroke="var(--c-gold)" strokeWidth={2} fill="none" opacity={0.7} />
        </g>
      );
  }
}

export function Paperdoll({ appearance, school, className = '', animated = true, label }: {
  appearance: Appearance; school: SchoolKey; className?: string; animated?: boolean; label?: string;
}) {
  const skin = optionColor('skin', appearance.skin);
  const hair = optionColor('hairColor', appearance.hairColor);
  const robe = optionColor('robeColor', appearance.robeColor);
  const eye = optionColor('eyeColor', appearance.eyeColor);
  const s = schoolByKey(school);
  const b = BODY_SCALE[appearance.body] ?? BODY_SCALE.average!;
  const vars = {
    '--pd-skin': skin,
    '--pd-skin-dark': shade(skin, -0.18),
    '--pd-hair': hair,
    '--pd-hair-dark': shade(hair, -0.35),
    '--pd-brow': shade(hair, -0.25),
    '--pd-robe': robe,
    '--pd-robe-dark': shade(robe, -0.35),
    '--pd-glow': s.colors[0],
  } as React.CSSProperties;

  return (
    <svg className={`paperdoll ${animated ? 'is-animated' : ''} ${className}`} viewBox="0 0 200 300" style={vars} role="img" aria-label={label ?? 'Charaktervorschau'}>
      <defs>
        <radialGradient id="pd-floor" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={s.colors[0]} stopOpacity="0.55" />
          <stop offset="100%" stopColor={s.colors[0]} stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx={100} cy={292} rx={70} ry={10} fill="url(#pd-floor)" className="pd-floor" />
      <g className="pd-figure" transform={`translate(${100 - 100 * b.x} ${b.dy}) scale(${b.x} ${b.y})`}>
        <g className="pd-breathe">
          <HairBack style={appearance.hair} />
          {/* Arme */}
          <path d="M66 156 Q46 186 52 226" stroke="var(--pd-robe-dark)" strokeWidth={18} strokeLinecap="round" fill="none" />
          <path d="M134 156 Q156 184 150 220" stroke="var(--pd-robe-dark)" strokeWidth={18} strokeLinecap="round" fill="none" />
          <rect x={92} y={124} width={16} height={26} fill="var(--pd-skin-dark)" />
          <Outfit style={appearance.outfit} trim={s.colors[0]} />
          {/* Hände + Zauberstab */}
          <circle cx={52} cy={228} r={8} fill="var(--pd-skin)" />
          <g className="pd-wand">
            <path d="M150 222 L170 168" stroke="#5a3b1d" strokeWidth={4} strokeLinecap="round" />
            <circle cx={170} cy={166} r={4} fill="var(--pd-glow)" />
            <circle cx={170} cy={166} r={10} fill="var(--pd-glow)" opacity={0.25} className="pd-wand-glow" />
          </g>
          <circle cx={150} cy={222} r={8} fill="var(--pd-skin)" />
          {/* Kopf */}
          <g transform={`translate(100 92) scale(${1 / b.x} ${1 / b.y}) translate(-100 -92)`}>
            <ellipse cx={58} cy={100} rx={7} ry={10} fill="var(--pd-skin-dark)" />
            <ellipse cx={142} cy={100} rx={7} ry={10} fill="var(--pd-skin-dark)" />
            <path d={headPath(appearance.face)} fill="var(--pd-skin)" />
            <ellipse cx={76} cy={114} rx={8} ry={4.5} fill="#e8798a" opacity={0.28} />
            <ellipse cx={124} cy={114} rx={8} ry={4.5} fill="#e8798a" opacity={0.28} />
            {appearance.face === 'freckled' && (
              <g fill={shade(skin, -0.35)} opacity={0.7}>
                {[[70, 110], [76, 113], [73, 117], [80, 109], [130, 110], [124, 113], [127, 117], [120, 109]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={1.3} />)}
              </g>
            )}
            <Eyes style={appearance.eyes} color={eye} />
            <path d="M98 106 Q100 110 102 106" stroke="var(--pd-skin-dark)" strokeWidth={2} fill="none" strokeLinecap="round" />
            <path d="M90 120 Q100 127 110 120" stroke="#7a3b3b" strokeWidth={2.4} fill="none" strokeLinecap="round" />
            <HairFront style={appearance.hair} />
          </g>
        </g>
      </g>
      {animated && (
        <g className="pd-motes" fill={s.colors[0]}>
          <circle cx={40} cy={200} r={2} /><circle cx={164} cy={120} r={1.6} /><circle cx={30} cy={110} r={1.3} /><circle cx={176} cy={236} r={2} />
        </g>
      )}
    </svg>
  );
}
