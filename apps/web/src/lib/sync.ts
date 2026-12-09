import 'server-only';
import {
  applyChange,
  enrichTracks,
  matchesRule,
  planSmartPlaylist,
  restorePlaylist,
  ruleChips,
  type EnrichStep,
  type SmartPlaylistDefinition,
  type SpotifyClient,
  type TrackFacts,
  type TrackRef,
} from '@autosort/core';
import { and, eq, inArray, lt } from 'drizzle-orm';
import { db, schema } from '@/db';
import type { RunPlaylistResult, SmartPlaylist, Source, TrackSnapshot } from '@/db/schema';
import { dbCache, pruneCache } from './cache';
import { saveAutopilotPicks } from './autopilot';
import { COVER_CONCURRENCY, isMosaic, playlistImage, uploadCover } from './covers';
import { lastfmClient, noteTagSource } from './genres';
import { spotifyFor } from './spotify';

/** Suffix on playlists AutoSort creates in Spotify (the app shows the plain name). */
export const SPOTIFY_NAME_SUFFIX = ' (AutoSort)';
const RUN_RETENTION_DAYS = 30;

/**
 * Per-run lookup budgets sized to finish inside a 300-second function. Big libraries fill in over a
 * few runs. Spotify artist genres are off: Spotify no longer returns them to developer-mode apps.
 * Lyric lookups (LRCLIB, for Love Songs) take about a quarter second each and run four at a time.
 * Last.fm allows about 5 requests a second; MusicBrainz (genres without a Last.fm key, and original
 * years) about one, so its budgets are smaller. A song's year and its MusicBrainz song tags come
 * from the same request, so their budgets match.
 */
const BUDGET = {
  lastfm: { artists: 0, audio: 4000, lyrics: 300, years: 60, tags: 150, albumTags: 100, artistTags: 120 },
  musicbrainz: { artists: 0, audio: 4000, lyrics: 300, years: 40, tags: 40, albumTags: 30, artistTags: 60 },
};
/** Lookups stop starting this long into a run, leaving time to write playlists before the 300 s limit. */
const LOOKUP_WINDOW_MS = 170_000;
/**
 * Lookups already running at the deadline get this long to finish: a busy MusicBrainz retries one
 * request for up to ~25 s. After that the run stops waiting for them, saves what's cached and goes
 * on, so it always ends inside the 300 s limit with its progress saved.
 */
const LOOKUP_GRACE_MS = 30_000;

/** Wait for `work` until `by` (epoch ms). Null if it's still running then: it carries on, but its result and errors are dropped. */
async function settleBy<T>(work: Promise<T>, by: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), Math.max(0, by - Date.now()));
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
    work.catch(() => undefined);
  }
}
/** Shorter window when someone is waiting on the result (Sync now, creating or editing a playlist). */
export const WAITING_WINDOW_MS = 60_000;

/* ---------- Snapshots: compact facts kept from the last analysis ---------- */

export function toSnapshot(f: TrackFacts): TrackSnapshot {
  return {
    id: f.id,
    uri: f.uri,
    name: f.name,
    artists: f.artists.map((a) => a.name),
    album: f.album.name,
    imageUrl: f.album.imageUrl,
    addedAt: f.addedAt,
    explicit: f.explicit,
    durationMs: f.durationMs,
    year: f.year,
    decade: f.decade,
    genres: f.genres,
    genreBuckets: f.genreBuckets,
    genreNear: f.genreNear,
    genreConfidence: f.genreConfidence,
    genreReasons: f.genreReasons,
    tags: f.tags,
    moods: f.moods,
    themes: f.themes,
    camelot: f.camelot,
    tempo: f.audio?.tempo ?? null,
    energy: f.audio?.energy ?? null,
    valence: f.audio?.valence ?? null,
    danceability: f.audio?.danceability ?? null,
  };
}

/** Rebuild engine facts from a snapshot (enough for rules and sorting). */
export function fromSnapshot(s: TrackSnapshot): TrackFacts {
  const hasAudio = s.tempo !== null;
  return {
    id: s.id,
    uri: s.uri,
    name: s.name,
    artists: s.artists.map((name) => ({ id: null, name })),
    album: { name: s.album, releaseDate: s.year ? String(s.year) : null, releaseDatePrecision: s.year ? 'year' : null, imageUrl: s.imageUrl },
    durationMs: s.durationMs,
    explicit: s.explicit,
    isrc: null,
    addedAt: s.addedAt,
    genres: s.genres,
    tags: s.tags,
    genreBuckets: s.genreBuckets as TrackFacts['genreBuckets'],
    genreNear: (s.genreNear ?? []) as TrackFacts['genreNear'],
    genreScores: {},
    genreConfidence: s.genreConfidence ?? 'low',
    genreReasons: s.genreReasons ?? [],
    year: s.year,
    yearSource: s.year ? 'album' : null,
    decade: s.decade,
    audio: hasAudio
      ? {
          tempo: s.tempo ?? 0,
          key: -1,
          mode: 1,
          energy: s.energy ?? 0,
          valence: s.valence ?? 0,
          danceability: s.danceability ?? 0,
          acousticness: 0,
          instrumentalness: 0,
          speechiness: 0,
          liveness: 0,
          loudness: 0,
        }
      : null,
    camelot: s.camelot,
    moods: s.moods as TrackFacts['moods'],
    themes: s.themes as TrackFacts['themes'],
  };
}

/* ---------- Reading and analyzing sources ---------- */

async function readSourceTracks(client: SpotifyClient, source: Source): Promise<TrackRef[]> {
  if (source.kind === 'liked') return client.savedTracks();
  if (!source.playlistId) return [];
  return client.playlistTracks(source.playlistId);
}

/**
 * Budgets for one round of an analysis someone is watching. The services run side by side, so a
 * round takes about as long as its genre lookups. The page runs rounds until every song's genre
 * lookups are done (up to five; the nightly sync finishes the rest).
 */
const INTERACTIVE_BUDGET = {
  lastfm: { artists: 0, audio: 4000, lyrics: 500, years: 60, tags: 220, albumTags: 150, artistTags: 150 },
  musicbrainz: { artists: 0, audio: 4000, lyrics: 500, years: 50, tags: 50, albumTags: 40, artistTags: 80 },
};
const NO_LOOKUPS = { artists: 0, audio: 0, lyrics: 0, years: 0, tags: 0, albumTags: 0, artistTags: 0 };
/**
 * A watched round stops starting lookups this long after it starts. Reading the songs from Spotify
 * counts (a 5,000-song library takes a while), so the round still saves well inside 300 s.
 */
const ROUND_WINDOW_MS = 180_000;

/** Progress events streamed to the page while a source is analyzed. */
export type AnalyzeEvent =
  | { type: 'read'; total: number }
  | { type: 'step'; step: EnrichStep; done: number; total: number }
  | { type: 'done'; songs: number; pending: Record<EnrichStep, number> };

/** Read a source from Spotify, look up its data (within budget), and save the snapshot. */
export async function analyzeSource(
  client: SpotifyClient,
  source: Source,
  opts: { interactive?: boolean; onEvent?: (e: AnalyzeEvent) => void; deadline?: number } = {},
): Promise<TrackFacts[]> {
  const startedAt = Date.now();
  const refs = await readSourceTracks(client, source);
  opts.onEvent?.({ type: 'read', total: refs.length });
  const lastfm = lastfmClient();
  const provider = lastfm ? 'lastfm' : 'musicbrainz';
  const base = { spotify: client, cache: dbCache, lastfm };
  // Once the run stops waiting for lookups, any that are still finishing don't report progress.
  let reporting = true;
  const onProgress = (e: { step: EnrichStep; done: number; total: number }) => {
    if (reporting) opts.onEvent?.({ type: 'step', ...e });
  };

  let result;
  if (opts.interactive) {
    const B = INTERACTIVE_BUDGET[provider];
    const deadline = opts.deadline ?? startedAt + ROUND_WINDOW_MS;
    const tags = { tags: B.tags, albumTags: B.albumTags, artistTags: B.artistTags };
    // ReccoBeats, LRCLIB, MusicBrainz and Last.fm are separate services: look them up side by side,
    // then classify everything from the cache. Without Last.fm, years and genres both come from
    // MusicBrainz, one request at a time, so they share one pass. Lyrics follow audio in the first pass.
    const passes = await settleBy(Promise.all([
      enrichTracks(refs, { ...base, budget: { ...NO_LOOKUPS, audio: B.audio, lyrics: B.lyrics }, deadline, onProgress }),
      lastfm
        ? enrichTracks(refs, { ...base, budget: { ...NO_LOOKUPS, years: B.years }, deadline, onProgress })
        : enrichTracks(refs, { ...base, budget: { ...NO_LOOKUPS, years: B.years, ...tags }, deadline, onProgress }),
      lastfm ? enrichTracks(refs, { ...base, budget: { ...NO_LOOKUPS, ...tags }, deadline, onProgress }) : null,
    ]), deadline + LOOKUP_GRACE_MS);
    reporting = false;
    result = await enrichTracks(refs, { ...base, budget: NO_LOOKUPS });
    if (passes) {
      // The final pass only reads the cache; keep what's still pending from the lookup passes.
      // (If they ran over, its own count of what isn't cached yet stands.)
      const tagPass = passes[2] ?? passes[1];
      result.pending = { ...result.pending, lyrics: passes[0].pending.lyrics, years: passes[1].pending.years, tags: tagPass.pending.tags, albumTags: tagPass.pending.albumTags, artistTags: tagPass.pending.artistTags };
      await noteTagSource(tagPass);
    }
  } else {
    const deadline = opts.deadline ?? startedAt + LOOKUP_WINDOW_MS;
    const looked = await settleBy(enrichTracks(refs, { ...base, budget: BUDGET[provider], deadline, onProgress }), deadline + LOOKUP_GRACE_MS);
    reporting = false;
    result = looked ?? (await enrichTracks(refs, { ...base, budget: NO_LOOKUPS }));
    if (looked) await noteTagSource(looked);
  }

  await db()
    .update(schema.sources)
    .set({ snapshot: result.tracks.map(toSnapshot), snapshotAt: new Date(), pending: result.pending })
    .where(eq(schema.sources.id, source.id));
  opts.onEvent?.({ type: 'done', songs: result.tracks.length, pending: result.pending });
  return result.tracks;
}

/** Merge several sources' facts; a song in more than one keeps its newest "date added". */
function mergeFacts(lists: TrackFacts[][]): TrackFacts[] {
  const out = new Map<string, TrackFacts>();
  for (const list of lists) {
    for (const t of list) {
      const prev = out.get(t.id);
      if (!prev || (t.addedAt ?? '') > (prev.addedAt ?? '')) out.set(t.id, t);
    }
  }
  return [...out.values()];
}

function definitionOf(p: SmartPlaylist): SmartPlaylistDefinition {
  return { id: p.id, name: p.name, rule: p.rule, order: p.order, sync: p.sync, include: p.include, exclude: p.exclude, pinned: p.pinned };
}

/* ---------- Locks (one run per user at a time) ---------- */

async function withLock<T>(userId: string, fn: () => Promise<T>): Promise<T | null> {
  const key = `lock:${userId}`;
  const now = Date.now();
  const [row] = await db().select().from(schema.appSettings).where(eq(schema.appSettings.key, key));
  if (row && typeof row.value === 'number' && now - row.value < 10 * 60_000) return null;
  await db()
    .insert(schema.appSettings)
    .values({ key, value: now })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value: now, updatedAt: new Date() } });
  try {
    return await fn();
  } finally {
    await db().delete(schema.appSettings).where(eq(schema.appSettings.key, key));
  }
}

/* ---------- Sync ---------- */

export interface SyncOptions {
  kind: 'daily' | 'manual' | 'create' | 'edit';
  /** Limit to these smart playlists (default: every un-paused one). */
  smartPlaylistIds?: string[];
  /** Stop starting data lookups at this time (epoch ms). Default: 170 s into a daily run, 60 s otherwise. */
  lookupDeadline?: number;
}

/**
 * Bring a user's smart playlists up to date: read and analyze their sources, plan each
 * playlist, write the changes to Spotify, and log the run (with undo data).
 * Returns the run id, or null if another run for this user is in progress.
 */
export async function syncUser(userId: string, opts: SyncOptions): Promise<string | null> {
  return withLock(userId, async () => {
    const d = db();
    const [run] = await d.insert(schema.syncRuns).values({ userId, kind: opts.kind }).returning({ id: schema.syncRuns.id });
    const runId = run!.id;
    const results: RunPlaylistResult[] = [];
    const restore: Record<string, string[]> = {};
    const created: string[] = [];
    const needCovers: Array<{ playlistId: string; name: string; rule: SmartPlaylist['rule'] }> = [];
    try {
      const client = await spotifyFor(userId);
      const everyPlaylist = await d.select().from(schema.smartPlaylists).where(eq(schema.smartPlaylists.userId, userId));
      let playlists = everyPlaylist;
      playlists = opts.smartPlaylistIds ? playlists.filter((p) => opts.smartPlaylistIds!.includes(p.id)) : playlists.filter((p) => !p.paused);
      const userSources = await d.select().from(schema.sources).where(eq(schema.sources.userId, userId));
      const neededSourceIds = new Set(opts.smartPlaylistIds ? playlists.flatMap((p) => p.sourceIds) : userSources.map((s) => s.id));

      const factsBySource = new Map<string, TrackFacts[]>();
      const deadline = opts.lookupDeadline ?? Date.now() + (opts.kind === 'daily' ? LOOKUP_WINDOW_MS : WAITING_WINDOW_MS);
      for (const source of userSources.filter((s) => neededSourceIds.has(s.id))) {
        factsBySource.set(source.id, await analyzeSource(client, source, { deadline }));
      }

      // Autopilot: on a full run, create any new playlists AutoSort now recommends (e.g. the
      // library grew into a new genre), so they sync in this same run.
      if (!opts.smartPlaylistIds) {
        const known = [...everyPlaylist];
        for (const source of userSources) {
          const facts = factsBySource.get(source.id);
          if (!facts) continue;
          const added = await saveAutopilotPicks(userId, source, facts, known);
          known.push(...added);
          playlists.push(...added);
        }
      }

      for (const p of playlists) {
        const result: RunPlaylistResult = { smartPlaylistId: p.id, playlistId: p.spotifyPlaylistId, name: p.name, added: 0, removed: 0 };
        try {
          const facts = mergeFacts(p.sourceIds.map((id) => factsBySource.get(id) ?? []));
          let playlistId = p.spotifyPlaylistId;
          let current: TrackRef[] = [];
          if (playlistId) {
            current = await client.playlistTracks(playlistId);
          } else {
            const description = `${ruleChips(p.rule).join(' · ')} · Kept in sync by AutoSort`.slice(0, 300);
            playlistId = (await client.createPlaylist({ name: `${p.name}${SPOTIFY_NAME_SUFFIX}`, description })).id;
            created.push(playlistId);
            needCovers.push({ playlistId, name: p.name, rule: p.rule });
            result.created = true;
            result.playlistId = playlistId;
          }
          const plan = planSmartPlaylist({ definition: definitionOf(p), sourceTracks: facts, currentTracks: current, state: { managedTrackIds: p.managedTrackIds } });
          if (plan.change.kind !== 'noop') {
            if (current.length) restore[playlistId] = plan.currentUris;
            await applyChange(client, playlistId, plan.change);
          }
          result.added = plan.addedTrackIds.length;
          result.removed = plan.removedTrackIds.length;
          if (plan.userRemovedTrackIds.length) result.keptOut = plan.userRemovedTrackIds.length;
          await d
            .update(schema.smartPlaylists)
            .set({
              spotifyPlaylistId: playlistId,
              managedTrackIds: plan.nextState.managedTrackIds,
              // Songs the user deleted in Spotify stay out from now on.
              ...(plan.userRemovedTrackIds.length ? { exclude: [...new Set([...p.exclude, ...plan.userRemovedTrackIds])] } : {}),
              trackCount: plan.desiredUris.length,
              lastSyncedAt: new Date(),
              lastAddedCount: plan.addedTrackIds.length,
              lastError: null,
            })
            .where(eq(schema.smartPlaylists.id, p.id));
        } catch (err) {
          result.error = err instanceof Error ? err.message : String(err);
          await d.update(schema.smartPlaylists).set({ lastError: result.error }).where(eq(schema.smartPlaylists.id, p.id));
        }
        results.push(result);
      }

      // Covers. "Album mosaic" (the default): Spotify makes the cover itself from the playlist's
      // albums, so nothing is uploaded; just remember its current address. Photo or designed: one for
      // every new playlist, plus any still showing Spotify's mosaic (an earlier upload failed); a
      // cover the user set in Spotify is left alone. Failures don't fail the run.
      const [person] = await d.select({ coverStyle: schema.users.coverStyle }).from(schema.users).where(eq(schema.users.id, userId));
      const coverStyle = person?.coverStyle ?? 'mosaic';
      const coverQueue = new Map(coverStyle === 'mosaic' ? [] : needCovers.map((c) => [c.playlistId, c]));
      const images = new Map<string, string | null>();
      for (const r of results) {
        if (!r.playlistId || r.error || coverQueue.has(r.playlistId)) continue;
        const p = playlists.find((x) => x.id === r.smartPlaylistId);
        if (!p) continue;
        if (coverStyle === 'mosaic') {
          images.set(r.playlistId, await playlistImage(client, r.playlistId).catch(() => p.imageUrl));
          continue;
        }
        if (p.imageUrl && !isMosaic(p.imageUrl)) continue;
        const url = await playlistImage(client, r.playlistId).catch(() => undefined);
        if (url === undefined) continue;
        images.set(r.playlistId, url);
        if (isMosaic(url)) coverQueue.set(r.playlistId, { playlistId: r.playlistId, name: p.name, rule: p.rule });
      }
      const queue = [...coverQueue.values()].slice(0, 24);
      for (let i = 0; i < queue.length; i += COVER_CONCURRENCY) {
        const batch = queue.slice(i, i + COVER_CONCURRENCY);
        const settled = await Promise.allSettled(batch.map((c) => uploadCover(client, c.playlistId, c, coverStyle === 'photo' ? 'photo' : 'designed')));
        settled.forEach((s, j) => {
          if (s.status === 'rejected') console.error(`Cover upload failed for "${batch[j]!.name}":`, s.reason instanceof Error ? s.reason.message : s.reason);
        });
      }
      if (queue.length) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        for (const c of queue) images.set(c.playlistId, await playlistImage(client, c.playlistId).catch(() => null));
      }
      for (const r of results) {
        if (r.smartPlaylistId && r.playlistId && images.has(r.playlistId)) {
          await d.update(schema.smartPlaylists).set({ imageUrl: images.get(r.playlistId) ?? null }).where(eq(schema.smartPlaylists.id, r.smartPlaylistId));
        }
      }

      const allPlaylists = await d.select().from(schema.smartPlaylists).where(eq(schema.smartPlaylists.userId, userId));
      const unmatchedIds = new Set<string>();
      for (const [sourceId, facts] of factsBySource) {
        const fed = allPlaylists.filter((p) => p.sourceIds.includes(sourceId));
        for (const t of facts) {
          if (!fed.some((p) => !p.exclude.includes(t.id) && (p.include.includes(t.id) || matchesRule(t, p.rule)))) unmatchedIds.add(t.id);
        }
      }
      const unmatched = unmatchedIds.size;
      const failed = results.filter((r) => r.error).length;
      const addedTotal = results.reduce((n, r) => n + r.added, 0);
      await d
        .update(schema.syncRuns)
        .set({
          status: failed === 0 ? 'ok' : failed === results.length && results.length > 0 ? 'error' : 'partial',
          finishedAt: new Date(),
          results,
          restore,
          createdPlaylistIds: created,
          unmatched,
          summary:
            created.length > 0
              ? `Created ${created.length} playlist${created.length === 1 ? '' : 's'}`
              : `${addedTotal} new song${addedTotal === 1 ? '' : 's'} filed`,
        })
        .where(eq(schema.syncRuns.id, runId));
    } catch (err) {
      await d
        .update(schema.syncRuns)
        .set({ status: 'error', finishedAt: new Date(), error: err instanceof Error ? err.message : String(err), results, restore, createdPlaylistIds: created })
        .where(eq(schema.syncRuns.id, runId));
      throw err;
    }
    return runId;
  });
}

/** Undo a run: put changed playlists back in their old order and delete playlists it created. */
export async function undoRun(userId: string, runId: string): Promise<void> {
  const d = db();
  const [run] = await d.select().from(schema.syncRuns).where(and(eq(schema.syncRuns.id, runId), eq(schema.syncRuns.userId, userId)));
  if (!run || run.undoneAt) return;
  const client = await spotifyFor(userId);
  for (const [playlistId, uris] of Object.entries(run.restore)) await restorePlaylist(client, playlistId, uris);
  if (run.createdPlaylistIds.length) {
    await client.removeFromLibrary(run.createdPlaylistIds.map((id) => `spotify:playlist:${id}`));
    await d
      .delete(schema.smartPlaylists)
      .where(and(eq(schema.smartPlaylists.userId, userId), inArray(schema.smartPlaylists.spotifyPlaylistId, run.createdPlaylistIds)));
  }
  await d.update(schema.syncRuns).set({ undoneAt: new Date() }).where(eq(schema.syncRuns.id, runId));
  await d.insert(schema.syncRuns).values({
    userId,
    kind: 'restore',
    status: 'ok',
    finishedAt: new Date(),
    summary: `Undid a ${run.kind} run from ${run.startedAt.toISOString().slice(0, 10)}`,
  });
}

/** The daily job: sync everyone who's connected, then tidy up old runs and cache rows. */
export async function syncEveryone(): Promise<{ users: number; errors: number }> {
  const d = db();
  const people = await d
    .select({ id: schema.users.id })
    .from(schema.users)
    .innerJoin(schema.spotifyAccounts, eq(schema.spotifyAccounts.userId, schema.users.id))
    .where(eq(schema.spotifyAccounts.status, 'connected'));
  let errors = 0;
  // Everyone shares one function run, so they share one window for data lookups too.
  const lookupDeadline = Date.now() + LOOKUP_WINDOW_MS;
  for (const p of people) {
    try {
      await syncUser(p.id, { kind: 'daily', lookupDeadline });
    } catch {
      errors++;
    }
  }
  await d.delete(schema.syncRuns).where(lt(schema.syncRuns.startedAt, new Date(Date.now() - RUN_RETENTION_DAYS * 86_400_000)));
  await pruneCache();
  await d
    .insert(schema.appSettings)
    .values({ key: 'last_cron_at', value: new Date().toISOString() })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value: new Date().toISOString(), updatedAt: new Date() } });
  return { users: people.length, errors };
}
