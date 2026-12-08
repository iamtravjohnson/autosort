import 'server-only';
import { LastfmClient, type EnrichResult } from '@autosort/core';
import { eq } from 'drizzle-orm';
import { db, schema } from '@/db';

/*
 * Genres come from song, album and artist tags. By default those come from MusicBrainz: free, no
 * key. LASTFM_API_KEY switches to Last.fm, which has more tags (moods and themes too), but since
 * 1 December 2026 Last.fm API keys need a Last.fm Pro subscription. If Last.fm rejects the key,
 * the engine switches to MusicBrainz for that run, and Settings says so.
 */

const REJECTED_KEY = 'lastfm_rejected_at';

export function lastfmClient(): LastfmClient | null {
  const key = process.env.LASTFM_API_KEY?.trim();
  return key ? new LastfmClient({ apiKey: key }) : null;
}

/** Remember whether Last.fm rejected the key on this run, for Settings. */
export async function noteTagSource(result: Pick<EnrichResult, 'errors' | 'tagSource'>): Promise<void> {
  if (!process.env.LASTFM_API_KEY?.trim()) return;
  const rejected = result.errors.find((e) => e.code === 'lastfm-key-rejected');
  if (rejected) {
    console.warn(`${rejected.message} Used MusicBrainz for genres instead.`);
    const now = new Date();
    await db()
      .insert(schema.appSettings)
      .values({ key: REJECTED_KEY, value: now.toISOString() })
      .onConflictDoUpdate({ target: schema.appSettings.key, set: { value: now.toISOString(), updatedAt: now } });
  } else if (result.tagSource === 'lastfm') {
    await db().delete(schema.appSettings).where(eq(schema.appSettings.key, REJECTED_KEY));
  }
}

/** When Last.fm last rejected the key (null if it hasn't, or there's no key). */
export async function lastfmRejectedAt(): Promise<Date | null> {
  if (!process.env.LASTFM_API_KEY?.trim()) return null;
  const [row] = await db().select().from(schema.appSettings).where(eq(schema.appSettings.key, REJECTED_KEY));
  const at = row ? new Date(String(row.value)) : null;
  return at && !Number.isNaN(at.getTime()) ? at : null;
}
