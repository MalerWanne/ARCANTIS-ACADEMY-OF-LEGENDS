// Kartenhand als Fächer (fan.ts). Karte = zugängliches Element (role="button", Fokus, Enter/Leertaste wählt,
// Taste „i“, Langdruck oder Rechtsklick öffnet das Detail). Neue Karten fliegen vom Stapel in die Hand, bei
// reduzierter Bewegung blenden sie nur ein. Während der Auflösung fährt die Hand nach unten weg.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { cardBlockReason } from './cardRules';
import { cardBox, fanLayout } from './fan';
import { cardAriaLabel, SpellCardFace } from './SpellCard';
import type { CardDef, CombatYou } from '../types';

const LONG_PRESS_MS = 480;

export interface CardHandProps {
  you: CombatYou;
  cards: Record<string, CardDef>;
  selectedId: string | null;
  /** Hand sichtbar (choosing/confirming); sonst weggefahren. */
  visible: boolean;
  /** Wählen erlaubt (nur choosing). */
  interactive: boolean;
  reducedMotion: boolean;
  shimmer: boolean;
  onSelect: (id: string | null) => void;
  onDetail: (id: string) => void;
}

function useBox(ref: React.RefObject<HTMLElement | null>): { w: number; h: number } {
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

export function CardHand({ you, cards, selectedId, visible, interactive, reducedMotion, shimmer, onSelect, onDetail }: CardHandProps) {
  const layer = useRef<HTMLDivElement>(null);
  const { w, h } = useBox(layer);
  const hand = you.hand.filter((c) => cards[c.spell] !== undefined);
  const slots = fanLayout(hand.length, w, h);
  const box = cardBox(w, h);
  const compact = box.w * (slots[0]?.scale ?? 1) < 110;

  // Erstmals sichtbare Karten bekommen die Zieh-Animation (gestaffelt), alle anderen stehen schon.
  const seen = useRef<Set<string>>(new Set());
  const [drawn, setDrawn] = useState<Record<string, number>>({});
  const handKey = hand.map((c) => c.id).join(',');
  useEffect(() => {
    if (!visible) return;
    const fresh = handKey.split(',').filter((id) => id !== '' && !seen.current.has(id));
    if (fresh.length === 0) return;
    fresh.forEach((id) => seen.current.add(id));
    setDrawn((d) => {
      const next = { ...d };
      fresh.forEach((id, i) => { next[id] = i; });
      return next;
    });
  }, [visible, handKey]);

  const press = useRef<{ id: string; timer: number; fired: boolean } | null>(null);
  const startPress = (id: string, e: PointerEvent) => {
    if (e.button !== 0) return;
    const timer = window.setTimeout(() => {
      if (press.current?.id === id) { press.current.fired = true; onDetail(id); }
    }, LONG_PRESS_MS);
    press.current = { id, timer, fired: false };
  };
  const endPress = () => { if (press.current) window.clearTimeout(press.current.timer); };
  const click = (id: string) => {
    const p = press.current;
    press.current = null;
    if (p?.id === id && p.fired) return; // Langdruck öffnete das Detail
    if (!interactive) return;
    onSelect(selectedId === id ? null : id);
  };
  const key = (id: string, e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (interactive) onSelect(selectedId === id ? null : id); }
    else if (e.key === 'i' || e.key === 'I' || e.key === 'ContextMenu') { e.preventDefault(); onDetail(id); }
  };

  // Stapel unten links: dorthin zeigt die Zieh-Animation ihren Ursprung.
  const deckX = -40, deckY = h - box.h * 0.5;

  return (
    <div ref={layer} className={`bt-hand ${visible ? '' : 'is-away'}`} aria-hidden={!visible} data-count={hand.length}>
      <div className="bt-hand-fan" role="group" aria-label="Deine Kartenhand">
        {hand.map((c, i) => {
          const def = cards[c.spell] as CardDef;
          const slot = slots[i];
          if (!slot) return null;
          const blocked = cardBlockReason(def, you);
          const selected = c.id === selectedId;
          const order = drawn[c.id];
          const cw = box.w * slot.scale, ch = box.h * slot.scale;
          const style = {
            '--cw': `${cw}px`,
            left: `${slot.x - cw / 2}px`, top: `${slot.y - ch / 2}px`, width: `${cw}px`, height: `${ch}px`,
            '--rot': `${slot.rot}deg`, '--from-x': `${deckX - slot.x}px`, '--from-y': `${deckY - slot.y}px`,
            '--draw-delay': `${(order ?? 0) * 90}ms`, zIndex: selected ? 20 : 10 + i,
          } as CSSProperties;
          return (
            <div
              key={c.id}
              className={`bt-card ${selected ? 'is-selected' : ''} ${order !== undefined ? (reducedMotion ? 'is-drawn-fade' : 'is-drawn') : 'is-unseen'}`}
              style={style}
              role="button"
              tabIndex={visible ? 0 : -1}
              aria-pressed={selected}
              aria-disabled={!interactive}
              aria-label={cardAriaLabel(def, blocked)}
              data-card-id={c.id}
              data-spell={def.key}
              data-blocked={blocked ?? undefined}
              onClick={() => click(c.id)}
              onKeyDown={(e) => key(c.id, e)}
              onContextMenu={(e) => { e.preventDefault(); onDetail(c.id); }}
              onPointerDown={(e) => startPress(c.id, e)}
              onPointerUp={endPress}
              onPointerLeave={endPress}
              onPointerCancel={endPress}
            >
              <SpellCardFace card={def} blocked={blocked} selected={selected} compact={compact} shimmer={shimmer} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
