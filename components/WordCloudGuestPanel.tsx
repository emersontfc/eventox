'use client';

import { useState, type FormEvent } from 'react';
import { CheckCircle2, Cloud, Send } from 'lucide-react';
import { WORD_CLOUD_MAX_LENGTH } from '@/lib/word-cloud';

export default function WordCloudGuestPanel({ slug }: { slug: string }) {
  const [phrase, setPhrase] = useState('');
  const [sending, setSending] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!slug || sending || !phrase.trim()) return;
    setSending(true);
    setError('');
    setConfirmation('');
    try {
      const response = await fetch(`/api/games/${encodeURIComponent(slug)}/interactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'wordcloud', content: phrase.trim() }),
      });
      const data = await response.json().catch(() => ({})) as { status?: string; error?: string };
      if (!response.ok) throw new Error(data.error || 'Não foi possível enviar. Tenta novamente.');
      setPhrase('');
      setConfirmation(data.status === 'pendente'
        ? 'Frase enviada. Vai aparecer no ecrã depois de a organização aprovar.'
        : 'Frase registada na nuvem.');
    } catch (failure) {
      setError(failure instanceof TypeError ? 'Ligação indisponível. Tenta novamente.' :
        failure instanceof Error ? failure.message : 'Não foi possível enviar. Tenta novamente.');
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="w-full rounded-3xl border border-cyan-300/25 bg-slate-900 p-5 text-white shadow-2xl sm:p-7">
      <Cloud aria-hidden="true" size={28} className="mb-3 text-cyan-300" />
      <h1 className="text-2xl font-extrabold">Nuvem de Palavras</h1>
      <p className="mt-2 text-sm leading-relaxed text-slate-300">Como descreves esta noite? Partilha uma palavra ou uma frase curta.</p>
      <form onSubmit={submit} className="mt-5 space-y-3">
        <label htmlFor="word-cloud-phrase" className="block text-sm font-semibold">A tua frase</label>
        <textarea id="word-cloud-phrase" value={phrase} maxLength={WORD_CLOUD_MAX_LENGTH}
          onChange={event => { setPhrase(event.target.value); setConfirmation(''); }}
          placeholder="Ex. Uma noite para recordar" rows={3} required disabled={sending}
          className="w-full resize-y rounded-xl border border-slate-600 bg-slate-950 p-3 text-base outline-offset-2 focus-visible:outline-cyan-300" />
        <p className="text-right text-xs text-slate-400">{phrase.length}/{WORD_CLOUD_MAX_LENGTH}</p>
        {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
        {confirmation && <p role="status" className="flex items-start gap-2 rounded-xl bg-emerald-950 p-3 text-sm text-emerald-200">
          <CheckCircle2 size={17} className="shrink-0" /> {confirmation}
        </p>}
        <button type="submit" disabled={!slug || sending || !phrase.trim()}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-cyan-300 px-4 font-bold text-slate-950 disabled:opacity-50">
          <Send size={17} aria-hidden="true" /> {sending ? 'A enviar…' : 'Enviar frase'}
        </button>
      </form>
    </section>
  );
}
