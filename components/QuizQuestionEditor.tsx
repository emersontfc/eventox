'use client';

import { useState } from 'react';

type QuestionInput = {
  id?: number;
  title: string;
  options: string[];
  correctAnswer: string;
  timeLimit: number;
  points: number;
  explanation?: string;
};

const blank: QuestionInput = {
  title: '', options: ['', ''], correctAnswer: '0', timeLimit: 20, points: 1000, explanation: '',
};
const field = 'w-full rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-white';

export default function QuizQuestionEditor({
  slug, gameId, question, onSaved, onCancel,
}: {
  slug: string;
  gameId: number;
  question?: QuestionInput;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(question ?? blank);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(`/api/games/${encodeURIComponent(slug)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: draft.id ? 'update-question' : 'add-question', gameId, questionData: draft }),
      });
      if (!response.ok) {
        const data = await response.json() as { error?: string };
        throw new Error(data.error || 'Não foi possível guardar a pergunta.');
      }
      onSaved();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível guardar a pergunta.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-4 rounded-xl border border-white/15 bg-slate-950/60 p-4" onSubmit={save}>
      <h5 className="font-semibold text-white">{draft.id ? 'Editar pergunta' : 'Nova pergunta'}</h5>
      {error && <p role="alert" className="text-rose-300">{error}</p>}
      <fieldset disabled={busy} className="space-y-4">
        <label className="block">Pergunta
          <input className={field} required maxLength={160} value={draft.title}
            onChange={event => setDraft({ ...draft, title: event.target.value })} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          {draft.options.map((value, index) => (
            <label key={index}>Opção {index + 1}
              <input required className={field} maxLength={100} value={value}
                onChange={event => setDraft({ ...draft, options: draft.options.map((option, i) =>
                  i === index ? event.target.value : option) })} />
            </label>
          ))}
        </div>
        <div className="flex flex-wrap gap-3">
          {draft.options.length < 4 && (
            <button type="button" className="studio-control"
              onClick={() => setDraft({ ...draft, options: [...draft.options, ''] })}>Adicionar opção</button>
          )}
          {draft.options.length > 2 && (
            <button type="button" className="studio-control" onClick={() => setDraft({
              ...draft, options: draft.options.slice(0, -1),
              correctAnswer: Number(draft.correctAnswer) === draft.options.length - 1 ? '0' : draft.correctAnswer,
            })}>Retirar última opção</button>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label>Resposta certa
            <select className={field} value={draft.correctAnswer}
              onChange={event => setDraft({ ...draft, correctAnswer: event.target.value })}>
              {draft.options.map((_, i) => <option key={i} value={i}>Opção {i + 1}</option>)}
            </select>
          </label>
          <label>Tempo (segundos)
            <input className={field} type="number" required min={5} max={120} value={draft.timeLimit}
              onChange={event => setDraft({ ...draft, timeLimit: Number(event.target.value) })} />
          </label>
          <label>Pontos
            <input className={field} type="number" required min={100} max={5000} value={draft.points}
              onChange={event => setDraft({ ...draft, points: Number(event.target.value) })} />
          </label>
        </div>
        <label className="block">Explicação (opcional)
          <input className={field} maxLength={250} value={draft.explanation ?? ''}
            onChange={event => setDraft({ ...draft, explanation: event.target.value })} />
        </label>
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <button className="studio-control studio-accent" type="submit" disabled={busy}>Guardar pergunta</button>
        <button className="studio-control" type="button" onClick={onCancel} disabled={busy}>Cancelar</button>
      </div>
    </form>
  );
}
