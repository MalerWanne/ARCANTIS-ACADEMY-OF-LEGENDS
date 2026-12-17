import { useId } from 'react';
import { Button, Frame } from '../../ui/components';
import { BUILD_VERSION } from '../../net/clientErrors';
import type { LoadFailure, LoadFailureKind } from './loadTasks';

const KIND_TEXT: Record<LoadFailureKind, string> = {
  timeout: 'Zeitüberschreitung',
  http: 'Abruf fehlgeschlagen',
  decode: 'Datei unlesbar',
  scene: 'Darstellung fehlgeschlagen',
};

/** Verständlicher Grund je Fehlerart – ohne Fachbegriffe, mit einem Hinweis, was hilft. */
export function failureReason(kind: LoadFailureKind): string {
  if (kind === 'timeout') return 'Ein Teil der Welt hat zu lange gebraucht. Vielleicht ist die Verbindung gerade langsam – ein neuer Versuch hilft oft.';
  if (kind === 'scene') return 'Die Spielgrafik konnte auf diesem Gerät nicht gestartet werden. Ein neuer Versuch hilft oft; sonst prüfe, ob die Hardwarebeschleunigung (WebGL) im Browser eingeschaltet ist.';
  if (kind === 'decode') return 'Ein Teil der Welt ist beschädigt angekommen und konnte nicht gelesen werden. Ein neuer Versuch lädt ihn frisch.';
  return 'Ein Teil der Welt konnte nicht vom Server geholt werden. Bitte prüfe deine Internetverbindung und versuche es erneut.';
}

/**
 * Fehlerseite statt schwarzem Bildschirm, wenn eine kritische Ladeaufgabe (eigene Figur, Kartendaten,
 * Spielgrafik-Modul) endgültig scheitert. Der Spielstand liegt auf dem Server und ist nicht betroffen.
 */
export function LoadError({ failure, onReload, onMenu }: {
  failure: Pick<LoadFailure, 'label' | 'kind' | 'attempts'>;
  onReload: () => void;
  onMenu: () => void;
}) {
  const titleId = useId();
  return (
    <div className="load-error" role="alertdialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="load-error-veil" aria-hidden="true" />
      <Frame variant="window" className="load-error-frame" as="div">
        <svg className="load-error-sigil" viewBox="0 0 48 48" aria-hidden="true">
          <path d="M24 3 L45 24 L24 45 L3 24 Z" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M24 10 L38 24 L24 38 L10 24 Z" fill="none" stroke="currentColor" strokeWidth="1" opacity="0.6" />
          <path d="M24 15 V27" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
          <circle cx="24" cy="32.5" r="1.8" fill="currentColor" />
        </svg>
        <h2 className="load-error-title" id={titleId}>Die Welt konnte nicht geladen werden</h2>
        <p className="load-error-reason">{failureReason(failure.kind)}</p>
        <p className="load-error-safe">Dein Fortschritt ist auf dem Server gespeichert und geht nicht verloren.</p>
        <div className="load-error-actions">
          <Button onClick={onReload} autoFocus>Erneut laden</Button>
          <Button variant="secondary" onClick={onMenu}>Zum Hauptmenü</Button>
        </div>
        <details className="load-error-details">
          <summary>Technische Details</summary>
          <dl className="summary">
            <dt>Asset</dt><dd>{failure.label}</dd>
            <dt>Fehlerart</dt><dd>{KIND_TEXT[failure.kind]} ({failure.kind})</dd>
            <dt>Versuche</dt><dd>{failure.attempts}</dd>
            <dt>Build</dt><dd>{BUILD_VERSION}</dd>
          </dl>
        </details>
      </Frame>
    </div>
  );
}
