import { cleanAlbum, cleanTitle } from '../genre.js';
import { fetchWithRetry, HttpError, readJson } from '../http.js';
import { countLyrics } from '../lyrics.js';
import type { LyricStats, TrackRef } from '../types.js';
import { mapLimit, type FetchLike } from '../util.js';
import { DEFAULT_USER_AGENT } from '../version.js';

export interface LrclibOptions {
  /** LRCLIB asks apps to name themselves, e.g. "AppName/version ( homepage )". */
  userAgent?: string;
  fetch?: FetchLike;
  baseUrl?: string;
  /** Lookups at a time. Default 4. */
  concurrency?: number;
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
}

interface RawLyrics {
  instrumental?: boolean;
  plainLyrics?: string | null;
}

/**
 * Lyrics from LRCLIB (lrclib.net), a free lyrics database that needs no key. Only counts leave this
 * client (lines about love, a breakup, faith): the lyrics are read, counted and dropped.
 */
export class LrclibClient {
  private readonly fetchFn: FetchLike;
  private readonly baseUrl: string;
  private readonly userAgent: string;

  constructor(private readonly opts: LrclibOptions = {}) {
    this.fetchFn = opts.fetch ?? ((input, init) => fetch(input, init));
    this.baseUrl = opts.baseUrl ?? 'https://lrclib.net/api';
    this.userAgent = opts.userAgent ?? DEFAULT_USER_AGENT;
  }

  /** Counts for one song, or null when LRCLIB doesn't have it. Matches on artist, title, album and length. */
  async lyricStats(track: TrackRef): Promise<LyricStats | null> {
    const artist = track.artists[0]?.name;
    if (!artist || !track.name) return null;
    const q = new URLSearchParams({
      artist_name: artist,
      track_name: cleanTitle(track.name),
      album_name: cleanAlbum(track.album.name ?? ''),
      duration: String(Math.round((track.durationMs ?? 0) / 1000)),
    });
    const res = await fetchWithRetry(this.fetchFn, `${this.baseUrl}/get?${q}`, { headers: { Accept: 'application/json', 'User-Agent': this.userAgent } }, {
      maxRetries: this.opts.maxRetries ?? 3,
      ...(this.opts.sleep ? { sleep: this.opts.sleep } : {}),
    });
    if (res.status === 404) return null;
    const data = (await readJson(res)) as RawLyrics | null;
    if (!res.ok) throw new HttpError(`LRCLIB lyrics lookup failed (${res.status})`, res.status, data);
    if (data?.instrumental) return { lines: 0, love: 0, breakup: 0, faith: 0, instrumental: true };
    return data?.plainLyrics ? countLyrics(data.plainLyrics) : null;
  }

  /** Counts for several songs, a few at a time. Songs LRCLIB doesn't have map to null. */
  async lyricStatsMany(tracks: readonly TrackRef[]): Promise<Map<string, LyricStats | null>> {
    const out = new Map<string, LyricStats | null>();
    await mapLimit(tracks, this.opts.concurrency ?? 4, async (t) => {
      out.set(t.id, await this.lyricStats(t));
    });
    return out;
  }
}
