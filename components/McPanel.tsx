'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CalendarDays, ClipboardList, Gamepad2, Mic2, Save } from 'lucide-react';
import { useLiveRefresh } from '@/hooks/use-live-refresh';
import { MC_BRIEF_LIMIT, type McBrief, type McPanelData } from '@/lib/mc-brief';
import LiveProgramHighlights from './LiveProgramHighlights';
import styles from './mc-panel.module.css';

const briefFields = [
  { id: 'instructions', label: 'Instruções do evento', icon: ClipboardList, placeholder: 'Ex. Confirmar com a equipa antes de anunciar os fogos.' },
  { id: 'activities', label: 'Brincadeiras', icon: Gamepad2, placeholder: 'Ex. Cada mesa escolhe uma resposta e o porta-voz regista o voto.' },
] as const;

export default function McPanel({ slug, onDirtyChange }: { slug: string; onDirtyChange: (dirty: boolean) => void }) {
  const endpoint = `/api/events/${encodeURIComponent(slug)}/mc`;
  const [data, setData] = useState<McPanelData | null>(null);
  const [draft, setDraft] = useState<McBrief | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async (signal: AbortSignal) => {
    const response = await fetch(endpoint, { cache: 'no-store', signal });
    const text = await response.text();
    let result: (McPanelData & { error?: string }) | null = null;
    try { result = JSON.parse(text) as McPanelData & { error?: string }; } catch {}
    if (!response.ok || !result) {
      throw new Error(result?.error || 'Não foi possível carregar a área do MC.');
    }
    if (!signal.aborted) setData(result);
  }, [endpoint]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).catch(failure => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Não foi possível carregar a área do MC.');
    });
    return () => controller.abort();
  }, [load]);

  useLiveRefresh(!busy, load);

  const dirty = !!draft && (draft.instructions !== data?.brief?.instructions || draft.activities !== data?.brief?.activities);
  const stale = !!draft && draft.revision !== data?.brief?.revision;
  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || busy || stale) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch(endpoint, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const text = await response.text();
      let result: { brief?: McBrief; error?: string } | null = null;
      try { result = JSON.parse(text) as { brief?: McBrief; error?: string }; } catch {}
      if (!response.ok || !result?.brief) throw new Error(result?.error || 'Não foi possível guardar.');
      setData(previous => previous ? { ...previous, brief: result.brief! } : previous);
      setDraft(null);
      setNotice('Área do MC atualizada.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível guardar.');
    } finally {
      setBusy(false);
    }
  }

  const programme = data?.programme;
  const current = programme?.live.current;
  const currentIndex = current ? programme?.items.findIndex(item =>
    item.time === current.time && item.title === current.title && item.description === current.description) : -1;
  const brief = draft ?? data?.brief;
  return (
    <div className={styles.panel}>
      <header className={styles.header}>
        <span className={styles.headerIcon}><Mic2 size={28} aria-hidden="true" /></span>
        <div>
          <h1>Área do MC</h1>
          {data?.eventName && <p>{data.eventName}</p>}
        </div>
      </header>

      {error && <p className={styles.alert} role="alert">{error}</p>}
      {notice && <p className={styles.notice} role="status">{notice}</p>}
      {!data && !error && <p role="status">A carregar…</p>}

      {programme && (
        <section className={styles.card} aria-labelledby="mc-programme-heading">
          <h2 id="mc-programme-heading"><CalendarDays size={20} aria-hidden="true" /> Programa da gala</h2>
          <LiveProgramHighlights state={programme.live} />
          {programme.items.length ? (
            <ol className={styles.schedule}>
              {programme.items.map((moment, index) => (
                <li key={index} aria-current={currentIndex === index ? 'step' : undefined}>
                  <time dateTime={moment.time}>{moment.time}</time>
                  <div><strong>{moment.title}</strong>{moment.description && <p>{moment.description}</p>}</div>
                </li>
              ))}
            </ol>
          ) : <p>O programa ainda está por publicar.</p>}
        </section>
      )}

      {brief && (data?.canEdit ? (
        <form onSubmit={save}>
          <div className={styles.briefGrid}>
            {briefFields.map(({ id, label, icon: Icon, placeholder }) => (
              <section className={styles.card} key={id}>
                <h2><label htmlFor={`mc-${id}`}><Icon size={20} aria-hidden="true" /> {label}</label></h2>
                <textarea id={`mc-${id}`} rows={7} value={brief[id]} maxLength={MC_BRIEF_LIMIT}
                  disabled={busy} placeholder={placeholder} onChange={event => {
                    setDraft({ ...brief, [id]: event.target.value });
                    setNotice('');
                  }} />
              </section>
            ))}
          </div>
          {stale && <p className={styles.alert} role="status">Há uma versão mais recente das instruções.</p>}
          <div className={styles.actions}>
            <button className="primary" type="submit" disabled={!dirty || busy || stale}><Save size={17} aria-hidden="true" /> Guardar para o MC</button>
            {draft && <button className="outline" type="button" disabled={busy} onClick={() => {
              if (dirty && !window.confirm('Descartar as alterações por guardar?')) return;
              setDraft(null);
              setError('');
            }}>{stale ? 'Usar versão guardada' : 'Descartar alterações'}</button>}
          </div>
        </form>
      ) : (
        <div className={styles.briefGrid}>
          {briefFields.map(({ id, label, icon: Icon }) => (
            <section className={styles.card} key={id} aria-labelledby={`mc-${id}`}>
              <h2 id={`mc-${id}`}><Icon size={20} aria-hidden="true" /> {label}</h2>
              <p className={styles.note}>{brief[id] || 'A organização ainda não adicionou conteúdo.'}</p>
            </section>
          ))}
        </div>
      ))}
    </div>
  );
}
