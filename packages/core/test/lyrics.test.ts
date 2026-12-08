import { describe, expect, it, vi } from 'vitest';
import { classifyTrack, countLyrics, enrichTracks, LrclibClient, lyricsSayBreakup, lyricsSayLove, memoryCache, type LyricStats, type Tag } from '../src/index.js';
import { ref } from './fixtures.js';

const tags = (...names: string[]): Tag[] => names.map((name) => ({ name, count: 100 }));
const stats = (over: Partial<LyricStats>): LyricStats => ({ lines: 40, love: 0, breakup: 0, faith: 0, ...over });

// Made-up lyrics, written for these tests.
const LOVE_SONG = `[Verse 1]
I fell in love on a Tuesday night
You kissed me slow by the porch light
Darling, stay a while
I love the way you smile

[Chorus]
I love you more than words can say
Marry me, honey, don't go away
I love you, I love you
Every road leads back to you`;

describe('countLyrics', () => {
  it('counts lines about love, leaving and God, and skips section labels', () => {
    expect(countLyrics(LOVE_SONG)).toEqual({ lines: 8, love: 7, breakup: 0, faith: 0 });
    const s = countLyrics('Goodbye, I am gone\nI cry all night\nHallelujah, Lord\n(Chorus)');
    expect(s).toMatchObject({ lines: 3, love: 0, breakup: 2, faith: 1 });
  });

  it("doesn't count love that's denied or turned inward", () => {
    expect(countLyrics("I don't love you anymore\nYou should go and love yourself\nI never loved you").love).toBe(0);
  });

  it('counts Spanish love words', () => {
    expect(countLyrics('Te quiero, mi amor\nDame un beso\nEstoy enamorado').love).toBe(3);
  });
});

describe('lyricsSayLove / lyricsSayBreakup', () => {
  it('needs several lines about love, and few about leaving', () => {
    expect(lyricsSayLove(stats({ love: 8 }))).toBe(true);
    expect(lyricsSayLove(stats({ love: 4, lines: 20 }))).toBe(false); // too few lines
    expect(lyricsSayLove(stats({ love: 5, lines: 80 }))).toBe(false); // too small a share
    expect(lyricsSayLove(stats({ love: 10, breakup: 5 }))).toBe(false); // about leaving
    expect(lyricsSayLove(stats({ love: 10, faith: 6 }))).toBe(false); // about God
    expect(lyricsSayLove(stats({ lines: 0, instrumental: true }))).toBe(false);
  });

  it('calls it a breakup song when leaving outweighs love', () => {
    expect(lyricsSayBreakup(stats({ love: 6, breakup: 20 }))).toBe(true);
    expect(lyricsSayBreakup(stats({ love: 12, breakup: 3 }))).toBe(false);
  });
});

describe('Love Songs', () => {
  const classify = (over: { name?: string; songTags?: Tag[]; lyrics?: LyricStats | null; artistTags?: Tag[] }) =>
    classifyTrack({ track: ref({ name: over.name ?? 'Back Road' }), tags: over.songTags ?? [], artistTags: over.artistTags ?? tags('country'), lyrics: over.lyrics ?? null });

  it('finds a love song from its lyrics', () => {
    expect(classify({ lyrics: stats({ love: 9 }) }).themes).toContain('love');
    expect(classify({ lyrics: null }).themes).not.toContain('love');
  });

  it("doesn't trust lyrics alone for rock and rap, unless the song is also pop or country", () => {
    expect(classify({ artistTags: tags('hard rock'), lyrics: stats({ love: 9 }) }).themes).not.toContain('love');
    expect(classify({ artistTags: tags('pop rock', 'pop'), lyrics: stats({ love: 9 }) }).themes).toContain('love');
  });

  it('keeps worship and Christmas songs out', () => {
    expect(classify({ artistTags: tags('christian', 'worship'), lyrics: stats({ love: 9 }) }).themes).not.toContain('love');
    expect(classify({ name: 'Christmas Love', lyrics: stats({ love: 9 }) }).themes).not.toContain('love');
  });

  it('drops a "love" title when the lyrics are about leaving', () => {
    expect(classify({ name: 'Love Lies', lyrics: null }).themes).toContain('love');
    expect(classify({ name: 'Love Lies', lyrics: stats({ love: 4, breakup: 12 }) }).themes).not.toContain('love');
    expect(classify({ name: "Lovin' On You" }).themes).toContain('love');
  });

  it('counts only whole love-song tags, and needs a line about love when lyrics are known', () => {
    expect(classify({ songTags: tags('love at first listen') }).themes).not.toContain('love');
    expect(classify({ songTags: tags('love songs') }).themes).toContain('love');
    expect(classify({ songTags: tags('romantic'), lyrics: stats({ love: 0 }) }).themes).not.toContain('love');
    expect(classify({ songTags: tags('romantic'), lyrics: stats({ love: 2 }) }).themes).toContain('love');
  });
});

describe('LrclibClient', () => {
  const track = ref({ id: 'x1', name: 'Back Road (feat. Someone) - Remastered 2011', artist: 'The Band', durationMs: 201_400 });

  it('looks a song up by artist, clean title, album and length, and keeps only counts', async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify({ instrumental: false, plainLyrics: LOVE_SONG }), { status: 200 }));
    const s = await new LrclibClient({ fetch, userAgent: 'Test/1' }).lyricStats(track);
    expect(s).toEqual({ lines: 8, love: 7, breakup: 0, faith: 0 });
    const url = new URL(fetch.mock.calls[0]![0]);
    expect(url.pathname).toBe('/api/get');
    expect(Object.fromEntries(url.searchParams)).toEqual({ artist_name: 'The Band', track_name: 'Back Road', album_name: 'Album', duration: '201' });
    expect((fetch.mock.calls[0]![1]?.headers as Record<string, string>)['User-Agent']).toBe('Test/1');
  });

  it('returns null for songs it does not have, and flags instrumentals', async () => {
    const missing = vi.fn(async () => new Response(JSON.stringify({ message: 'Not found' }), { status: 404 }));
    expect(await new LrclibClient({ fetch: missing }).lyricStats(track)).toBeNull();
    const instrumental = vi.fn(async () => new Response(JSON.stringify({ instrumental: true, plainLyrics: null }), { status: 200 }));
    expect(await new LrclibClient({ fetch: instrumental }).lyricStats(track)).toMatchObject({ instrumental: true, lines: 0 });
  });
});

describe('enrichTracks lyrics step', () => {
  it('caches lyric counts, stays in budget, and uses them for Love Songs', async () => {
    const cache = memoryCache();
    const lrclib = { lyricStatsMany: vi.fn(async (ts: readonly { id: string }[]) => new Map(ts.map((t) => [t.id, stats({ love: 9 })]))) };
    const tracks = [ref({ id: 'l1', artist: 'Country Singer' }), ref({ id: 'l2' }), ref({ id: 'l3' })];
    const first = await enrichTracks(tracks, { reccobeats: null, musicbrainz: null, lrclib, cache, budget: { lyrics: 2 } });
    expect(first.pending.lyrics).toBe(1);
    expect(lrclib.lyricStatsMany).toHaveBeenCalledTimes(1);
    expect(first.tracks.filter((t) => t.themes.includes('love'))).toHaveLength(2);
    await enrichTracks(tracks, { reccobeats: null, musicbrainz: null, lrclib, cache });
    expect(lrclib.lyricStatsMany.mock.calls[1]![0].map((t) => t.id)).toEqual(['l3']);
  });
});
