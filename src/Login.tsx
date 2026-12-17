import { useState } from 'react';
import type { FormEvent } from 'react';
import { api, ApiError } from './api.ts';
import { LANGUAGES, setLang, useLang, useT } from './i18n.ts';

export function Login({ onSuccess }: { onSuccess: () => void }) {
  const t = useT();
  const lang = useLang((s) => s.lang);
  const [password, setPassword] = useState('');
  // The HTTP error status rather than ready text: the message follows the current language, even after it changes.
  const [error, setError] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    try {
      await api.post('/login', { password });
      onSuccess();
    } catch (err) {
      setError(err instanceof ApiError ? err.status : -1);
      setBusy(false);
    }
  };

  const message =
    error === 401
      ? t.wrongPassword
      : error === 429
        ? t.tooManyAttempts
        : error === 0
          ? t.noConnection
          : t.loginFailed;

  return (
    <main className="login">
      <form onSubmit={submit}>
        <h1>Northstar Boards</h1>
        <label htmlFor="password">{t.password}</label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error !== null && <p className="form-error">{message}</p>}
        <button className="primary" type="submit" disabled={busy || !password}>
          {t.logIn}
        </button>
        <div className="lang-switch" role="group" aria-label={t.language}>
          {LANGUAGES.map((l) => (
            <button
              key={l.code}
              type="button"
              className="ghost"
              lang={l.code}
              aria-pressed={lang === l.code}
              onClick={() => setLang(l.code)}
            >
              {l.name}
            </button>
          ))}
        </div>
      </form>
    </main>
  );
}
