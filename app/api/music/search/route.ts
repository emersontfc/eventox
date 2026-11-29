import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

interface ItunesTrack {
  trackId: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  previewUrl?: string;
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const query = (searchParams.get('q') || '').trim();
    if (query.length < 2) {
      return NextResponse.json({ results: [] });
    }

    const endpoint = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=8`;
    const res = await fetch(endpoint, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });

    if (!res.ok) {
      return NextResponse.json({ results: [], error: 'Pesquisa indisponível de momento.' }, { status: 502 });
    }

    const data = (await res.json()) as { results?: ItunesTrack[] };
    const results = (data.results || [])
      .filter((t) => t.trackName && t.artistName)
      .map((t) => ({
        id: t.trackId,
        title: t.trackName!,
        artist: t.artistName!,
        album: t.collectionName || '',
        artwork: t.artworkUrl100 || '',
        previewUrl: t.previewUrl || '',
      }));

    return NextResponse.json({ results });
  } catch {
    return NextResponse.json({ results: [], error: 'Erro ao pesquisar músicas.' }, { status: 500 });
  }
}
