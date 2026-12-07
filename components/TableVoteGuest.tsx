'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Vote } from 'lucide-react';
import { useLiveRefresh } from '@/hooks/use-live-refresh';
import { pollOptionLetter, type TableGuestPoll } from '@/lib/live-voting';
import './live-polls.css';

export default function TableVoteGuest({ slug }: { slug: string }) {
  const endpoint = `/api/games/${encodeURIComponent(slug)}/polls`;
  const [ballot, setBallot] = useState<TableGuestPoll | null>(null);
  const [input, setInput] = useState('');
  const [code, setCode] = useState('');
  const [selection, setSelection] = useState<{ pollId: number; optionId: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const readBallot = useCallback(async (tableCode: string, signal?: AbortSignal) => {
    const response = await fetch(`${endpoint}?table=1`, {
      cache: 'no-store', signal, headers: tableCode ? { 'x-eventox-table-code': tableCode } : {},
    });
    const data = await response.json() as TableGuestPoll & { error?: string };
    if (!response.ok) throw new Error(data.error || 'Não foi possível carregar a votação.');
    return data;
  }, [endpoint]);

  useEffect(() => {
    const controller = new AbortController();
    const shared = new URLSearchParams(window.location.hash.slice(1)).get('mesa') || '';
    setInput(shared);
    setBusy(true);
    readBallot(shared, controller.signal).then(data => {
      if (!controller.signal.aborted) {
        setCode(shared);
        setBallot(data);
      }
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failure.message);
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false);
    });
    return () => controller.abort();
  }, [readBallot]);

  const refresh = useCallback(async (signal: AbortSignal) => {
    const data = await readBallot(code, signal);
    if (!signal.aborted) setBallot(data);
  }, [code, readBallot]);
  useLiveRefresh(!busy, refresh);

  async function identify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const tableCode = input.trim();
    if (busy || !tableCode) return;
    setBusy(true);
    setError('');
    try {
      setBallot(await readBallot(tableCode));
      setCode(tableCode);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível abrir a mesa.');
    } finally {
      setBusy(false);
    }
  }

  const poll = ballot?.poll;
  const table = ballot?.table;
  const selected = selection && selection.pollId === poll?.id && poll?.options.some(option => option.id === selection.optionId)
    ? selection.optionId : null;
  const votedOption = poll?.options.find(option => option.id === table?.optionId);

  async function vote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !poll || selected === null || !code) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-eventox-table-code': code },
        body: JSON.stringify({ action: 'guest-table-vote', pollId: poll.id, optionId: selected }),
      });
      const data = await response.json() as TableGuestPoll & { error?: string };
      if (!response.ok) throw new Error(data.error || 'Não foi possível registar o voto.');
      setBallot(data);
      setSelection(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível registar o voto.');
    } finally {
      setBusy(false);
    }
  }

  function changeTable() {
    setCode('');
    setInput('');
    setSelection(null);
    setError('');
    setBallot(data => data ? { ...data, table: null } : null);
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  return (
    <main className="table-vote-page">
      <section className="live-poll-guest">
        <div className="live-poll-heading"><Vote size={24} aria-hidden="true" /><h1>Votar por mesa</h1></div>
        {error && <p role="alert" className="live-poll-error">{error}</p>}
        {table ? (
          <div className="table-vote-identity">
            <strong>{table.name}</strong>
            <button type="button" className="live-poll-secondary" disabled={busy} onClick={changeTable}>Trocar de mesa</button>
          </div>
        ) : (
          <form onSubmit={identify} className="table-vote-code">
            <p>Uma pessoa vota pela mesa. Pede o código à organização.</p>
            <label htmlFor="table-vote-code">Código da mesa</label>
            <input id="table-vote-code" value={input} required maxLength={14} autoCapitalize="characters"
              autoComplete="off" spellCheck={false} disabled={busy} onChange={event => setInput(event.target.value.toUpperCase())} />
            <button type="submit" className="live-poll-primary" disabled={busy || !input.trim()}>Continuar</button>
          </form>
        )}
        {!ballot && busy && <p role="status">A carregar votação…</p>}
        {ballot && !poll && <p role="status">Ainda não há votação por mesas. A página atualiza automaticamente.</p>}
        {poll && (
          <section className="table-vote-question">
            <h2>{poll.title}</h2>
            {votedOption && <p role="status" className="live-poll-confirmed">
              <CheckCircle2 size={18} aria-hidden="true" /> Voto registado. A mesa escolheu «{votedOption.label}».
            </p>}
            {poll.status === 'open' && table && !votedOption && (
              <form onSubmit={vote}>
                <fieldset disabled={busy} className="live-poll-options">
                  <legend>Escolhe uma resposta para a tua mesa</legend>
                  {poll.options.map((option, index) => (
                    <label key={option.id}>
                      <input type="radio" name={`table-poll-${poll.id}`} checked={option.id === selected}
                        onChange={() => setSelection({ pollId: poll.id, optionId: option.id })} />
                      <b aria-hidden="true">{pollOptionLetter(index)}</b> {option.label}
                    </label>
                  ))}
                </fieldset>
                <button className="live-poll-primary" type="submit" disabled={busy || selected === null}>Confirmar voto</button>
              </form>
            )}
            {poll.status === 'closed' && <p role="status">Votação encerrada. Aguarda os resultados.</p>}
            {poll.status === 'revealed' && (
              <div className="live-poll-results">
                <h3>Resultados</h3>
                <ul>{poll.options.map(option => (
                  <li key={option.id}><div><strong>{option.label}</strong>
                    <span>{option.votes} {option.votes === 1 ? 'mesa' : 'mesas'}</span></div></li>
                ))}</ul>
              </div>
            )}
          </section>
        )}
      </section>
    </main>
  );
}
