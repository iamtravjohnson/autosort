import { DAY, memoryCache, type Cache } from './cache.js';
import { classifyTrack } from './classify.js';
import { cleanAlbum, cleanTitle } from './genre.js';
import { isLastfmKeyError } from './sources/lastfm.js';
import { LrclibClient } from './sources/lrclib.js';
import { sharedMusicBrainz, type MusicBrainzClient } from './sources/musicbrainz.js';
import { ReccoBeatsClient } from './sources/reccobeats.js';
import type { SpotifyArtist, SpotifyClient } from './spotify/client.js';
import type { AudioFeatures, LyricStats, Tag, TrackFacts, TrackRef } from './types.js';
import { chunk, uniq } from './util.js';

export type EnrichStep = 'artists' | 'audio' | 'lyrics' | 'years' | 'tags' | 'albumTags' | 'artistTags';
type TagStep = 'tags' | 'albumTags' | 'artistTags';

/** A source of crowd tags for a song, its album and its artist: Last.fm or MusicBrainz. */
export interface TagSource {
  /** `isrc` is passed when known; MusicBrainz uses it to find the exact recording. */
  trackTopTags(artist: string, track: string, isrc?: string): Promise<Tag[]>;
  albumTopTags(artist: string, album: string): Promise<Tag[]>;
  artistTopTags(artist: string): Promise<Tag[]>;
}

export type TagProvider = 'lastfm' | 'musicbrainz';

export interface EnrichOptions {
  /**
   * Only used for Spotify artist genres, which Spotify no longer returns to most apps. The step is
   * off by default (budget 0); give `budget.artists` a value to try it.
   */
  spotify?: Pick<SpotifyClient, 'artists'>;
  /** Where looked-up data is kept between runs. Default: in-memory (nothing persists). */
  cache?: Cache;
  /** Audio features. Default: a keyless ReccoBeats client. Pass null to skip. */
  reccobeats?: Pick<ReccoBeatsClient, 'audioFeatures'> | null;
  /**
   * Lyric counts for Love Songs (lines about love, a breakup, faith). Default: a keyless LRCLIB
   * client. Only the counts are cached; the lyrics aren't kept. Pass null to skip.
   */
  lrclib?: Pick<LrclibClient, 'lyricStatsMany'> | null;
  /**
   * Original release years, and the song, album and artist tags that genres are worked out from
   * (unless `lastfm` is given). Free, no key. Default: `sharedMusicBrainz()`, one client per
   * process so parallel runs share its one-request-a-second limit. An object with only
   * `originalYear` is used for years alone. Pass null to skip both.
   */
  musicbrainz?: (Pick<MusicBrainzClient, 'originalYear'> & Partial<TagSource>) | null;
  /**
   * Last.fm crowd tags instead of MusicBrainz's: more of them, including moods and themes ("sad",
   * "love songs"). Since 1 December 2026, Last.fm API keys need a Last.fm Pro subscription. If
   * Last.fm rejects the key, the run switches to MusicBrainz (and reports the error).
   */
  lastfm?: TagSource | null;
  /**
   * Max uncached lookups per step in this run. Lookups are cached, so repeated runs
   * (e.g. a daily job) finish a big library over time. Tag steps default to `DEFAULT_BUDGET` with
   * Last.fm and to the smaller `MUSICBRAINZ_TAG_BUDGET` with MusicBrainz (~1 request a second).
   */
  budget?: Partial<Record<EnrichStep, number>>;
  /**
   * Stop starting new lookups at this time (ms since the epoch); the rest stays pending for the next
   * run. Useful in time-limited jobs, since MusicBrainz lookups take about a second each.
   */
  deadline?: number;
  ttlDays?: Partial<Record<EnrichStep | 'misses', number>>;
  onProgress?: (event: { step: EnrichStep; done: number; total: number }) => void;
}

export interface EnrichResult {
  tracks: TrackFacts[];
  /** Lookups still to do (over budget, past the deadline, or failed). Run again later to fill them in. */
  pending: Record<EnrichStep, number>;
  complete: boolean;
  /** `code` is 'lastfm-key-rejected' when Last.fm refused the key (MusicBrainz was used instead). */
  errors: Array<{ step: EnrichStep; message: string; code?: 'lastfm-key-rejected' }>;
  /** Where this run's song, album and artist tags came from (null: no tag source). */
  tagSource: TagProvider | null;
}

export const DEFAULT_BUDGET: Record<EnrichStep, number> = { artists: 0, audio: 4000, lyrics: 300, years: 40, tags: 250, albumTags: 150, artistTags: 150 };
/** Tag-step budgets when tags come from MusicBrainz: about two minutes of lookups. */
export const MUSICBRAINZ_TAG_BUDGET: Record<TagStep, number> = { tags: 40, albumTags: 30, artistTags: 50 };
const DEFAULT_TTL_DAYS = { artists: 30, audio: 90, lyrics: 180, years: 180, tags: 60, albumTags: 60, artistTags: 30, misses: 7 };

const NS: Record<Exclude<EnrichStep, TagStep>, string> = {
  artists: 'spotify:artist-genres',
  audio: 'reccobeats:audio',
  lyrics: 'lrclib:lyric-stats',
  years: 'musicbrainz:year',
};
/** Tag caches are kept per provider ("lastfm:song-tags", "musicbrainz:song-tags"…). */
/** A step gives up for this run after this many failed batches in a row. */
const MAX_FAILED_BATCHES = 3;
const TAG_NS: Record<TagStep, string> ={ tags: 'song-tags', albumTags: 'album-tags', artistTags: 'artist-tags' };
const TAG_STEPS = Object.keys(TAG_NS) as TagStep[];
/**
 * MusicBrainz lookups take a second or more each (longer when it's busy), so they run in small
 * batches: progress is saved, and the deadline is checked, every few lookups.
 */
const MB_BATCH = 5;

const isTagSource = (x: Partial<TagSource> | null | undefined): x is TagSource =>
  typeof x?.trackTopTags === 'function' && typeof x.albumTopTags === 'function' && typeof x.artistTopTags === 'function';

const mainArtist = (t: TrackRef) => t.artists[0]?.name ?? '';
const tagKey = (t: TrackRef) => `${mainArtist(t)}\u0000${cleanTitle(t.name)}`.toLowerCase();
const albumKey = (t: TrackRef) => `${mainArtist(t)}\u0000${cleanAlbum(t.album.name)}`.toLowerCase();

/** Merge several tag lists, keeping each tag's highest count. */
function mergeTags(lists: Array<readonly Tag[]>): Tag[] {
  const best = new Map<string, Tag>();
  for (const list of lists) for (const tag of list) {
    const key = tag.name.toLowerCase();
    if ((best.get(key)?.count ?? -1) < tag.count) best.set(key, tag);
  }
  return [...best.values()].sort((a, b) => b.count - a.count);
}

/**
 * Gather genres, audio features, original years and tags for tracks, then classify them.
 * Uses the cache first and stays within `budget`, so it's safe to call from a time-limited job.
 */
export async function enrichTracks(tracks: readonly TrackRef[], opts: EnrichOptions): Promise<EnrichResult> {
  const cache = opts.cache ?? memoryCache();
  const ttl = { ...DEFAULT_TTL_DAYS, ...opts.ttlDays };
  const reccobeats = opts.reccobeats === undefined ? new ReccoBeatsClient() : opts.reccobeats;
  const lrclib = opts.lrclib === undefined ? new LrclibClient() : opts.lrclib;
  const musicbrainz = opts.musicbrainz === undefined ? sharedMusicBrainz() : opts.musicbrainz;
  const lastfm = opts.lastfm ?? null;
  const mbTags = isTagSource(musicbrainz) ? musicbrainz : null;
  // Tag budgets follow the provider unless the caller set them.
  const budget: Record<EnrichStep, number> = { ...DEFAULT_BUDGET, ...(!lastfm && mbTags ? MUSICBRAINZ_TAG_BUDGET : {}), ...opts.budget };
  const pending: Record<EnrichStep, number> = { artists: 0, audio: 0, lyrics: 0, years: 0, tags: 0, albumTags: 0, artistTags: 0 };
  const errors: EnrichResult['errors'] = [];
  let keyRejected = false;

  /**
   * Shared cache-then-fetch loop for each step. `other` is another provider's cache for the same
   * data: its values fill keys this one has nothing for, and with `counts` they also stand in for
   * a lookup (so switching providers doesn't redo work that's already cached).
   */
  async function lookup<T>(
    step: EnrichStep,
    namespace: string,
    keys: string[],
    fetchMany: (keys: string[]) => Promise<Map<string, T | null>>,
    batchSize: number,
    other?: { namespace: string; counts: boolean },
  ): Promise<Map<string, T | null>> {
    const known = await cache.getMany<T>(namespace, keys);
    const borrowed = other ? await cache.getMany<T>(other.namespace, keys.filter((k) => (known.get(k) ?? null) === null)) : new Map<string, T | null>();
    const fill = () => {
      for (const [k, v] of borrowed) if (v !== null && (known.get(k) ?? null) === null) known.set(k, v);
    };
    if (other?.counts) fill();
    const missing = keys.filter((k) => !known.has(k));
    const todo = missing.slice(0, budget[step]);
    pending[step] = missing.length - todo.length;
    let done = 0;
    let failedInARow = 0;
    for (const batch of chunk(todo, batchSize)) {
      if (opts.deadline !== undefined && Date.now() >= opts.deadline) {
        pending[step] += todo.length - done;
        break;
      }
      try {
        const found = await fetchMany(batch);
        const hits: Array<[string, T | null]> = [];
        const misses: Array<[string, T | null]> = [];
        for (const key of batch) {
          const value = found.has(key) ? (found.get(key) ?? null) : null;
          known.set(key, value);
          (value === null ? misses : hits).push([key, value]);
        }
        if (hits.length) await cache.setMany(namespace, hits, ttl[step] * DAY);
        if (misses.length) await cache.setMany(namespace, misses, ttl.misses * DAY);
        failedInARow = 0;
      } catch (err) {
        const rejected = isLastfmKeyError(err);
        keyRejected ||= rejected;
        errors.push({ step, message: err instanceof Error ? err.message : String(err), ...(rejected ? { code: 'lastfm-key-rejected' as const } : {}) });
        // A rejected key, or a source that keeps failing, ends the step. A one-off failure (MusicBrainz
        // often answers 503 "busy" even after retries) only skips this batch, which stays pending.
        if (rejected || ++failedInARow >= MAX_FAILED_BATCHES) {
          pending[step] += todo.length - done;
          break;
        }
        pending[step] += batch.length;
      }
      done += batch.length;
      opts.onProgress?.({ step, done, total: todo.length });
    }
    fill();
    return known;
  }

  // 1. Artist genres (Spotify). Off by default: Spotify stopped returning them to most apps.
  const spotify = opts.spotify;
  const artistIds = uniq(tracks.flatMap((t) => t.artists.map((a) => a.id).filter((id): id is string => Boolean(id))));
  const genres =
    spotify && budget.artists > 0
      ? await lookup<string[]>(
          'artists',
          NS.artists,
          artistIds,
          async (ids) => {
            const found: Map<string, SpotifyArtist | null> = await spotify.artists(ids);
            return new Map([...found].map(([id, a]) => [id, a ? a.genres : null]));
          },
          20,
        )
      : new Map<string, string[] | null>();

  // 2. Audio features (ReccoBeats).
  const audio = reccobeats
    ? await lookup<AudioFeatures>('audio', NS.audio, uniq(tracks.map((t) => t.id)), (ids) => reccobeats.audioFeatures(ids) as Promise<Map<string, AudioFeatures | null>>, 200)
    : new Map<string, AudioFeatures | null>();

  // 3. Lyric counts (LRCLIB), for Love Songs. Quick lookups, so they go before MusicBrainz's slow ones.
  const byId = new Map(tracks.map((t) => [t.id, t]));
  const lyrics = lrclib
    ? await lookup<LyricStats>('lyrics', NS.lyrics, [...byId.keys()], (ids) => lrclib.lyricStatsMany(ids.map((id) => byId.get(id) as TrackRef)), 20)
    : new Map<string, LyricStats | null>();

  // 4. Crowd tags for the song, its album and its artists, each cached on its own, per provider
  //    (Last.fm's caches keep their old names, so existing data stays valid).
  const byTagKey = new Map(tracks.map((t) => [tagKey(t), t]));
  const byAlbumKey = new Map(tracks.filter((t) => t.album.name).map((t) => [albumKey(t), t]));
  // Artists with the most songs first: one lookup gives all of an artist's songs a genre, so a tight
  // budget (a big library's first rounds) covers the most songs. Featured artists come last.
  const songsByArtist = new Map<string, number>();
  for (const t of tracks) {
    const name = mainArtist(t).toLowerCase();
    if (name) songsByArtist.set(name, (songsByArtist.get(name) ?? 0) + 1);
  }
  const mainArtists = [...songsByArtist.keys()].sort((a, b) => (songsByArtist.get(b) ?? 0) - (songsByArtist.get(a) ?? 0));
  const artistNames = uniq([...mainArtists, ...tracks.flatMap((t) => t.artists.slice(1).map((a) => a.name.toLowerCase())).filter(Boolean)]);
  const nameOf = new Map(tracks.flatMap((t) => t.artists.map((a) => [a.name.toLowerCase(), a.name] as const)));
  const top = (list: Tag[]) => (list.length ? list.slice(0, 12) : null);

  /**
   * Look up every level from one source. Stops early (returns null) if Last.fm rejects the key.
   * Cached tags from the other provider fill the gaps: with Last.fm, MusicBrainz tags cover songs it
   * hasn't looked up yet; with MusicBrainz, cached Last.fm tags are used until they expire.
   */
  async function tagLookups(source: TagSource, provider: TagProvider) {
    const otherProvider: TagProvider = provider === 'lastfm' ? 'musicbrainz' : 'lastfm';
    const each = (step: TagStep, keys: string[], fetchOne: (key: string) => Promise<Tag[]>) =>
      lookup<Tag[]>(
        step,
        `${provider}:${TAG_NS[step]}`,
        keys,
        async (batch) => {
          const out = new Map<string, Tag[] | null>();
          for (const key of batch) out.set(key, top(await fetchOne(key)));
          return out;
        },
        provider === 'musicbrainz' ? MB_BATCH : 10,
        { namespace: `${otherProvider}:${TAG_NS[step]}`, counts: provider === 'musicbrainz' },
      );

    // Artists first: one artist lookup covers all of that artist's songs, and artist tags alone give
    // nearly as good a genre (measured on the Billboard eval). Then each song's own tags, then albums.
    const artistTags = await each('artistTags', artistNames, (key) => source.artistTopTags(nameOf.get(key) ?? key));
    if (keyRejected) return null;
    const songTags = await each('tags', [...byTagKey.keys()], async (key) => {
      const t = byTagKey.get(key) as TrackRef;
      if (!mainArtist(t)) return [];
      return t.isrc ? source.trackTopTags(mainArtist(t), cleanTitle(t.name), t.isrc) : source.trackTopTags(mainArtist(t), cleanTitle(t.name));
    });
    if (keyRejected) return null;
    const albumTags = await each('albumTags', [...byAlbumKey.keys()], async (key) => {
      const t = byAlbumKey.get(key) as TrackRef;
      return mainArtist(t) ? source.albumTopTags(mainArtist(t), cleanAlbum(t.album.name)) : [];
    });
    if (keyRejected) return null;
    return { songTags, albumTags, artistTags };
  }

  let tagSource: TagProvider | null = lastfm ? 'lastfm' : mbTags ? 'musicbrainz' : null;
  let found = lastfm ? await tagLookups(lastfm, 'lastfm') : mbTags ? await tagLookups(mbTags, 'musicbrainz') : null;
  if (lastfm && keyRejected) {
    // A Last.fm key without Pro stops working, so carry on with MusicBrainz at its own budget.
    for (const step of TAG_STEPS) pending[step] = 0;
    tagSource = mbTags ? 'musicbrainz' : null;
    for (const step of TAG_STEPS) budget[step] = Math.min(budget[step], MUSICBRAINZ_TAG_BUDGET[step]);
    keyRejected = false;
    found = mbTags ? await tagLookups(mbTags, 'musicbrainz') : null;
  }
  const none = new Map<string, Tag[] | null>();
  const songTags = found?.songTags ?? none;
  const albumTags = found?.albumTags ?? none;
  const artistTags = found?.artistTags ?? none;

  // 5. Original release years (MusicBrainz, by ISRC). After the tags, so a big library's first rounds
  //    go to genres; song tags already searched each song's ISRC, so most years come without a request.
  const years = musicbrainz
    ? await lookup<number>(
        'years',
        NS.years,
        uniq(tracks.map((t) => t.isrc).filter((i): i is string => Boolean(i))),
        async (isrcs) => {
          const out = new Map<string, number | null>();
          for (const isrc of isrcs) out.set(isrc, await musicbrainz.originalYear(isrc));
          return out;
        },
        MB_BATCH,
      )
    : new Map<string, number | null>();

  const facts = tracks.map((track) => {
    const [main, ...featured] = track.artists;
    return classifyTrack({
      track,
      artistGenres: main?.id ? (genres.get(main.id) ?? []) : [],
      audio: audio.get(track.id) ?? null,
      lyrics: lyrics.get(track.id) ?? null,
      originalYear: track.isrc ? (years.get(track.isrc) ?? null) : null,
      tags: songTags.get(tagKey(track)) ?? [],
      albumTags: track.album.name ? (albumTags.get(albumKey(track)) ?? []) : [],
      artistTags: main ? (artistTags.get(main.name.toLowerCase()) ?? []) : [],
      featuredTags: mergeTags(featured.map((a) => artistTags.get(a.name.toLowerCase()) ?? [])),
    });
  });

  return { tracks: facts, pending, complete: Object.values(pending).every((n) => n === 0), errors, tagSource };
}
