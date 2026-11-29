import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

interface SearchTrack {
  id: string | number;
  title: string;
  artist: string;
  album?: string;
  artwork?: string;
  url?: string;
  previewUrl?: string;
}

async function searchYouTube(query: string): Promise<SearchTrack[]> {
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
    if (!res.ok) return [];
    const html = await res.text();

    const marker = 'var ytInitialData = ';
    const startIdx = html.indexOf(marker);
    if (startIdx === -1) return [];

    const jsonStart = startIdx + marker.length;
    const endIdx = html.indexOf(';</script>', jsonStart);
    if (endIdx === -1) return [];

    const data = JSON.parse(html.slice(jsonStart, endIdx)) as any;
    const contents =
      data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];

    const results: SearchTrack[] = [];
    const seen = new Set<string>();

    for (const section of contents) {
      const items = section?.itemSectionRenderer?.contents || [];
      for (const item of items) {
        const v = item?.videoRenderer;
        if (!v?.videoId || seen.has(v.videoId)) continue;
        seen.add(v.videoId);

        const title = v.title?.runs?.map((r: any) => r.text).join('') || '';
        const artist = v.ownerText?.runs?.map((r: any) => r.text).join('') || 'YouTube';
        if (!title) continue;

        results.push({
          id: v.videoId,
          title,
          artist,
          artwork: `https://i.ytimg.com/vi/${v.videoId}/mqdefault.jpg`,
          url: `https://www.youtube.com/watch?v=${v.videoId}`,
        });

        if (results.length >= 8) break;
      }
      if (results.length >= 8) break;
    }

    return results;
  } catch {
    return [];
  }
}

async function searchItunes(query: string): Promise<SearchTrack[]> {
  try {
    const endpoint = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=8`;
    const res = await fetch(endpoint, { headers: { Accept: 'application/json' }, cache: 'no-store' });
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: Array<any> };
    return (data.results || [])
      .filter((t) => t.trackName && t.artistName)
      .map((t) => ({
        id: t.trackId,
        title: t.trackName,
        artist: t.artistName,
        album: t.collectionName || '',
        artwork: t.artworkUrl100 || '',
        previewUrl: t.previewUrl || '',
      }));
  } catch {
    return [];
  }
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const query = (searchParams.get('q') || '').trim();
    if (query.length < 2) {
      return NextResponse.json({ results: [] });
    }

    const ytResults = await searchYouTube(query);
    if (ytResults.length > 0) {
      return NextResponse.json({ results: ytResults });
    }

    const itunesResults = await searchItunes(query);
    return NextResponse.json({ results: itunesResults });
  } catch {
    return NextResponse.json({ results: [], error: 'Erro ao pesquisar músicas.' }, { status: 500 });
  }
}
