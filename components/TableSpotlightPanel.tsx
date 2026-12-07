'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Mic2, Radio, Square, Video } from 'lucide-react';
import { useLiveRefresh } from '@/hooks/use-live-refresh';
import { tableSpotlightPrompts, type SpotlightTable, type TableSpotlight } from '@/lib/table-spotlight';
import TableSpotlightStage from './TableSpotlightStage';
import styles from './table-spotlight.module.css';

export default function TableSpotlightPanel({ slug, live, emergency, onUpdate, onCamera }: {
  slug: string;
  live: TableSpotlight | null;
  emergency: boolean;
  onUpdate: () => Promise<void>;
  onCamera: (name: string) => void;
}) {
  const [tables, setTables] = useState<SpotlightTable[] | null>(null);
  const [tableId, setTableId] = useState('');
  const [prompt, setPrompt] = useState(tableSpotlightPrompts[0]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tablesError, setTablesError] = useState('');
  const endpoint = `/api/screen/${encodeURIComponent(slug)}/table-spotlight`;
  const table = tables?.find(option => String(option.id) === tableId);

  const loadTables = useCallback(async (signal: AbortSignal) => {
    try {
      const result = await fetch(endpoint, { signal, cache: 'no-store' });
      const data = await result.json() as { tables?: SpotlightTable[]; error?: string };
      if (signal.aborted) return;
      if (!result.ok || !data.tables) throw new Error(data.error || 'Não foi possível carregar as mesas.');
      setTables(data.tables);
      setTablesError('');
    } catch (failure) {
      if (!signal.aborted) setTablesError(failure instanceof Error ? failure.message : 'Não foi possível carregar as mesas.');
    }
  }, [endpoint]);

  useEffect(() => {
    const controller = new AbortController();
    void loadTables(controller.signal);
    return () => controller.abort();
  }, [loadTables]);
  useLiveRefresh(!busy, loadTables);

  async function send(body: { action: 'publish'; tableId: number; prompt: string } | { action: 'stop'; id: string }) {
    setBusy(true);
    setError('');
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error || 'Não foi possível atualizar o projetor.');
      await onUpdate();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível atualizar o projetor.');
    } finally {
      setBusy(false);
    }
  }

  function publish(event: FormEvent) {
    event.preventDefault();
    if (table && !busy && !emergency) void send({ action: 'publish', tableId: table.id, prompt });
  }

  return (
    <section className={styles.panel} aria-labelledby="table-spotlight-heading">
      <header className={styles.panelHeader}>
        <h2 id="table-spotlight-heading"><Mic2 size={21} aria-hidden="true" /> Mesa no Ar</h2>
        {live && <span className={styles.onAir} role="status">No ar · {live.table.name}</span>}
      </header>
      <div className={styles.workspace}>
        <form className={styles.form} onSubmit={publish}>
          {tablesError && <p className={styles.error} role="alert">{tablesError}</p>}
          {error && <p className={styles.error} role="alert">{error}</p>}
          <label>Mesa
            <select value={tableId} onChange={event => setTableId(event.target.value)} required>
              <option value="">{tablesError ? 'Mesas indisponíveis' : tables === null ? 'A carregar mesas…' : tables.length ? 'Escolher mesa' : 'Sem mesas configuradas'}</option>
              {tables?.map(option => <option value={option.id} key={option.id}>{option.name}</option>)}
            </select>
          </label>
          <label>Pergunta do MC (opcional)
            <textarea rows={2} value={prompt} maxLength={150} onChange={event => setPrompt(event.target.value)} />
          </label>
          <div className={styles.prompts} aria-label="Perguntas sugeridas">
            {tableSpotlightPrompts.map((option, index) => (
              <button key={option} type="button" aria-label={option} aria-pressed={option === prompt}
                onClick={() => setPrompt(option)}>Sugestão {index + 1}</button>
            ))}
          </div>
          {emergency && <p className={styles.error}>Encerra o aviso de emergência para lançares a mesa.</p>}
          <div className={styles.actions}>
            <button type="submit" className={styles.send} disabled={!table || busy || emergency}>
              <Radio size={15} aria-hidden="true" /> Enviar mesa para o ar
            </button>
            {live && <button type="button" disabled={busy || emergency} onClick={() => onCamera(live.table.name)}>
              <Video size={15} aria-hidden="true" /> Abrir Câmara Live
            </button>}
            {live && <button type="button" disabled={busy} onClick={() => void send({ action: 'stop', id: live.id })}>
              <Square size={14} aria-hidden="true" /> Encerrar Mesa no Ar
            </button>}
          </div>
        </form>
        <div className={styles.previewColumn}>
          <h3>Prévia</h3>
          <div className={styles.preview}>
            <TableSpotlightStage key={table?.id} spotlight={table ? { table, prompt: prompt.trim() } : null} />
          </div>
        </div>
      </div>
    </section>
  );
}
