'use client';

import { useState, type FormEvent } from 'react';
import { KeyRound } from 'lucide-react';
import styles from './organizer-account.module.css';

export default function OrganizerAccount({ slug, email }: { slug: string; email: string | null }) {
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ message: string; success: boolean } | null>(null);
  const loginUrl = `/conta?continuar=${encodeURIComponent(`/${encodeURIComponent(slug)}/organizar?tab=account`)}`;

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!email || busy) return;

    const form = event.currentTarget;
    const values = new FormData(form);
    const currentPassword = String(values.get('currentPassword') ?? '').trim();
    const newPassword = String(values.get('newPassword') ?? '').trim();
    const confirmation = String(values.get('confirmation') ?? '').trim();
    if (newPassword !== confirmation) {
      setFeedback({ success: false, message: 'As novas palavras-passe devem coincidir.' });
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch('/api/auth/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const result = await response.json() as { ok?: boolean; error?: string };
      if (!response.ok || !result.ok) throw new Error(result.error || 'Não foi possível alterar a palavra-passe.');
      form.reset();
      setFeedback({ success: true, message: 'Palavra-passe da conta alterada.' });
    } catch (failure) {
      setFeedback({ success: false, message: failure instanceof Error ? failure.message : 'Não foi possível alterar a palavra-passe.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="settings-card" aria-labelledby="organizer-account-title">
      <div className="setting-icon"><KeyRound size={21} aria-hidden="true" /></div>
      <h1 id="organizer-account-title" className={styles.title}>Minha conta</h1>
      {email ? (
        <>
          <p>Altera a palavra-passe que usas para entrar com <strong className={styles.email}>{email}</strong>.</p>
          <form className={styles.form} onSubmit={changePassword}>
            <input type="text" name="username" value={email} autoComplete="username" readOnly className={styles.username}
              tabIndex={-1} aria-hidden="true" />
            <label className="field">
              Palavra-passe atual da conta
              <input type="password" name="currentPassword" autoComplete="current-password" required disabled={busy} />
            </label>
            <div className="field">
              <label htmlFor="organizer-new-password">Nova palavra-passe</label>
              <input id="organizer-new-password" type="password" name="newPassword" autoComplete="new-password"
                required minLength={6} aria-describedby="organizer-new-password-help" disabled={busy} />
              <small id="organizer-new-password-help" className={styles.hint}>Usa pelo menos 6 caracteres.</small>
            </div>
            <label className="field">
              Confirmar nova palavra-passe
              <input type="password" name="confirmation" autoComplete="new-password" required minLength={6} disabled={busy} />
            </label>
            {feedback && <p className={feedback.success ? styles.success : styles.error} role={feedback.success ? 'status' : 'alert'}>
              {feedback.message}
            </p>}
            <div className={styles.actions}>
              <button className="primary" type="submit" disabled={busy}>{busy ? 'A guardar…' : 'Alterar palavra-passe'}</button>
            </div>
          </form>
        </>
      ) : (
        <>
          <p>Estás a usar o PIN do evento. Entra com o email e a palavra-passe da tua conta para a poderes alterar.</p>
          <a className="primary" href={loginUrl}>Entrar com a conta pessoal</a>
        </>
      )}
    </section>
  );
}
