import { fetchWithRetry, HttpError, readJson } from '../http.js';
import type { Tag } from '../types.js';
import type { FetchLike } from '../util.js';

export interface LastfmOptions {
  /**
   * Key from https://www.last.fm/api/account/create. Since 1 December 2026, Last.fm API keys only
   * work for accounts with a Last.fm Pro subscription. Without one, use MusicBrainz tags instead.
   */
  apiKey: string;
  fetch?: FetchLike;
  baseUrl?: string;
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
}

/** Last.fm error 6 = "track/artist not found". */
const NOT_FOUND = 6;
/** Invalid key (10), subscribers only (12), subscription required (18), suspended key (26). */
const KEY_ERRORS = new Set([10, 12, 18, 26]);

/**
 * Last.fm refused the API key: it's invalid or suspended, or (since 1 December 2026) its account
 * has no Last.fm Pro subscription. Retrying won't help; `enrichTracks` switches to MusicBrainz.
 */
export class LastfmKeyError extends HttpError {
  constructor(message: string, status: number, body?: unknown) {
    super(message, status, body);
    this.name = 'LastfmKeyError';
  }
}

export const isLastfmKeyError = (err: unknown): err is LastfmKeyError => err instanceof LastfmKeyError || (err as { name?: unknown } | null)?.name === 'LastfmKeyError';

interface RawTag {
  name?: string;
  count?: number | string;
}

/** Crowd tags ("love songs", "worship", "sad", "90s country") from Last.fm. Needs a Last.fm Pro key. */
export class LastfmClient {
  private readonly fetchFn: FetchLike;
  private readonly baseUrl: string;

  constructor(private readonly opts: LastfmOptions) {
    this.fetchFn = opts.fetch ?? ((input, init) => fetch(input, init));
    this.baseUrl = opts.baseUrl ?? 'https://ws.audioscrobbler.com/2.0/';
  }

  private async topTags(params: Record<string, string>): Promise<Tag[]> {
    const query = new URLSearchParams({ ...params, api_key: this.opts.apiKey, format: 'json', autocorrect: '1' });
    const res = await fetchWithRetry(this.fetchFn, `${this.baseUrl}?${query}`, undefined, {
      maxRetries: this.opts.maxRetries ?? 3,
      ...(this.opts.sleep ? { sleep: this.opts.sleep } : {}),
    });
    const data = (await readJson(res)) as { error?: number; message?: string; toptags?: { tag?: RawTag | RawTag[] } } | null;
    if (data?.error === NOT_FOUND) return [];
    if (KEY_ERRORS.has(Number(data?.error)) || res.status === 401 || res.status === 403)
      throw new LastfmKeyError(
        `Last.fm rejected the API key (${data?.message ?? res.status}). Since 1 December 2026, Last.fm API keys need a Last.fm Pro subscription.`,
        res.status,
        data,
      );
    if (!res.ok || data?.error) throw new HttpError(`Last.fm ${params.method} failed: ${data?.message ?? res.status}`, res.status, data);
    const raw = data?.toptags?.tag;
    const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    return list
      .map((t) => ({ name: String(t.name ?? '').trim(), count: Number(t.count ?? 0) }))
      .filter((t) => t.name && Number.isFinite(t.count));
  }

  trackTopTags(artist: string, track: string): Promise<Tag[]> {
    return this.topTags({ method: 'track.gettoptags', artist, track });
  }

  artistTopTags(artist: string): Promise<Tag[]> {
    return this.topTags({ method: 'artist.gettoptags', artist });
  }

  albumTopTags(artist: string, album: string): Promise<Tag[]> {
    return this.topTags({ method: 'album.gettoptags', artist, album });
  }
}
