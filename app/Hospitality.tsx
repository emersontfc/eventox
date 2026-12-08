'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown, ArrowUp, Check, ClipboardList, ExternalLink, GlassWater, Martini,
  Minus, Music2, Package, Play, Plus, Search, Trash2, UtensilsCrossed,
  X, Sandwich, Salad, CakeSlice, Wine, List, Eye, EyeOff, Pencil, Sparkles, User, Volume2, VolumeX
} from 'lucide-react';
import { emptyMenuSections, menuCategories, menuGroups, menuCategory, type CustomMenuSection, type MenuCategory, type MenuGroup } from '../lib/menu-categories';
import { useLiveRefresh } from '../hooks/use-live-refresh';
import EmbeddedMusicPlayer from '../components/EmbeddedMusicPlayer';

type Table = { id: number; name: string };
type Item = {
  id: number;
  name: string;
  category: string;
  description: string;
  stock: number;
  unit: string;
  available: boolean;
};
type Order = {
  id: number;
  tableId: number;
  guestId?: number | null;
  guestName?: string;
  itemId: number;
  quantity: number;
  status: string;
  note: string;
  createdAt: string;
};
type Song = {
  id: number;
  title: string;
  artist: string;
  url: string;
  position: number;
  status: string;
};
type GuestSummary = {
  id: number;
  name: string;
  tableId: number;
  seat: number;
  status?: string;
};
type Payload = { items: Item[]; orders: Order[]; songs: Song[]; guests?: GuestSummary[]; menuSections?: CustomMenuSection[] };
const emptyPayload: Payload = { items: [], orders: [], songs: [], guests: [] };

function playOrderChime(audio: AudioContext, start: number) {
  [659.25, 880, 1046.50].forEach((frequency, index) => {
    const onset = start + index * 0.13;
    const offset = onset + 0.26;
    const note = audio.createOscillator();
    const envelope = audio.createGain();
    note.type = 'triangle';
    note.frequency.value = frequency;
    envelope.gain.setValueAtTime(0.001, onset);
    envelope.gain.exponentialRampToValueAtTime(0.23, onset + 0.016);
    envelope.gain.exponentialRampToValueAtTime(0.001, offset);
    note.connect(envelope).connect(audio.destination);
    note.onended = () => {
      note.disconnect();
      envelope.disconnect();
    };
    note.start(onset);
    note.stop(offset);
  });
}

const categoryIcons = {
  entrada: Salad, prato_principal: UtensilsCrossed, salgado: Sandwich,
  doce: CakeSlice, bebida: GlassWater, cocktails: Martini, bar: Wine,
};

const blankItem: Item = {
  id: 0, name: '', category: 'prato_principal', description: '', stock: 0, unit: 'unidade', available: true,
};

const basketUnits = ['unidade', 'porção', 'prato', 'dose', 'buffet livre', 'fatia', 'tigela', 'travessa', 'garrafa', 'copo', 'taça', 'lata', 'litro'];

const blankSong: Song = { id: 0, title: '', artist: '', url: '', position: 0, status: 'fila' };
const orderStatus: Record<string, string> = {
  pendente: 'Pendente',
  preparacao: 'Em preparação',
  entregue: 'Entregue',
  cancelado: 'Cancelado',
};

export default function Hospitality({
  mode,
  initialOrderFilter = 'ativos',
  tables,
  guests: propGuests,
  slug = 'emerson',
}: {
  mode: 'menu' | 'orders' | 'playlist';
  initialOrderFilter?: string;
  tables: Table[];
  guests?: GuestSummary[];
  slug?: string;
}) {
  const [payload, setData] = useState<Payload | null>(null);
  const data = payload ?? emptyPayload;
  const menuSections = data.menuSections ?? emptyMenuSections;
  const categoryOptions = [...menuCategories, ...menuSections];
  const [soundEnabled, setSoundEnabled] = useState(false);
  const orderAudio = useRef<AudioContext | null>(null);
  const nextChimeAt = useRef(0);
  const latestOrder = useRef<{ slug: string; id: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [sectionEdit, setSectionEdit] = useState<{ id?: MenuCategory; label: string; group: MenuGroup } | null>(null);

  const handleDeleteSection = async (sectionId: MenuCategory, label: string) => {
    if (!confirm(`Eliminar a secção "${label}"?\n\nOs itens que estiverem nesta secção serão movidos para a categoria padrão do grupo.`)) {
      return;
    }
    if (await act({ action: 'section-delete', id: sectionId })) {
      if (category === sectionId) setCategory('todos');
      if (sectionEdit?.id === sectionId) setSectionEdit(null);
    }
  };
  const [itemEdit, setItemEdit] = useState<Item | null>(null);
  const [songEdit, setSongEdit] = useState<Song | null>(null);
  const [category, setCategory] = useState<MenuCategory | 'todos'>('todos');
  const [search, setSearch] = useState('');
  const [visibility, setVisibility] = useState('todos');
  const [selectedTable, setOrderTable] = useState(0);
  const [orderGuestId, setOrderGuestId] = useState<number>(0);
  const [orderCustomGuest, setOrderCustomGuest] = useState<string>('');
  const [orderItem, setOrderItem] = useState(0);
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');
  const [orderFilter, setOrderFilter] = useState(initialOrderFilter);
  const [selectedTableFilter, setSelectedTableFilter] = useState<number>(0);
  const [activePlayingSong, setActivePlayingSong] = useState<Song | null>(null);
  const [musicSearchQuery, setMusicSearchQuery] = useState('');
  const [musicSearchResults, setMusicSearchResults] = useState<Array<{
    id: string | number;
    title: string;
    artist: string;
    album?: string;
    artwork?: string;
    url?: string;
    previewUrl?: string;
  }>>([]);
  const [searchingMusic, setSearchingMusic] = useState(false);

  const runMusicSearch = async (queryText: string) => {
    const q = queryText.trim();
    if (q.length < 2) {
      setMusicSearchResults([]);
      return;
    }
    setSearchingMusic(true);
    try {
      const res = await fetch(`/api/music/search?q=${encodeURIComponent(q)}`, { cache: 'no-store' });
      if (res.ok) {
        const json = (await res.json()) as { results?: typeof musicSearchResults };
        setMusicSearchResults(json.results || []);
      }
    } catch {
      setMusicSearchResults([]);
    } finally {
      setSearchingMusic(false);
    }
  };

  const allGuests = useMemo(() => {
    if (data.guests && data.guests.length > 0) return data.guests;
    if (propGuests && propGuests.length > 0) return propGuests;
    return [];
  }, [data.guests, propGuests]);

  const selectedGuest = allGuests.find(guest => guest.id === orderGuestId);
  const requestedTable = selectedGuest?.tableId || selectedTable;
  const orderTable = tables.find(table => table.id === requestedTable)?.id ?? tables[0]?.id ?? 0;

  const tableGuests = useMemo(() => {
    return allGuests.filter((g) => Number(g.tableId) === Number(orderTable));
  }, [allGuests, orderTable]);

  const otherGuests = useMemo(() => {
    return allGuests.filter((g) => Number(g.tableId) !== Number(orderTable));
  }, [allGuests, orderTable]);

  const load = useCallback(async (signal?: AbortSignal) => {
    const res = await fetch('/api/hospitality?slug=' + encodeURIComponent(slug), { cache: 'no-store', signal });
    const json = (await res.json()) as Payload & { error?: string };
    if (!res.ok) throw new Error(json.error || 'Não foi possível carregar o serviço.');
    if (!signal?.aborted) setData(json);
  }, [slug]);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal)
      .catch(error => {
        if (!controller.signal.aborted) setError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [load]);

  useLiveRefresh(mode === 'orders' && !busy && !loading, load, soundEnabled);

  useEffect(() => {
    if (mode !== 'orders' || payload === null) return;
    const previous = latestOrder.current?.slug === slug ? latestOrder.current.id : null;
    let newest = previous ?? 0;
    let arrivals = 0;
    for (const { id } of payload.orders) {
      newest = Math.max(newest, id);
      if (previous !== null && id > previous) arrivals++;
    }
    latestOrder.current = { slug, id: newest };

    const audio = orderAudio.current;
    if (!audio || audio.state !== 'running') return;
    for (let i = 0; i < arrivals; i++) {
      const start = Math.max(audio.currentTime + 0.02, nextChimeAt.current);
      playOrderChime(audio, start);
      nextChimeAt.current = start + 0.64;
    }
  }, [mode, payload, slug]);

  useEffect(() => () => {
    const audio = orderAudio.current;
    orderAudio.current = null;
    if (audio) void audio.close().catch(() => {});
  }, []);

  const toggleOrderSound = async () => {
    if (orderAudio.current) {
      const audio = orderAudio.current;
      orderAudio.current = null;
      setSoundEnabled(false);
      void audio.close().catch(() => {});
      return;
    }

    let audio: AudioContext | undefined;
    try {
      audio = new AudioContext();
      orderAudio.current = audio;
      await audio.resume();
      if (orderAudio.current !== audio) return;
      const start = audio.currentTime + 0.02;
      playOrderChime(audio, start);
      nextChimeAt.current = start + 0.64;
      setSoundEnabled(true);
    } catch {
      if (audio && orderAudio.current !== audio) return;
      orderAudio.current = null;
      if (audio) void audio.close().catch(() => {});
      setError('Não foi possível ativar o som dos pedidos neste navegador.');
    }
  };

  const act = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const res = await fetch('/api/hospitality?slug=' + encodeURIComponent(slug), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = (await res.json()) as { error?: string; sectionId?: MenuCategory };
      if (!res.ok) throw Error(json.error);
      await load();
      setSuccess('Alterações guardadas com sucesso.');
      return json;
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Ocorreu um erro');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const products = useMemo(() => {
    const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt');
    const query = normalize(search.trim());
    return data.items.filter(item =>
      (category === 'todos' || menuCategory(item.category, menuSections).id === category) &&
      (visibility === 'todos' || (visibility === 'visiveis' ? item.available : !item.available)) &&
      normalize(`${item.name} ${item.description}`).includes(query));
  }, [data.items, category, search, visibility, menuSections]);

  const ordered = useMemo(() => {
    return data.orders
      .filter((o) => {
        const matchesStatus = orderFilter === 'todos'
          ? true
          : orderFilter === 'ativos'
          ? !['entregue', 'cancelado'].includes(o.status)
          : o.status === orderFilter;
        const matchesTable = selectedTableFilter === 0 || o.tableId === selectedTableFilter;
        return matchesStatus && matchesTable;
      })
      .sort((a, b) => b.id - a.id);
  }, [data.orders, orderFilter, selectedTableFilter]);

  const sortedSongs = [...data.songs].sort((a, b) => a.position - b.position || a.id - b.id);
  const available = data.items.filter((p) => p.available && p.stock > 0);
  const activeOrders = data.orders.filter((o) => !['entregue', 'cancelado'].includes(o.status)).length;

  const nameOf = (id: number) => data.items.find((p) => p.id === id)?.name || 'Produto removido';
  const tableOf = (id: number) => tables.find((t) => t.id === id)?.name || `Mesa ${id}`;

  const currentMeta = menuCategory(itemEdit?.category ?? blankItem.category, menuSections);
  const selectedCategory = category === 'todos' ? null : menuCategory(category, menuSections);
  const hasFilters = Boolean(search.trim()) || visibility !== 'todos';
  const counts = new Map<MenuCategory, number>();
  for (const item of data.items) {
    const id = menuCategory(item.category, menuSections).id;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }

  function addItem(initialCategory = selectedCategory?.id ?? 'prato_principal') {
    setItemEdit({ ...blankItem, category: initialCategory });
  }

  return (
    <div className="hospitality">
      {error && (
        <div className="error">
          {error}
          <button onClick={() => setError('')}>
            <X size={17} />
          </button>
        </div>
      )}
      {success && (
        <div className="h-success">
          {success}
          <button onClick={() => setSuccess('')}>
            <X size={16} />
          </button>
        </div>
      )}
      {loading && <p className="loading">A carregar informações…</p>}

      {mode === 'menu' && (
        <section className="menu-inventory">
          <header className="menu-inventory-head">
            <div>
              <h1>Cardápio e bar</h1>
              <p>Gere o stock e escolhe o que os convidados veem.</p>
            </div>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
              {data.items.length === 0 && (
                <button
                  type="button"
                  className="btn-seed-gala"
                  onClick={async () => {
                    if (confirm('Carregar a seleção recomendada de 15 itens gastronómicos de gala?')) {
                      await act({ action: 'load-gala-menu' });
                    }
                  }}
                >
                  <Sparkles size={16} /> Carregar Menu de Gala (15 itens)
                </button>
              )}
              <button className="outline" type="button" onClick={() => {
                setError('');
                setSectionEdit({ label: '', group: selectedCategory?.group ?? 'bebidas' });
              }}><Plus size={18} /> Adicionar secção</button>
              <button className="primary" type="button" onClick={() => addItem()}><Plus size={18} /> Adicionar item</button>
            </div>
          </header>

          <div className="menu-inventory-layout">
            <nav className="menu-index" aria-label="Categorias do cardápio">
              <button type="button" aria-pressed={category === 'todos'} onClick={() => setCategory('todos')}>
                <List size={17} aria-hidden="true" /><span>Todos os itens</span><b>{data.items.length}</b>
              </button>
              {menuGroups.map(group => (
                <div className="menu-index-group" key={group.id}>
                  <h2>{group.label}</h2>
                  {categoryOptions.filter(option => option.group === group.id).map(({ id, label }) => {
                    const Icon = id in categoryIcons ? categoryIcons[id as keyof typeof categoryIcons] :
                      group.id === 'bebidas' ? GlassWater : UtensilsCrossed;
                    const isCustom = id.startsWith('secao-');
                    if (!isCustom) {
                      return (
                        <button type="button" key={id} aria-pressed={category === id} onClick={() => setCategory(id)}>
                          <Icon size={17} aria-hidden="true" /><span>{label}</span><b>{counts.get(id) ?? 0}</b>
                        </button>
                      );
                    }
                    return (
                      <div className="menu-index-custom-row" key={id}>
                        <button type="button" aria-pressed={category === id} onClick={() => setCategory(id)}>
                          <Icon size={17} aria-hidden="true" /><span>{label}</span><b>{counts.get(id) ?? 0}</b>
                        </button>
                        <button
                          type="button"
                          className="menu-index-icon-btn"
                          title={`Editar secção ${label}`}
                          aria-label={`Editar secção ${label}`}
                          disabled={busy}
                          onClick={() => {
                            setError('');
                            setSectionEdit({ id, label, group: group.id });
                          }}
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          type="button"
                          className="menu-index-icon-btn danger"
                          title={`Eliminar secção ${label}`}
                          aria-label={`Eliminar secção ${label}`}
                          disabled={busy}
                          onClick={() => void handleDeleteSection(id, label)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ))}
            </nav>

            <div className="menu-inventory-content">
              <div className="menu-inventory-filters">
                <label className="field menu-category-select">Categoria
                  <select aria-label="Categoria" value={category} onChange={event => setCategory(event.target.value as MenuCategory | 'todos')}>
                    <option value="todos">Todos os itens</option>
                    {menuGroups.map(group => (
                      <optgroup key={group.id} label={group.label}>
                        {categoryOptions.filter(option => option.group === group.id).map(({ id, label }) => (
                          <option value={id} key={id}>{label} ({counts.get(id) ?? 0})</option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                <label className="field">Pesquisa
                  <div className="menu-inventory-search">
                    <Search size={17} aria-hidden="true" />
                    <input aria-label="Pesquisar no cardápio" value={search} placeholder="Nome ou ingrediente"
                      onChange={event => setSearch(event.target.value)} />
                  </div>
                </label>
                <label className="field">No convite
                  <select aria-label="Visibilidade no convite" value={visibility} onChange={event => setVisibility(event.target.value)}>
                    <option value="todos">Visíveis e ocultos</option>
                    <option value="visiveis">Só visíveis</option>
                    <option value="ocultos">Só ocultos</option>
                  </select>
                </label>
              </div>

              {selectedCategory && selectedCategory.id.startsWith('secao-') && (
                <div className="menu-custom-section-bar">
                  <span>Secção personalizada: <strong>{selectedCategory.label}</strong></span>
                  <div className="menu-custom-section-actions">
                    <button
                      type="button"
                      className="outline"
                      disabled={busy}
                      onClick={() => {
                        setError('');
                        setSectionEdit({ id: selectedCategory.id, label: selectedCategory.label, group: selectedCategory.group });
                      }}
                    >
                      <Pencil size={14} /> Editar secção
                    </button>
                    <button
                      type="button"
                      className="outline danger"
                      disabled={busy}
                      onClick={() => void handleDeleteSection(selectedCategory.id, selectedCategory.label)}
                    >
                      <Trash2 size={14} /> Eliminar secção
                    </button>
                  </div>
                </div>
              )}

              {menuGroups.map(menuGroup => {
                const sections = categoryOptions.filter(option => option.group === menuGroup.id &&
                  products.some(item => menuCategory(item.category, menuSections).id === option.id));
                if (!sections.length) return null;
                return (
                  <section className="menu-inventory-group" key={menuGroup.id}>
                    <h2>{menuGroup.label}</h2>
                    {sections.map(section => {
                      const items = products.filter(item => menuCategory(item.category, menuSections).id === section.id);
                      return (
                        <section className="menu-inventory-category" key={section.id}>
                          <header>
                            <h3>{section.label}</h3>
                            <div className="menu-category-header-right">
                              <span>{items.length} {items.length === 1 ? 'item' : 'itens'}</span>
                              {section.id.startsWith('secao-') && (
                                <>
                                  <button
                                    type="button"
                                    className="menu-section-mini-btn"
                                    title={`Editar secção ${section.label}`}
                                    disabled={busy}
                                    onClick={() => {
                                      setError('');
                                      setSectionEdit({ id: section.id, label: section.label, group: section.group });
                                    }}
                                  >
                                    <Pencil size={13} /> Editar
                                  </button>
                                  <button
                                    type="button"
                                    className="menu-section-mini-btn danger"
                                    title={`Eliminar secção ${section.label}`}
                                    disabled={busy}
                                    onClick={() => void handleDeleteSection(section.id, section.label)}
                                  >
                                    <Trash2 size={13} /> Eliminar
                                  </button>
                                </>
                              )}
                            </div>
                          </header>
                          <ul>
                            {items.map(item => {
                              const stockState = item.stock === 0 ? 'empty' : item.stock <= 5 ? 'low' : 'normal';
                              return (
                                <li className="menu-inventory-row" key={item.id}>
                                  <div className="menu-inventory-item">
                                    <h4>{item.name}</h4>
                                    {item.description && <p>{item.description}</p>}
                                  </div>
                                  <div className="menu-inventory-details">
                                    <div className="menu-inventory-stock-stepper">
                                      <button
                                        type="button"
                                        title="Diminuir stock"
                                        aria-label="Diminuir stock"
                                        onClick={() => void act({ action: 'item-adjust-stock', id: item.id, delta: -1 })}
                                      >
                                        –
                                      </button>
                                      <span className="menu-inventory-stock" data-state={stockState}>
                                        {item.stock} {item.unit}
                                        {stockState !== 'normal' && <small>{stockState === 'empty' ? 'Esgotado' : 'Stock baixo'}</small>}
                                      </span>
                                      <button
                                        type="button"
                                        title="Aumentar stock"
                                        aria-label="Aumentar stock"
                                        onClick={() => void act({ action: 'item-adjust-stock', id: item.id, delta: 1 })}
                                      >
                                        +
                                      </button>
                                    </div>
                                    <button
                                      type="button"
                                      className="menu-inventory-visibility"
                                      data-visible={item.available}
                                      title={item.available ? 'Visível no convite. Clique para ocultar.' : 'Oculto no convite. Clique para tornar visível.'}
                                      onClick={() => void act({ action: 'item-toggle', id: item.id })}
                                    >
                                      {item.available ? <Eye size={15} aria-hidden="true" /> : <EyeOff size={15} aria-hidden="true" />}
                                      {item.available ? 'Visível' : 'Oculto'}
                                    </button>
                                  </div>
                                  <div className="menu-inventory-actions">
                                    <button type="button" className="outline" aria-label={`Editar ${item.name}`}
                                      onClick={() => setItemEdit({ ...item, category: section.id })}><Pencil size={15} /> Editar</button>
                                    <button type="button" className="outline" aria-label={`Eliminar ${item.name}`} onClick={() => {
                                      if (confirm(`Remover "${item.name}" do cardápio?`)) void act({ action: 'item-delete', id: item.id });
                                    }}><Trash2 size={16} /></button>
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                        </section>
                      );
                    })}
                  </section>
                );
              })}

              {!products.length && !loading && (
                <div className="menu-inventory-empty">
                  <h2>{hasFilters ? 'Nenhum item encontrado' : selectedCategory?.label ?? 'O cardápio ainda está vazio'}</h2>
                  {hasFilters ? <button type="button" className="outline" onClick={() => {
                    setSearch(''); setVisibility('todos');
                  }}>Limpar filtros</button> : (
                    <>
                      {selectedCategory && <p>Esta categoria ainda está vazia.</p>}
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '10px' }}>
                        <button type="button" className="outline" onClick={() => addItem()}>Adicionar item</button>
                        {data.items.length === 0 && (
                          <button
                            type="button"
                            className="btn-seed-gala"
                            onClick={async () => {
                              if (confirm('Carregar a seleção recomendada de 15 itens gastronómicos de gala?')) {
                                await act({ action: 'load-gala-menu' });
                              }
                            }}
                          >
                            <Sparkles size={16} /> Carregar Menu de Gala (15 itens)
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {mode === 'orders' && (
        <>
          <div className="page-head">
            <div>
              <span className="overline">SERVIÇO ÀS MESAS</span>
              <h1>Pedidos da festa</h1>
              <p>Regista os pedidos por mesa (refeições, bebidas, pedidos especiais) e acompanha a preparação e entrega.</p>
            </div>
            <div className="h-order-actions">
              <span className="capacity">{activeOrders} pedidos ativos</span>
              <button type="button" className="outline" onClick={toggleOrderSound}>
                {soundEnabled
                  ? <><Volume2 size={17} aria-hidden="true" /> Silenciar pedidos</>
                  : <><VolumeX size={17} aria-hidden="true" /> Ativar som dos pedidos</>}
              </button>
            </div>
          </div>

          <div className="h-order-layout">
            <section className="h-order-form">
              <h2>
                <ClipboardList size={21} /> Novo pedido para mesa
              </h2>
              <p>Ao registar, a quantidade é reservada e atualizada no controlo do serviço.</p>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const selectedG = allGuests.find((g) => g.id === orderGuestId);
                  const guestName = orderGuestId === -1 ? orderCustomGuest.trim() : (selectedG?.name || orderCustomGuest.trim());
                  const guestId = orderGuestId > 0 ? orderGuestId : null;

                  if (
                    await act({
                      action: 'order-create',
                      tableId: orderTable,
                      guestId,
                      guestName,
                      itemId: orderItem,
                      quantity: qty,
                      note,
                    })
                  ) {
                    setQty(1);
                    setNote('');
                    setOrderGuestId(0);
                    setOrderCustomGuest('');
                  }
                }}
              >
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px' }}>
                  <label className="field">
                    <span>Mesa / Localização</span>
                    <select
                      value={orderTable}
                      onChange={(e) => {
                        setOrderTable(+e.target.value);
                        setOrderGuestId(0);
                        setOrderCustomGuest('');
                      }}
                    >
                      {tables.map((t) => (
                        <option key={t.id} value={t.id}>
                          Mesa {t.id} — {t.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="field">
                    <span>Quem pediu? (Convidado)</span>
                    <select
                      value={orderGuestId}
                      onChange={(e) => {
                        const val = +e.target.value;
                        setOrderGuestId(val);
                        if (val > 0) {
                          const found = allGuests.find((g) => g.id === val);
                          if (found) {
                            setOrderCustomGuest(found.name);
                            if (found.tableId && Number(found.tableId) !== Number(orderTable)) {
                              setOrderTable(Number(found.tableId));
                            }
                          }
                        } else if (val === 0) {
                          setOrderCustomGuest('');
                        }
                      }}
                    >
                      <option value={0}>Toda a mesa / Não especificado</option>
                      {tableGuests.length > 0 && (
                        <optgroup label={`⭐ Convidados da Mesa ${orderTable}`}>
                          {tableGuests.map((g) => (
                            <option key={g.id} value={g.id}>
                              👤 {g.name} {g.seat ? `(Lugar ${g.seat})` : ''}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {otherGuests.length > 0 && (
                        <optgroup label="👥 Todos os outros convidados do evento">
                          {otherGuests.map((g) => (
                            <option key={g.id} value={g.id}>
                              👤 {g.name} (Mesa {g.tableId || '—'})
                            </option>
                          ))}
                        </optgroup>
                      )}
                      <option value={-1}>✏️ Outro convidado / Nome manual…</option>
                    </select>
                  </label>
                </div>

                {tableGuests.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '-6px', alignItems: 'center' }}>
                    <small style={{ fontSize: '11px', color: '#826f75', fontWeight: 600 }}>Atalho rápido:</small>
                    {tableGuests.map((g) => {
                      const isSel = orderGuestId === g.id;
                      return (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => {
                            if (isSel) {
                              setOrderGuestId(0);
                              setOrderCustomGuest('');
                            } else {
                              setOrderGuestId(g.id);
                              setOrderCustomGuest(g.name);
                            }
                          }}
                          style={{
                            background: isSel ? '#8a3a54' : '#f5eef0',
                            color: isSel ? '#fff' : '#492a37',
                            border: isSel ? '1px solid #732a41' : '1px solid #e5d7db',
                            borderRadius: '16px',
                            padding: '3px 10px',
                            fontSize: '11px',
                            fontWeight: isSel ? 700 : 500,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          <User size={11} />
                          {g.name} {g.seat ? `(${g.seat})` : ''}
                        </button>
                      );
                    })}
                  </div>
                )}

                {orderGuestId === -1 && (
                  <label className="field">
                    <span>Nome do Convidado / Acompanhante</span>
                    <input
                      type="text"
                      required
                      placeholder="Ex.: Dra. Albertina Matusse, Acompanhante..."
                      value={orderCustomGuest}
                      onChange={(e) => setOrderCustomGuest(e.target.value)}
                      list="guest-names-datalist"
                    />
                    <datalist id="guest-names-datalist">
                      {allGuests.map((g) => (
                        <option key={g.id} value={g.name} />
                      ))}
                    </datalist>
                  </label>
                )}

                <label className="field">
                  Item do Cardápio (Comida ou Bebida)
                  <select required value={orderItem} onChange={(e) => setOrderItem(+e.target.value)}>
                    <option value={0}>Seleciona o item do pedido...</option>
                    {categoryOptions.map(({ id, label, group }) => {
                      const items = available.filter(item => menuCategory(item.category, menuSections).id === id);
                      return items.length > 0 && (
                        <optgroup label={`${menuGroups.find(option => option.id === group)?.label} · ${label}`} key={id}>
                          {items.map(item => (
                            <option key={item.id} value={item.id}>{item.name} · {item.stock} {item.unit}</option>
                          ))}
                        </optgroup>
                      );
                    })}
                  </select>
                </label>

                <label className="field">
                  Quantidade
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={qty}
                    onChange={(e) => setQty(+e.target.value)}
                  />
                </label>

                <label className="field">
                  Observações de Preparação / Alergénios
                  <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    rows={3}
                    placeholder="Ex.: sem gelo, ponto bem passado, servir em simultâneo com a mesa 2…"
                  />
                </label>

                <button className="primary" disabled={busy || !orderTable || !available.some(item => item.id === orderItem) || (orderGuestId > 0 && !selectedGuest)}>
                  <Plus size={17} /> Registar pedido para mesa
                </button>
              </form>
            </section>

            <section className="h-order-list">
              <div className="h-list-head">
                <h2>Pedidos registados</h2>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <select
                    aria-label="Filtrar por mesa"
                    value={selectedTableFilter}
                    onChange={(e) => setSelectedTableFilter(+e.target.value)}
                    style={{ minWidth: '150px' }}
                  >
                    <option value={0}>Todas as mesas</option>
                    {tables.map((t) => (
                      <option key={t.id} value={t.id}>
                        Mesa {t.id} — {t.name}
                      </option>
                    ))}
                  </select>
                  <select aria-label="Filtrar por estado" value={orderFilter} onChange={(e) => setOrderFilter(e.target.value)}>
                    <option value="ativos">Ativos</option>
                    <option value="todos">Todos</option>
                    {Object.entries(orderStatus).map(([k, v]) => (
                      <option value={k} key={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {ordered.map((o) => {
                const guestDisplay = allGuests.find((g) => g.id === o.guestId)?.name || o.guestName;
                return (
                  <article className="h-order" key={o.id}>
                    <div className="h-order-id">
                      <strong>#{String(o.id).padStart(3, '0')}</strong>
                      <small>
                        {new Date(o.createdAt).toLocaleString('pt-PT', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                          timeZone: 'Africa/Maputo',
                        })}
                      </small>
                    </div>
                    <div className="h-order-body">
                      <strong>
                        {nameOf(o.itemId)} <span>× {o.quantity}</span>
                      </strong>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center', margin: '6px 0 4px' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', background: '#f5eff0', color: '#593843', padding: '3px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 600 }}>
                          📍 Mesa {o.tableId} · {tableOf(o.tableId)}
                        </span>
                        <span style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          background: guestDisplay ? '#fef3c7' : '#f1f5f9',
                          color: guestDisplay ? '#92400e' : '#64748b',
                          border: guestDisplay ? '1px solid #fde68a' : '1px solid #e2e8f0',
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontSize: '11px',
                          fontWeight: 600
                        }}>
                          <User size={12} style={{ color: guestDisplay ? '#d97706' : '#94a3b8' }} />
                          <span>{guestDisplay ? `Pedido por: ${guestDisplay}` : 'Convidado da mesa (geral)'}</span>
                        </span>
                      </div>
                      {o.note && <small style={{ display: 'block', marginTop: '4px' }}>“{o.note}”</small>}
                    </div>
                    <div className="h-order-control">
                      <span className={'h-status ' + o.status}>{orderStatus[o.status]}</span>
                      <select
                        aria-label={`Estado do pedido ${o.id}`}
                        value={o.status}
                        disabled={busy || o.status === 'cancelado'}
                        onChange={(e) => act({ action: 'order-status', id: o.id, status: e.target.value })}
                      >
                        {Object.entries(orderStatus).map(([k, v]) => (
                          <option
                            key={k}
                            value={k}
                            disabled={o.status === 'entregue' && k === 'cancelado'}
                          >
                            {v}
                          </option>
                        ))}
                      </select>
                    </div>
                  </article>
                );
              })}

              {!ordered.length && (
                <Empty
                  icon={<ClipboardList />}
                  title="Sem pedidos neste estado"
                  subtitle="Os pedidos das mesas aparecerão aqui."
                />
              )}
            </section>
          </div>
        </>
      )}

      {mode === 'playlist' && (
        <>
          <div className="page-head">
            <div>
              <span className="overline">BANDA SONORA DA CELEBRAÇÃO</span>
              <h1>Playlist da festa</h1>
              <p>Prepara a ordem das músicas, adiciona links e acompanha o que já tocou.</p>
            </div>
            <button className="primary" onClick={() => setSongEdit({ ...blankSong })}>
              <Plus size={17} /> Adicionar música
            </button>
          </div>

          <div className="h-music-banner">
            <Music2 size={31} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <span className="overline">A NOSSA BANDA SONORA</span>
              <h2>Os momentos especiais merecem a música certa.</h2>
              <p>
                {data.songs.length} músicas na lista · {data.songs.filter((s) => s.status === 'tocada').length} já tocadas
              </p>
              {data.songs.length > 0 && (
                <div className="h-playlist-progress" aria-label="Progresso da playlist">
                  <div
                    className="h-playlist-progress-fill"
                    style={{
                      width: `${Math.round((data.songs.filter((s) => s.status === 'tocada').length / data.songs.length) * 100)}%`,
                    }}
                  />
                </div>
              )}
            </div>
          </div>

          <div className="h-song-list" style={{ paddingBottom: activePlayingSong ? '110px' : undefined }}>
            {sortedSongs.map((s, i) => (
              <article className={`h-song${s.status === 'tocada' ? ' tocada' : ''}`} key={s.id}>
                <span className="h-song-no">{String(i + 1).padStart(2, '0')}</span>
                <span className="h-song-icon">
                  <Music2 size={19} />
                </span>
                <div className="h-song-copy">
                  <strong>{s.title}</strong>
                  <small>{s.artist || 'Artista não indicado'}</small>
                </div>
                <span className={'h-song-status ' + s.status}>
                  {s.status === 'fila' ? 'Na fila' : s.status === 'tocando' ? 'A tocar' : '✓ Já tocou'}
                </span>
                <div className="h-song-actions">
                  <button
                    type="button"
                    title="Ouvir no painel"
                    onClick={() => setActivePlayingSong(s)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      background: 'rgba(212,175,55,0.15)',
                      border: '1px solid rgba(212,175,55,0.4)',
                      color: '#f1db96',
                      borderRadius: '6px',
                      padding: '4px 8px',
                      cursor: 'pointer',
                      fontSize: '11.5px',
                      fontWeight: 600,
                    }}
                  >
                    <Play size={13} /> Ouvir
                  </button>
                  <button
                    title="Subir"
                    disabled={i === 0 || busy}
                    onClick={() => act({ action: 'song-move', id: s.id, direction: -1 })}
                  >
                    <ArrowUp size={17} />
                  </button>
                  <button
                    title="Descer"
                    disabled={i === sortedSongs.length - 1 || busy}
                    onClick={() => act({ action: 'song-move', id: s.id, direction: 1 })}
                  >
                    <ArrowDown size={17} />
                  </button>
                  <button title="Editar" onClick={() => setSongEdit({ ...s })}>
                    Editar
                  </button>
                  {s.url && (
                    <a href={s.url} target="_blank" rel="noopener noreferrer" title="Abrir externamente">
                      <ExternalLink size={17} />
                    </a>
                  )}
                  <button
                    title="Eliminar"
                    onClick={async () => {
                      if (confirm(`Remover ${s.title}?`)) {
                        await act({ action: 'song-delete', id: s.id });
                      }
                    }}
                  >
                    <Trash2 size={17} />
                  </button>
                </div>
                <div className="h-song-controls">
                  <button
                    disabled={busy}
                    onClick={() =>
                      act({
                        action: 'song-status',
                        id: s.id,
                        status: s.status === 'tocando' ? 'fila' : 'tocando',
                      })
                    }
                  >
                    {s.status === 'tocando' ? 'Retirar de reprodução' : 'Marcar a tocar'}
                  </button>
                  <button
                    disabled={busy}
                    onClick={() =>
                      act({
                        action: 'song-status',
                        id: s.id,
                        status: s.status === 'tocada' ? 'fila' : 'tocada',
                      })
                    }
                  >
                    {s.status === 'tocada' ? 'Voltar à fila' : 'Marcar como tocada'}
                  </button>
                </div>
                {s.status === 'tocada' && (
                  <div className="h-song-played-bar" title="Música já tocada">
                    <div className="h-song-played-bar-fill" />
                  </div>
                )}
              </article>
            ))}
          </div>

          {!sortedSongs.length && (
            <Empty icon={<Music2 />} title="A tua playlist começa aqui" subtitle="Adiciona músicas e define a sequência da festa." />
          )}
          <p className="h-disclaimer">
            Podes reproduzir músicas diretamente no painel através do leitor incorporado (YouTube & Spotify).
          </p>
        </>
      )}

      {sectionEdit && (
        <div className="modal-cover" onMouseDown={event => {
          if (event.target === event.currentTarget && !busy) setSectionEdit(null);
        }}>
          <div className="modal compact" role="dialog" aria-modal="true" aria-labelledby="menu-section-title">
            <div className="modal-title">
              <h2 id="menu-section-title">{sectionEdit.id ? 'Editar secção' : 'Adicionar secção'}</h2>
              <button type="button" aria-label="Fechar" disabled={busy} onClick={() => setSectionEdit(null)}><X /></button>
            </div>
            {error && <p className="auth-alert-error" role="alert">{error}</p>}
            <form className="form-grid" onSubmit={async event => {
              event.preventDefault();
              const payload = sectionEdit.id
                ? { action: 'section-update', id: sectionEdit.id, label: sectionEdit.label, group: sectionEdit.group }
                : { action: 'section-create', label: sectionEdit.label, group: sectionEdit.group };
              const saved = await act(payload);
              if (saved && saved.sectionId) {
                setCategory(saved.sectionId);
                setSectionEdit(null);
              }
            }}>
              <label className="field full">Nome da secção
                <input autoFocus required maxLength={45} value={sectionEdit.label} placeholder="Ex. Cocktails sem álcool"
                  onChange={event => setSectionEdit({ ...sectionEdit, label: event.target.value })} />
              </label>
              <label className="field full">Grupo
                <select aria-label="Grupo" value={sectionEdit.group} onChange={event =>
                  setSectionEdit({ ...sectionEdit, group: event.target.value === 'comidas' ? 'comidas' : 'bebidas' })}>
                  {menuGroups.map(group => <option key={group.id} value={group.id}>{group.label}</option>)}
                </select>
              </label>
              <div className="modal-actions full">
                {sectionEdit.id && (
                  <button
                    type="button"
                    className="outline danger"
                    disabled={busy}
                    onClick={() => void handleDeleteSection(sectionEdit.id!, sectionEdit.label)}
                    style={{ marginRight: 'auto' }}
                  >
                    <Trash2 size={15} /> Eliminar
                  </button>
                )}
                <button type="button" className="outline" disabled={busy} onClick={() => setSectionEdit(null)}>Cancelar</button>
                <button type="submit" className="primary" disabled={busy}>
                  {sectionEdit.id ? 'Guardar alterações' : 'Criar secção'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {itemEdit && (
        <div className="modal-cover" onMouseDown={event => {
          if (event.target === event.currentTarget && !busy) setItemEdit(null);
        }}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="menu-item-title">
            <div className="modal-title">
              <h2 id="menu-item-title">{itemEdit.id ? 'Editar item' : 'Adicionar ao cardápio'}</h2>
              <button type="button" aria-label="Fechar" disabled={busy} onClick={() => setItemEdit(null)}><X /></button>
            </div>
            {error && <p className="auth-alert-error" role="alert">{error}</p>}
            <form className="form-grid" onSubmit={async event => {
              event.preventDefault();
              if (await act({ action: 'item-save', ...itemEdit })) setItemEdit(null);
            }}>
              <label className="field full">Nome
                <input autoFocus required maxLength={140} value={itemEdit.name} placeholder={currentMeta.example}
                  onChange={event => setItemEdit({ ...itemEdit, name: event.target.value })} />
              </label>
              <label className="field full">Categoria
                <select aria-label="Categoria" value={currentMeta.id} onChange={event => setItemEdit({ ...itemEdit, category: event.target.value })}>
                  {menuGroups.map(group => (
                    <optgroup key={group.id} label={group.label}>
                      {categoryOptions.filter(option => option.group === group.id).map(({ id, label }) => (
                        <option key={id} value={id}>{label}</option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              <label className="field">Quantidade em stock
                <input type="number" min={0} max={1000000} required value={itemEdit.stock}
                  onChange={event => setItemEdit({ ...itemEdit, stock: +event.target.value })} />
              </label>
              <label className="field">Unidade
                <select value={itemEdit.unit} onChange={event => setItemEdit({ ...itemEdit, unit: event.target.value })}>
                  {Array.from(new Set([...basketUnits, itemEdit.unit])).map(unit => <option key={unit}>{unit}</option>)}
                </select>
              </label>
              <label className="field full">Descrição
                <textarea rows={3} maxLength={400} value={itemEdit.description}
                  onChange={event => setItemEdit({ ...itemEdit, description: event.target.value })} />
              </label>
              <label className="field full h-checkbox">
                <input type="checkbox" checked={itemEdit.available}
                  onChange={event => setItemEdit({ ...itemEdit, available: event.target.checked })} />
                Visível no convite
              </label>
              <div className="modal-actions full">
                <button type="button" className="outline" disabled={busy} onClick={() => setItemEdit(null)}>Cancelar</button>
                <button className="primary" disabled={busy}>{busy ? 'A guardar…' : 'Guardar item'}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {songEdit && (
        <div
          className="modal-cover"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setSongEdit(null);
              setMusicSearchQuery('');
              setMusicSearchResults([]);
            }
          }}
        >
          <div className="modal compact">
            <div className="modal-title">
              <div>
                <span className="overline">PLAYLIST</span>
                <h2>{songEdit.id ? 'Editar música' : 'Adicionar música'}</h2>
              </div>
              <button
                onClick={() => {
                  setSongEdit(null);
                  setMusicSearchQuery('');
                  setMusicSearchResults([]);
                }}
              >
                <X />
              </button>
            </div>

            {!songEdit.id && (
              <div className="h-music-search-box">
                <label className="field full" style={{ marginBottom: 8 }}>
                  Pesquisar por nome ou artista (sem precisar de link)
                  <div className="h-music-search-row">
                    <input
                      autoFocus
                      type="text"
                      value={musicSearchQuery}
                      onChange={(e) => setMusicSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void runMusicSearch(musicSearchQuery);
                        }
                      }}
                      placeholder="Ex: Matias Damásio, Lizha James, Ed Sheeran…"
                    />
                    <button
                      type="button"
                      className="outline"
                      disabled={searchingMusic || musicSearchQuery.trim().length < 2}
                      onClick={() => void runMusicSearch(musicSearchQuery)}
                    >
                      <Search size={15} /> {searchingMusic ? 'A procurar…' : 'Pesquisar'}
                    </button>
                  </div>
                </label>

                {musicSearchResults.length > 0 && (
                  <div className="h-music-results">
                    {musicSearchResults.map((track) => (
                      <div key={track.id} className="h-music-result-item">
                        {track.artwork ? (
                          <img src={track.artwork} alt={track.title} className="h-music-result-art" />
                        ) : (
                          <div className="h-music-result-art h-music-result-fallback">
                            <Music2 size={16} />
                          </div>
                        )}
                        <div className="h-music-result-copy">
                          <strong>{track.title}</strong>
                          <small>{track.artist}</small>
                        </div>
                        <button
                          type="button"
                          className="primary h-music-add-btn"
                          disabled={busy}
                          onClick={async () => {
                            let resolvedUrl = track.url || '';
                            if (!resolvedUrl) {
                              try {
                                const r = await fetch(`/api/music/resolve?q=${encodeURIComponent(`${track.title} ${track.artist}`)}`, { cache: 'no-store' });
                                if (r.ok) {
                                  const info = (await r.json()) as { url?: string };
                                  if (info.url) resolvedUrl = info.url;
                                }
                              } catch {}
                            }
                            if (!resolvedUrl) resolvedUrl = track.previewUrl || '';
                            if (
                              await act({
                                action: 'song-save',
                                id: 0,
                                title: track.title,
                                artist: track.artist,
                                url: resolvedUrl,
                              })
                            ) {
                              setSongEdit(null);
                              setMusicSearchQuery('');
                              setMusicSearchResults([]);
                            }
                          }}
                        >
                          <Plus size={14} /> Adicionar
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (await act({ action: 'song-save', ...songEdit })) {
                  setSongEdit(null);
                  setMusicSearchQuery('');
                  setMusicSearchResults([]);
                }
              }}
              className="form-grid"
            >
              <label className="field full">
                Título da música
                <input
                  required
                  value={songEdit.title}
                  onChange={(e) => setSongEdit({ ...songEdit, title: e.target.value })}
                />
              </label>
              <label className="field full">
                Artista
                <input
                  value={songEdit.artist}
                  onChange={(e) => setSongEdit({ ...songEdit, artist: e.target.value })}
                />
              </label>
              <label className="field full">
                Link (YouTube, Spotify, etc. — opcional)
                <input
                  type="url"
                  value={songEdit.url}
                  onChange={(e) => setSongEdit({ ...songEdit, url: e.target.value })}
                  placeholder="Opcional — se vazio, reproduz pela pesquisa"
                />
              </label>
              <div className="modal-actions full">
                <button
                  type="button"
                  className="outline"
                  onClick={() => {
                    setSongEdit(null);
                    setMusicSearchQuery('');
                    setMusicSearchResults([]);
                  }}
                >
                  Cancelar
                </button>
                <button className="primary" disabled={busy}>
                  Guardar música
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <EmbeddedMusicPlayer
        song={activePlayingSong}
        isPlayed={activePlayingSong?.status === 'tocada'}
        onMarkPlayed={
          activePlayingSong
            ? async () => {
                const nextStatus = activePlayingSong.status === 'tocada' ? 'fila' : 'tocada';
                if (await act({ action: 'song-status', id: activePlayingSong.id, status: nextStatus })) {
                  setActivePlayingSong((prev) => (prev ? { ...prev, status: nextStatus } : null));
                }
              }
            : undefined
        }
        onClose={() => setActivePlayingSong(null)}
      />
    </div>
  );
}

function Empty({ icon, title, subtitle }: { icon: React.ReactNode; title: string; subtitle: string }) {
  return (
    <div className="empty">
      {icon}
      <h3>{title}</h3>
      <p>{subtitle}</p>
    </div>
  );
}
