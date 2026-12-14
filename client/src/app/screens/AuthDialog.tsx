import { useState, type FormEvent } from 'react';
import { Api, ApiError } from '../../net/api';
import { useSession } from '../../state/session';
import { Modal } from '../../ui/Modal';
import { Button, Field } from '../../ui/components';
import { audio } from '../../audio/engine';

export function AuthDialog({ mode, onDone }: { mode: 'login' | 'register'; onDone: () => void }) {
  const { openAuth, setAccount } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [totp, setTotp] = useState('');
  const [needsTotp, setNeedsTotp] = useState(false);
  const isRegister = mode === 'register';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setMessage(null);
    try {
      const res = isRegister ? await Api.register(email, password, terms) : await Api.login(email, password, needsTotp ? totp : undefined);
      audio.click('confirm');
      setAccount(res.account);
      openAuth(null);
      onDone();
    } catch (err) {
      audio.click('error');
      if (err instanceof ApiError && (err.code === 'totp_required' || err.code === 'totp_invalid')) {
        // Passwort war korrekt; der Server verlangt den zweiten Faktor.
        if (needsTotp) setErrors({ totp: err.message });
        else setMessage(err.message);
        setNeedsTotp(true);
        setTotp('');
      } else if (err instanceof ApiError) {
        setErrors(err.fieldErrors);
        if (Object.keys(err.fieldErrors).length === 0 || err.code !== 'validation') setMessage(err.message);
      } else {
        setMessage('Unbekannter Fehler.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={isRegister ? 'Registrieren' : 'Anmelden'} onClose={() => openAuth(null)}>
      <form className="auth-form" onSubmit={submit} noValidate>
        <p className="auth-intro">{isRegister ? 'Ein Account kann mehrere Magier beherbergen. Deine E-Mail-Adresse sieht niemand außer dir.' : 'Willkommen zurück in Arcantis.'}</p>
        <Field label="E-Mail-Adresse" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email} required />
        <Field label="Passwort" type="password" autoComplete={isRegister ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password}
          hint={isRegister ? 'Mindestens 10 Zeichen. Ein Satz aus mehreren Wörtern ist leicht zu merken und schwer zu erraten.' : undefined} required />
        {needsTotp && !isRegister && (
          <Field label="Code aus der Authenticator-App" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]*"
            value={totp} onChange={(e) => setTotp(e.target.value.replace(/\D/g, ''))} error={errors.totp} autoFocus required />
        )}
        {isRegister && (
          <label className={`check ${errors.terms ? 'has-error' : ''}`}>
            <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
            <span>Ich akzeptiere die Spielregeln und habe den Datenschutzhinweis gelesen.</span>
          </label>
        )}
        {errors.terms && <p className="field-error" role="alert">{errors.terms}</p>}
        {message && <p className="panel-error" role="alert">{message}</p>}
        <Button type="submit" size="lg" busy={busy}>{isRegister ? 'Account erstellen' : 'Anmelden'}</Button>
        <p className="auth-switch">
          {isRegister ? 'Schon einen Account?' : 'Neu in Arcantis?'}{' '}
          <button type="button" className="link" onClick={() => openAuth(isRegister ? 'login' : 'register')}>{isRegister ? 'Anmelden' : 'Registrieren'}</button>
        </p>
      </form>
    </Modal>
  );
}
