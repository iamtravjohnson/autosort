import { yearFromDate } from '../classify.js';
import { fetchWithRetry, HttpError, readJson } from '../http.js';
import type { Tag } from '../types.js';
import { sleep as realSleep, type FetchLike } from '../util.js';
import { DEFAULT_USER_AGENT } from '../version.js';

export interface MusicBrainzOptions {
  /** MusicBrainz asks for "AppName/version ( contact-url-or-email )". */
  userAgent?: string;
  fetch?: FetchLike;
  baseUrl?: string;
  /** MusicBrainz allows one request per second. Default 1100 ms. */
  minIntervalMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

interface RawTag {
  name?: string;
  /** Net votes; can be 0 or negative when editors voted a tag down. */
  count?: number;
}

interface RawCredit {
  name?: string;
  artist?: { name?: string };
}

interface RawRecording {
  score?: number;
  title?: string;
  video?: boolean;
  'first-release-date'?: string;
  'artist-credit'?: RawCredit[];
  tags?: RawTag[];
}

interface RawReleaseGroup {
  score?: number;
  title?: string;
  'artist-credit'?: RawCredit[];
  tags?: RawTag[];
}

interface RawArtist {
  score?: number;
  name?: string;
  aliases?: Array<{ name?: string }>;
  tags?: RawTag[];
}

/** Search results below this score (0–100) aren't trusted. */
const MIN_SCORE = 90;
/** ISRC searches remembered in memory, so the year and tag lookups for a song share one request. */
const ISRC_MEMO = 2000;

/** Loose form of a name for matching: case, accents, punctuation and "&" vs "and" don't matter. */
export function matchName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** A Lucene phrase for MusicBrainz search, e.g. artist:"AC/DC". */
const phrase = (field: string, value: string) => `${field}:"${value.replace(/[\\"]/g, (c) => `\\${c}`)}"`;

const credits = (list: RawCredit[] | undefined) => (list ?? []).flatMap((c) => [c.name, c.artist?.name]).filter((n): n is string => Boolean(n)).map(matchName);

/**
 * Add up the votes for each tag across matching entries and rescale to Last.fm's 0–100 range
 * (strongest tag = 100), so the genre analyzer treats both sources alike.
 */
export function votesToTags(lists: ReadonlyArray<readonly RawTag[] | undefined>): Tag[] {
  const votes = new Map<string, number>();
  for (const list of lists) {
    for (const tag of list ?? []) {
      const name = String(tag.name ?? '').trim().toLowerCase();
      const count = Number(tag.count ?? 0);
      if (name && count > 0) votes.set(name, (votes.get(name) ?? 0) + count);
    }
  }
  const top = Math.max(0, ...votes.values());
  return [...votes]
    .map(([name, n]) => ({ name, count: Math.round((n / top) * 100) }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

const totalVotes = (tags: readonly RawTag[] | undefined) => (tags ?? []).reduce((sum, t) => sum + Math.max(0, Number(t.count ?? 0)), 0);

/**
 * Free, keyless music data from MusicBrainz:
 * - Original release years by ISRC. Fixes songs whose Spotify album is a later compilation or
 *   remaster (a 1994 song on a 2015 "Greatest Hits" album).
 * - Genre and crowd tags for a song, its album and its artist, voted on by MusicBrainz editors.
 *   Sparser than Last.fm's (few mood or theme tags), but genres are well covered for most music.
 *
 * MusicBrainz allows about one request a second, so calls are queued. Share one client per
 * process (see `sharedMusicBrainz`) so parallel work doesn't break the limit.
 */
export class MusicBrainzClient {
  private readonly fetchFn: FetchLike;
  private readonly baseUrl: string;
  private queue: Promise<unknown> = Promise.resolve();
  private nextAt = 0;
  private readonly byIsrc = new Map<string, Promise<RawRecording[]>>();

  constructor(private readonly opts: MusicBrainzOptions = {}) {
    this.fetchFn = opts.fetch ?? ((input, init) => fetch(input, init));
    this.baseUrl = opts.baseUrl ?? 'https://musicbrainz.org/ws/2';
  }

  /** Calls are serialized and spaced to respect the rate limit. */
  private throttled<T>(fn: () => Promise<T>): Promise<T> {
    const run = async () => {
      const now = (this.opts.now ?? Date.now)();
      const wait = this.nextAt - now;
      if (wait > 0) await (this.opts.sleep ?? realSleep)(wait);
      this.nextAt = (this.opts.now ?? Date.now)() + (this.opts.minIntervalMs ?? 1100);
      return fn();
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private search<T>(entity: 'recording' | 'release-group' | 'artist', query: string): Promise<T | null> {
    return this.throttled(async () => {
      const url = `${this.baseUrl}/${entity}?query=${encodeURIComponent(query)}&fmt=json&limit=10`;
      const res = await fetchWithRetry(
        this.fetchFn,
        url,
        { headers: { Accept: 'application/json', 'User-Agent': this.opts.userAgent ?? DEFAULT_USER_AGENT } },
        // MusicBrainz often answers 503 "busy" under load; back off (1.5 s, 3 s, 6 s, 12 s) and retry.
        { maxRetries: 4, baseDelayMs: 1500, ...(this.opts.sleep ? { sleep: this.opts.sleep } : {}) },
      );
      const data = (await readJson(res)) as T | null;
      if (!res.ok) throw new HttpError(`MusicBrainz ${entity} search failed (${res.status})`, res.status, data);
      return data;
    });
  }

  /** Recordings with this ISRC. Remembered, so `originalYear` and `trackTopTags` share the request. */
  private isrcRecordings(isrc: string): Promise<RawRecording[]> {
    const key = isrc.trim().toUpperCase();
    const known = this.byIsrc.get(key);
    if (known) return known;
    const found = this.search<{ recordings?: RawRecording[] }>('recording', `isrc:${key}`).then((d) =>
      (d?.recordings ?? []).filter((r) => (r.score ?? 0) >= MIN_SCORE),
    );
    this.byIsrc.set(key, found);
    found.catch(() => {
      if (this.byIsrc.get(key) === found) this.byIsrc.delete(key);
    });
    if (this.byIsrc.size > ISRC_MEMO) this.byIsrc.delete(this.byIsrc.keys().next().value as string);
    return found;
  }

  async originalYear(isrc: string): Promise<number | null> {
    const years = (await this.isrcRecordings(isrc)).map((r) => yearFromDate(r['first-release-date'])).filter((y): y is number => y !== null);
    return years.length ? Math.min(...years) : null;
  }

  /**
   * Tags for a song. With an ISRC, the recordings that carry it; otherwise (or when MusicBrainz
   * doesn't know the ISRC) recordings by this artist with this exact title.
   */
  async trackTopTags(artist: string, track: string, isrc?: string | null): Promise<Tag[]> {
    let recordings = isrc ? await this.isrcRecordings(isrc) : [];
    if (recordings.length === 0) {
      const data = await this.search<{ recordings?: RawRecording[] }>('recording', `${phrase('recording', track)} AND ${phrase('artist', artist)}`);
      const title = matchName(track);
      const who = matchName(artist);
      recordings = (data?.recordings ?? []).filter(
        (r) => (r.score ?? 0) >= MIN_SCORE && !r.video && matchName(r.title ?? '') === title && credits(r['artist-credit']).includes(who),
      );
    }
    return votesToTags(recordings.map((r) => r.tags));
  }

  /** Tags for an album: release groups by this artist with this exact title (album, single or EP). */
  async albumTopTags(artist: string, album: string): Promise<Tag[]> {
    const data = await this.search<{ 'release-groups'?: RawReleaseGroup[] }>('release-group', `${phrase('releasegroup', album)} AND ${phrase('artist', artist)}`);
    const title = matchName(album);
    const who = matchName(artist);
    const groups = (data?.['release-groups'] ?? []).filter(
      (g) => (g.score ?? 0) >= MIN_SCORE && matchName(g.title ?? '') === title && credits(g['artist-credit']).includes(who),
    );
    return votesToTags(groups.map((g) => g.tags));
  }

  /**
   * Tags for an artist. Several artists can share a name ("The Killers" is also a 70s UK punk band),
   * so of the exact matches it takes the one with the most tag votes, which is nearly always the
   * one people mean.
   */
  async artistTopTags(artist: string): Promise<Tag[]> {
    const data = await this.search<{ artists?: RawArtist[] }>('artist', `${phrase('artist', artist)} OR ${phrase('alias', artist)}`);
    const who = matchName(artist);
    const best = (data?.artists ?? [])
      .filter((a) => (a.score ?? 0) >= MIN_SCORE && [a.name, ...(a.aliases ?? []).map((x) => x.name)].some((n) => n && matchName(n) === who))
      .sort((a, b) => totalVotes(b.tags) - totalVotes(a.tags))[0];
    return best ? votesToTags([best.tags]) : [];
  }
}

let shared: MusicBrainzClient | null = null;

/** One MusicBrainz client per process, so every lookup shares its one-request-a-second limit. */
export function sharedMusicBrainz(): MusicBrainzClient {
  shared ??= new MusicBrainzClient();
  return shared;
}
