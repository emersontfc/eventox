'use client';

import { useEffect, useRef, useState } from 'react';
import { BarChart3, Monitor, Pencil, Plus, Trash2 } from 'lucide-react';
import { pollStatusLabels, type LivePoll, type PollCommand } from '@/lib/live-voting';
import './live-polls.css';

type PollRequest =
  | { action: 'create'; title: string; options: string[] }
  | { action: 'update'; pollId: number; title: string; options: string[]; resetVotes: boolean }
  | { action: PollCommand; pollId: number };

const commandErrors = 'Não foi possível guardar a votação.';

export default function PollOperatorPanel({ slug }: { slug: string }) {
  const endpoint = `/api/games/${encodeURIComponent(slug)}/polls`;
  const [polls, setPolls] = useState<LivePoll[] | null>(null);
  const [title, setTitle] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [resetVotes, setResetVotes] = useState(false);
  const questionInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [syncError, setSyncError] = useState(false);
  const [feedback, setFeedback] = useState('');
  const requestId = useRef(0);
  const editing = polls?.find(poll => poll.id === editingId);
  const editingHasVotes = (editing?.totalVotes ?? 0) > 0;
  const hasOpenPoll = polls?.some(poll => poll.status === 'open' && poll.active) ?? false;

  useEffect(() => {
    if (busy) return;
    let request: AbortController | null = null;
    async function update() {
      if (document.visibilityState === 'hidden' || request) return;
      const id = ++requestId.current;
      request = new AbortController();
      try {
        const response = await fetch(`${endpoint}?manage=1`, { cache: 'no-store', signal: request.signal });
        if (!response.ok) throw new Error('Não foi possível carregar as votações.');
        const data = await response.json() as { polls: LivePoll[] };
        if (id === requestId.current) {
          setPolls(data.polls);
          setSyncError(false);
        }
      } catch {
        if (id === requestId.current) setSyncError(true);
      } finally {
        request = null;
      }
    }

    void update();
    const interval = window.setInterval(update, 3000);
    document.addEventListener('visibilitychange', update);
    return () => {
      ++requestId.current;
      request?.abort();
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', update);
    };
  }, [endpoint, busy]);

  function resetForm() {
    setEditingId(null);
    setTitle('');
    setOptions(['', '']);
    setResetVotes(false);
  }

  function edit(poll: LivePoll) {
    setEditingId(poll.id);
    setTitle(poll.title);
    setOptions(poll.options.map(option => option.label));
    setResetVotes(false);
    setError('');
    setFeedback('');
    questionInput.current?.focus();
  }

  async function send(body: PollRequest) {
    if (busy) return;
    setBusy(true);
    setError('');
    setFeedback('');
    ++requestId.current;
    try {
      const response = await fetch(endpoint, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const data = await response.json() as { polls: LivePoll[]; error?: string };
      if (!response.ok) throw new Error(data.error || commandErrors);
      setPolls(data.polls);
      if (body.action === 'create' || body.action === 'update' || (body.action === 'delete' && body.pollId === editingId)) {
        resetForm();
      }
      if (body.action === 'delete') setDeleteId(null);
      const notices: Record<typeof body.action, string> = {
        create: 'Rascunho guardado.',
        update: 'Alterações guardadas.',
        open: 'Votação aberta aos convidados.',
        close: 'Votação encerrada.',
        reveal: 'Resultados publicados.',
        project: 'Votação enviada para o ecrã.',
        delete: 'Votação eliminada.',
      };
      setFeedback(notices[body.action]);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : commandErrors);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="live-poll-operator" aria-label="Gerir votações">
      <div className="live-poll-heading"><BarChart3 size={22} aria-hidden="true" /><h2>Votações</h2></div>
      <p>Usa «Enviar para o ecrã» para mostrar a pergunta e as opções. Abre a votação quando quiseres receber votos pelo convite pessoal.</p>
      {error && <p className="live-poll-error" role="alert">{error}</p>}
      {syncError && <p className="live-poll-error" role="status">Não foi possível atualizar as votações.</p>}
      {feedback && <p className="live-poll-confirmed" role="status">{feedback}</p>}
      <div className="live-poll-operator-layout">
        <form className="live-poll-operator-card" onSubmit={event => {
          event.preventDefault();
          void send(editingId === null ? { action: 'create', title, options } :
            { action: 'update', pollId: editingId, title, options, resetVotes });
        }}>
          <h3>{editingId === null ? 'Nova votação' : 'Editar votação'}</h3>
          <label>Pergunta
            <input ref={questionInput} required maxLength={140} value={title} placeholder="Que música ouvimos a seguir?"
              disabled={busy} onChange={event => setTitle(event.target.value)} />
          </label>
          {options.map((option, index) => (
            <div className="live-poll-option-field" key={index}>
              <label>Opção {index + 1}
                <input required maxLength={80} value={option} disabled={busy}
                  onChange={event => setOptions(previous =>
                    previous.map((value, position) => position === index ? event.target.value : value))} />
              </label>
              {options.length > 2 && (
                <button type="button" className="live-poll-secondary" aria-label={`Retirar opção ${index + 1}`}
                  disabled={busy} onClick={() => setOptions(previous => previous.filter((_, position) => position !== index))}>
                  <Trash2 size={16} />
                </button>
              )}
            </div>
          ))}
          {editingHasVotes && <label className="live-poll-reset">
            <input type="checkbox" checked={resetVotes} disabled={busy} onChange={event => setResetVotes(event.target.checked)} />
            Apagar os votos existentes e voltar a rascunho ao alterar a votação.
          </label>}
          <div className="live-poll-actions">
            <button className="live-poll-secondary" type="button" disabled={busy || options.length >= 6}
              onClick={() => setOptions(previous => [...previous, ''])}><Plus size={16} /> Opção</button>
            <button className="live-poll-primary" type="submit" disabled={busy || (editingHasVotes && !resetVotes)}>
              {editingId === null ? 'Guardar rascunho' : 'Guardar alterações'}
            </button>
            {editingId !== null && <button className="live-poll-secondary" type="button" disabled={busy} onClick={resetForm}>
              Cancelar edição
            </button>}
          </div>
        </form>

        <div className="live-poll-list">
          {!polls && <p>A carregar votações…</p>}
          {polls?.length === 0 && <p>Ainda não há votações.</p>}
          {polls?.map(poll => (
            <article className="live-poll-operator-card" key={poll.id} data-active={poll.active}>
              <div className="live-poll-title-row">
                <h3>{poll.title}</h3><span>{pollStatusLabels[poll.status]}</span>
              </div>
              <ul className="live-poll-options-summary">
                {poll.options.map(option => (
                  <li key={option.id}><span>{option.label}</span><strong>{option.votes}</strong></li>
                ))}
              </ul>
              {poll.status !== 'draft' && <p>{poll.totalVotes} {poll.totalVotes === 1 ? 'voto' : 'votos'}</p>}
              <div className="live-poll-actions">
                {poll.status === 'draft' && (
                  <button type="button" className="live-poll-primary" disabled={busy || hasOpenPoll}
                    onClick={() => void send({ action: 'open', pollId: poll.id })}>Abrir votação</button>
                )}
                {poll.active && poll.status === 'open' && <button type="button" className="live-poll-primary" disabled={busy}
                  onClick={() => void send({ action: 'close', pollId: poll.id })}>Encerrar votação</button>}
                {poll.active && poll.status === 'closed' && <button type="button" className="live-poll-primary" disabled={busy}
                  onClick={() => void send({ action: 'reveal', pollId: poll.id })}>Publicar resultados</button>}
                <button type="button" className="live-poll-secondary" disabled={busy}
                  onClick={() => void send({ action: 'project', pollId: poll.id })}>
                  <Monitor size={16} aria-hidden="true" /> Enviar para o ecrã
                </button>
                <button type="button" className="live-poll-secondary" disabled={busy} onClick={() => edit(poll)}>
                  <Pencil size={16} aria-hidden="true" /> Editar
                </button>
                <button type="button" className="live-poll-secondary" disabled={busy} aria-expanded={deleteId === poll.id}
                  onClick={() => setDeleteId(poll.id)}>
                  <Trash2 size={16} aria-hidden="true" /> Eliminar
                </button>
              </div>
              {deleteId === poll.id && (
                <div className="live-poll-delete">
                  <p>Eliminar esta votação e todos os seus votos?</p>
                  <div className="live-poll-actions">
                    <button type="button" className="live-poll-secondary" disabled={busy} onClick={() => setDeleteId(null)}>Cancelar</button>
                    <button type="button" className="live-poll-secondary live-poll-error" disabled={busy}
                      onClick={() => void send({ action: 'delete', pollId: poll.id })}>Confirmar eliminação</button>
                  </div>
                </div>
              )}
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
