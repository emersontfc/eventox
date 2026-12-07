'use client';

import { useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowUp, ArrowUpRight, BookOpen, Search, X } from 'lucide-react';
import type { GuideChapter } from '@/lib/event-guide';
import styles from './guide.module.css';

function normalize(term: string) {
  return term.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt');
}

export default function EventGuide({ event, chapters, staff }: {
  event: { slug: string; title: string };
  chapters: GuideChapter[];
  staff: boolean;
}) {
  const [query, setQuery] = useState('');
  const base = `/${encodeURIComponent(event.slug)}`;
  const words = normalize(query).match(/[\p{L}\p{N}]+/gu) ?? [];
  const filtered = words.length ? chapters.flatMap(chapter => {
    const topics = chapter.topics.filter(topic => {
      const content = normalize([chapter.title, topic.title, topic.description, ...(topic.steps ?? []), ...(topic.keywords ?? [])].join(' '));
      return words.every(word => content.includes(word));
    });
    return topics.length ? [{ ...chapter, topics }] : [];
  }) : chapters;
  const topicCount = filtered.reduce((total, chapter) => total + chapter.topics.length, 0);

  return (
    <div className={styles.page} id="topo">
      <header className={styles.topbar}>
        <div className={styles.topbarInner}>
          <a href={base} className={styles.back}><ArrowLeft size={17} aria-hidden="true" /> Voltar ao convite</a>
          <a href={staff ? `${base}/organizar` : `/conta?continuar=${encodeURIComponent(`${base}/docs`)}`} className={styles.account}>
            {staff ? 'Abrir painel' : 'Entrar como equipa'}<ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </div>
      </header>
      <main>
        <header className={styles.hero}>
          <div className={styles.heroInner}>
            <div className={styles.eventName}><BookOpen size={17} aria-hidden="true" />{event.title}</div>
            <h1>Guia do evento</h1>
            <p>{staff ? 'Consulta os passos para receber os convidados, coordenar a equipa e pôr o evento no ar.'
              : 'Confirma a tua presença, encontra a tua mesa e descobre como participar durante a festa.'}</p>
            <div className={styles.quickLinks}>
              <a href="#convidados" onClick={() => setQuery('')}>Para convidados <ArrowDown size={16} aria-hidden="true" /></a>
              {staff && <a href="#equipa" onClick={() => setQuery('')}>Para a equipa <ArrowDown size={16} aria-hidden="true" /></a>}
            </div>
          </div>
        </header>

        <div className={styles.layout}>
          <aside className={styles.sidebar} aria-label="Pesquisa e índice do guia">
            <label className={styles.searchLabel} htmlFor="event-guide-query">Pesquisar neste guia</label>
            <div className={styles.search}>
              <Search size={17} aria-hidden="true" />
              <input id="event-guide-query" type="search" value={query} onChange={event => setQuery(event.target.value)}
                placeholder={staff ? 'Projetor, pedidos…' : 'Mesa, votação…'} />
              {query && <button type="button" aria-label="Limpar pesquisa" onClick={() => setQuery('')}><X size={16} aria-hidden="true" /></button>}
            </div>
            {filtered.length > 0 && (
              <nav className={styles.index} aria-label="Índice do guia">
                <h2>Conteúdo</h2>
                {filtered.map(chapter => <a key={chapter.id} href={`#${chapter.id}`}>{chapter.title}</a>)}
              </nav>
            )}
          </aside>

          <div className={styles.content}>
            {words.length > 0 && (
              <p className={styles.resultCount} role="status">{topicCount === 1 ? '1 tópico encontrado' : `${topicCount} tópicos encontrados`}</p>
            )}
            {!topicCount && (
              <div className={styles.empty}>
                <h2>Nenhum tópico encontrado</h2>
                <p>Experimenta pesquisar por uma palavra mais curta.</p>
                <button type="button" onClick={() => setQuery('')}>Ver todos os tópicos</button>
              </div>
            )}
            {filtered.map(chapter => (
              <section key={chapter.id} id={chapter.id} aria-labelledby={`titulo-${chapter.id}`} className={styles.chapter}>
                <h2 id={`titulo-${chapter.id}`}>{chapter.title}</h2>
                <div className={styles.topics}>
                  {chapter.topics.map(topic => (
                    <article className={styles.topic} key={topic.title}>
                      <h3>{topic.title}</h3>
                      <p>{topic.description}</p>
                      {topic.steps && <ul>{topic.steps.map(step => <li key={step}>{step}</li>)}</ul>}
                      {Boolean(topic.links?.length) && (
                        <div className={styles.topicLinks}>
                          {topic.links?.map(link => (
                            <a key={link.href} href={base + link.href}>{link.label}<ArrowUpRight size={14} aria-hidden="true" /></a>
                          ))}
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            ))}
            <a className={styles.toTop} href="#topo"><ArrowUp size={15} aria-hidden="true" /> Voltar ao início</a>
          </div>
        </div>
      </main>
    </div>
  );
}
