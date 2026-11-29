import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

async function isYouTubeEmbedPlayable(id: string): Promise<boolean> {
  try {
    const oembed = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}&format=json`,
      { cache: 'no-store' }
    );
    if (!oembed.ok) return false;

    const embedHtml = await fetch(`https://www.youtube.com/embed/${id}`, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
      },
      cache: 'no-store',
    }).then((r) => (r.ok ? r.text() : ''));

    if (!embedHtml) return true;
    if (embedHtml.includes('"status":"UNPLAYABLE"') || embedHtml.includes('EMBED_DISABLED')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function findEmbeddableYouTubeId(query: string): Promise<string | null> {
  try {
    const res = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
          'Accept-Language': 'pt-PT,pt;q=0.9,en;q=0.8',
        },
        cache: 'no-store',
      }
    );
    if (!res.ok) return null;
    const html = await res.text();
    const regex = /"videoId":"([a-zA-Z0-9_-]{11})"/g;
    const candidates: string[] = [];
    let match: RegExpExecArray | null;
    while ((match = regex.exec(html)) && candidates.length < 6) {
      if (!candidates.includes(match[1])) {
        candidates.push(match[1]);
      }
    }

    for (const id of candidates) {
      if (await isYouTubeEmbedPlayable(id)) {
        return id;
      }
    }
  } catch {
    // Fallback below
  }
  return null;
}

async function findItunesPreview(query: string): Promise<string | null> {
  try {
    const res = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=3`,
      { cache: 'no-store' }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { results?: Array<{ previewUrl?: string }> };
    const found = (json.results || []).find((t) => t.previewUrl);
    return found?.previewUrl || null;
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const query = (searchParams.get('q') || '').trim();
    if (query.length < 2) {
      return NextResponse.json({ error: 'Consulta inválida.' }, { status: 400 });
    }

    // 1. YouTube first (prefer lyric/audio versions which allow embedding cleanly)
    const ytId =
      (await findEmbeddableYouTubeId(`${query} letra`)) ||
      (await findEmbeddableYouTubeId(query));

    if (ytId) {
      return NextResponse.json({
        type: 'youtube',
        videoId: ytId,
        url: `https://www.youtube.com/watch?v=${ytId}`,
        embedUrl: `https://www.youtube.com/embed/${ytId}?autoplay=1&rel=0`,
        sourceLabel: 'YouTube',
      });
    }

    // 2. Direct audio fallback if YouTube is unavailable
    const previewUrl = await findItunesPreview(query);
    if (previewUrl) {
      return NextResponse.json({
        type: 'audio',
        url: previewUrl,
        embedUrl: previewUrl,
        sourceLabel: 'Prévia Áudio',
      });
    }

    return NextResponse.json({ error: 'Nenhum vídeo disponível encontrado.' }, { status: 404 });
  } catch {
    return NextResponse.json({ error: 'Erro ao resolver música.' }, { status: 500 });
  }
}
