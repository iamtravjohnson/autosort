import { site } from '@/lib/site';

/** Real release history. Newest first. */

export type ChangeKind = 'New' | 'Improved' | 'Fixed';

export interface Release {
  /** Anchor id on /changelog and RSS guid. */
  id: string;
  product: 'App' | 'Engine' | 'Website';
  /** e.g. "v0.2.1"; the website entry uses its domain instead. */
  version: string;
  /** ISO date (YYYY-MM-DD). */
  date: string;
  title: string;
  latest?: boolean;
  items: Array<{ kind: ChangeKind; text: string }>;
  /** "Release notes on GitHub ↗" target. */
  notesUrl: string;
  npmUrl?: string;
}

export const releases: Release[] = [
  {
    id: 'app-v0-6-2',
    product: 'App',
    version: 'v0.6.2',
    date: '2026-12-09',
    title: 'Big libraries get genres in the first few minutes',
    latest: true,
    items: [
      { kind: 'Improved', text: 'The first analysis of a big library looks up artists before songs, starting with the artists you have the most songs by: one lookup gives all of their songs a genre. In a simulated analysis of 602 Billboard chart number ones, the first round gives 261 songs a genre instead of 39, and five rounds give 537 instead of 227. Song and album tags and original release years fill in after, and the final genres are the same.' },
    ],
    notesUrl: `${site.github}/tree/main/apps/web`,
  },
  {
    id: 'engine-v0-5-1',
    product: 'Engine',
    version: 'v0.5.1',
    date: '2026-12-09',
    title: 'Busiest artists first',
    items: [
      { kind: 'Improved', text: '`enrichTracks` looks up artist tags first, ordered by how many of the songs each artist has (featured artists last), then song tags, album tags and original years. Artist tags alone give 94.7% of chart songs a genre (81.6% the chart’s own) against 72.1% for song tags alone, so a tight budget covers far more songs. Results with every lookup done are unchanged.' },
    ],
    notesUrl: `${site.github}/tree/main/packages/core`,
    npmUrl: `${site.npm}/v/0.5.1`,
  },
  {
    id: 'app-v0-6-1',
    product: 'App',
    version: 'v0.6.1',
    date: '2026-12-09',
    title: 'Big libraries save their analysis on Vercel',
    items: [
      { kind: 'Fixed', text: 'Analyzing a large library (thousands of songs) could run past Vercel’s 5-minute limit and end with “The analysis stopped early”, before any genres were saved. Each round now times its lookups from the moment it starts, stops waiting for slow MusicBrainz requests after 30 seconds, and saves what it found, so genres fill in round by round.' },
    ],
    notesUrl: `${site.github}/tree/main/apps/web`,
  },
  {
    id: 'app-v0-6-0',
    product: 'App',
    version: 'v0.6.0',
    date: '2026-12-08',
    title: 'Love Songs reads lyrics, no Last.fm key needed',
    items: [
      { kind: 'Improved', text: 'Love Songs now looks at each song’s lyrics: AutoSort fetches them from LRCLIB (free, no key), counts the lines about love and keeps only the counts. On 602 Billboard chart number ones it finds 49 love songs instead of 19, without a Last.fm key, including Spanish-language ballads.' },
      { kind: 'Improved', text: 'Songs whose lyrics are about leaving stay out of Love Songs, even with “love” in the title, and Last.fm tags like “love at first listen” no longer count.' },
      { kind: 'New', text: 'Analyzing a playlist shows a lyrics step, and a source’s data line lists LRCLIB.' },
    ],
    notesUrl: `${site.github}/tree/main/apps/web`,
  },
  {
    id: 'engine-v0-5-0',
    product: 'Engine',
    version: 'v0.5.0',
    date: '2026-12-08',
    title: 'Lyrics for Love Songs',
    items: [
      { kind: 'New', text: '`LrclibClient` and a `lyrics` step in `enrichTracks` (budget 300 a run by default; pass `lrclib: null` to skip). Only `LyricStats` counts (lines about love, a breakup, faith) are cached, never lyrics. `countLyrics`, `lyricsSayLove`, `lyricsSayBreakup` and `LYRIC_TUNING` are exported.' },
      { kind: 'Improved', text: 'The love theme uses lyrics: several lines about love, few about leaving, and not a worship song. Lyrics alone don’t count for rock, metal or rap unless the song is also country, pop, R&B, Latin or folk. Breakup lyrics override a “love” title, and love-song tags must match the whole tag.' },
    ],
    notesUrl: `${site.github}/tree/main/packages/core`,
    npmUrl: `${site.npm}/v/0.5.0`,
  },
  {
    id: 'app-v0-5-2',
    product: 'App',
    version: 'v0.5.2',
    date: '2026-12-08',
    title: 'Fewer songs in Rock that aren’t rock',
    items: [
      { kind: 'Improved', text: 'Contemporary Christian songs that MusicBrainz tags as rock stay in Worship instead of also landing in Rock, and “country rock” and “Latin rock” tags count for Country and Latin. On 602 Billboard chart number ones, wrong Rock placements fell from 21 to 12 with no rock songs lost.' },
    ],
    notesUrl: `${site.github}/tree/main/apps/web`,
  },
  {
    id: 'engine-v0-4-2',
    product: 'Engine',
    version: 'v0.4.2',
    date: '2026-12-08',
    title: 'Rock rules tuned for MusicBrainz tags',
    items: [
      { kind: 'Improved', text: 'Tags that pair rock with a scene (“country rock”, “latin rock”, “rock en español”) count for the scene only. Catch-all tags listing three or more genres are ignored. For a worship song, Rock counts only when it scores at least as high as Worship (GENRE_TUNING.worshipRockShare).' },
      { kind: 'Improved', text: 'With MusicBrainz tags, wrong Rock placements on the Billboard eval fell from 21 of 172 to 12 of 163; Rock still catches 90%. Last.fm results are unchanged.' },
    ],
    notesUrl: `${site.github}/tree/main/packages/core`,
    npmUrl: `${site.npm}/v/0.4.2`,
  },
  {
    id: 'app-v0-5-1',
    product: 'App',
    version: 'v0.5.1',
    date: '2026-12-08',
    title: 'Genre lookups ride out a busy MusicBrainz',
    items: [
      { kind: 'Fixed', text: 'When MusicBrainz is busy and a lookup still fails after retries, AutoSort skips just those few songs and keeps going, instead of stopping that kind of lookup until the next sync. The skipped songs are tried again next time.' },
    ],
    notesUrl: `${site.github}/tree/main/apps/web`,
  },
  {
    id: 'engine-v0-4-1',
    product: 'Engine',
    version: 'v0.4.1',
    date: '2026-12-08',
    title: 'Lookups keep going after a failed batch',
    items: [
      { kind: 'Fixed', text: 'enrichTracks skips a batch that fails (for example a MusicBrainz 503 after retries) and carries on, leaving it in pending. A step stops for the run only after three failed batches in a row, or when Last.fm rejects the key.' },
    ],
    notesUrl: `${site.github}/tree/main/packages/core`,
    npmUrl: `${site.npm}/v/0.4.1`,
  },
  {
    id: 'app-v0-5-0',
    product: 'App',
    version: 'v0.5.0',
    date: '2026-12-08',
    title: 'Genres without a Last.fm key',
    items: [
      { kind: 'New', text: 'Genres now come from MusicBrainz, free and without a key. Since December 1, 2026, Last.fm API keys need a paid Last.fm Pro subscription, so Deploy to Vercel no longer asks for one.' },
      { kind: 'Improved', text: 'LASTFM_API_KEY is optional. With a Pro key AutoSort still uses Last.fm’s richer tags; if Last.fm rejects the key, AutoSort switches to MusicBrainz on its own and Settings shows it. Tags Last.fm already gave you keep working until they expire.' },
      { kind: 'Improved', text: 'Lookups stop in time for the daily sync to finish, and Sync now, creating and editing playlists wait at most a minute for new data. The rest fills in each night.' },
      { kind: 'Fixed', text: 'The Sort page no longer looks up album and artist tags while it loads.' },
    ],
    notesUrl: `${site.github}/tree/main/apps/web`,
  },
  {
    id: 'engine-v0-4-0',
    product: 'Engine',
    version: 'v0.4.0',
    date: '2026-12-08',
    title: 'MusicBrainz genre tags',
    items: [
      { kind: 'New', text: 'MusicBrainzClient adds trackTopTags, albumTopTags and artistTopTags: community-voted genre tags, rescaled to Last.fm’s 0–100 range. A song’s tags come from the same ISRC search as its original year.' },
      { kind: 'New', text: 'enrichTracks uses MusicBrainz tags by default (shared client via sharedMusicBrainz, smaller MUSICBRAINZ_TAG_BUDGET), Last.fm when you pass lastfm, and switches to MusicBrainz when Last.fm throws LastfmKeyError. The result says which in tagSource.' },
      { kind: 'New', text: 'A deadline option stops new lookups at a set time and leaves the rest pending, for time-limited jobs.' },
      { kind: 'Improved', text: 'Each provider’s cached tags fill gaps for the other, so switching between Last.fm and MusicBrainz doesn’t start over.' },
    ],
    notesUrl: `${site.github}/tree/main/packages/core`,
    npmUrl: `${site.npm}/v/0.4.0`,
  },
  {
    id: 'app-v0-4-1',
    product: 'App',
    version: 'v0.4.1',
    date: '2026-11-19',
    title: 'Clearer Spotify rate limits',
    items: [
      { kind: 'Fixed', text: 'When Spotify rate-limits your AutoSort, the message now says how long the pause lasts (in Development Mode it can be hours) instead of “try again in a minute”.' },
      { kind: 'Improved', text: 'During a pause, AutoSort stops calling that part of Spotify, so reloads and the daily sync don’t add requests, and the logs show the wait Spotify asked for.' },
      { kind: 'Improved', text: 'Your playlist list is reused for a minute as you move between Home, Add a source and Sort.' },
    ],
    notesUrl: `${site.github}/tree/main/apps/web`,
  },
  {
    id: 'app-v0-4-0',
    product: 'App',
    version: 'v0.4.0',
    date: '2026-11-14',
    title: 'Album mosaic covers and cleaning up your source',
    items: [
      { kind: 'New', text: 'Choose a cover style in Settings: Spotify’s own album mosaic (the new default), a photo, or a designed cover. Switching existing playlists to mosaics rebuilds them as fresh copies with the same songs.' },
      { kind: 'New', text: 'Remove songs from your source playlist right from Unmatched, handy for versions Spotify no longer offers.' },
      { kind: 'Improved', text: 'A redesigned Add to menu: search, playlists grouped by genre, decade, mood and theme, covers and song counts, keyboard support and a bottom sheet on phones.' },
      { kind: 'Improved', text: 'Autopilot creates more of the playlists you’d expect (90s Country, Worship, Love Songs, Clean Rap) by scaling sizes to your library.' },
      { kind: 'New', text: 'Optional photo covers with your own OpenRouter key, and New covers for all to redo every cover at once.' },
    ],
    notesUrl: `${site.github}/tree/main/apps/web`,
  },
  {
    id: 'engine-v0-3-2',
    product: 'Engine',
    version: 'v0.3.2',
    date: '2026-11-14',
    title: 'Suggestions sized to your library',
    items: [
      { kind: 'Improved', text: 'suggestionSizes scales the minimum songs per suggestion with the library (for about 360 songs: genres 11, decades and clean versions 9, themes 6, moods 18) instead of a fixed 25.' },
      { kind: 'Improved', text: 'Near-duplicate genres are skipped, decade splits only come from big genres, and over the 30-suggestion cap the smallest decade and clean playlists go first.' },
    ],
    notesUrl: `${site.github}/commits/main/packages/core`,
    npmUrl: `${site.npm}/v/0.3.2`,
  },
  {
    id: 'engine-v0-3-1',
    product: 'Engine',
    version: 'v0.3.1',
    date: '2026-11-14',
    title: 'Genre fixes from the chart test',
    items: [
      { kind: 'Fixed', text: 'Negated tags like “not country” are ignored, and “Christian rock” or “gospel rap” count as Worship only.' },
      { kind: 'Fixed', text: 'Worship artists stay in Worship even when an album is tagged pop; metal needs energetic audio; second genres from the artist alone must be close to the top score.' },
      { kind: 'Improved', text: 'On 602 Billboard chart number ones, Rock wrong placements fell from 20 to 10 and Worship found went from 67% to 76%, with Country and Worship still at 0 wrong.' },
    ],
    notesUrl: `${site.github}/blob/main/packages/core/eval/RESULTS.md`,
    npmUrl: `${site.npm}/v/0.3.1`,
  },
  {
    id: 'app-v0-3-0',
    product: 'App',
    version: 'v0.3.0',
    date: '2026-11-14',
    title: 'Autopilot and Ask for a playlist',
    items: [
      { kind: 'New', text: 'Autopilot (on by default) creates every smart playlist AutoSort recommends and adds new ones as your library grows. Delete one and it won’t come back.' },
      { kind: 'New', text: 'Ask for a playlist in your own words, like “90s country love songs”. AutoSort turns it into rules and shows how many songs match.' },
      { kind: 'Improved', text: 'Live analysis progress that only moves forward, and the first analysis finishes every genre lookup.' },
      { kind: 'New', text: 'Serve AutoSort under a path on another site (BASE_PATH), with an optional Back link to it.' },
    ],
    notesUrl: `${site.github}/tree/main/apps/web`,
  },
  {
    id: 'app-v0-2-0',
    product: 'App',
    version: 'v0.2.0',
    date: '2026-11-14',
    title: 'Accurate genres, and removed songs stay removed',
    items: [
      { kind: 'Improved', text: 'Genre playlists use the new engine analyzer, so a rapper’s country song no longer lands in Rap.' },
      { kind: 'New', text: 'Delete a song from a smart playlist in Spotify and AutoSort won’t add it back. Songs you add by hand stay.' },
      { kind: 'New', text: 'The playlist editor shows why each song matched, plus an optional “Maybe these too?” list of songs AutoSort wasn’t sure about.' },
      { kind: 'Improved', text: 'Deploy to Vercel now asks for a free Last.fm key, which genre playlists need.' },
    ],
    notesUrl: `${site.github}/tree/main/apps/web`,
  },
  {
    id: 'engine-v0-3-0',
    product: 'Engine',
    version: 'v0.3.0',
    date: '2026-11-14',
    title: 'A new genre analyzer',
    items: [
      { kind: 'New', text: 'analyzeGenres scores each genre from the song’s own tags, then its album’s, then its main artist’s, and checks rap against how much rapping is in the audio.' },
      { kind: 'Improved', text: 'Featured artists barely count, a second genre needs the song’s own tags to back it, and thin evidence leaves a song out instead of misfiling it.' },
      { kind: 'New', text: 'Every track gets plain-English genreReasons and a genreNear list for optional review.' },
      { kind: 'Fixed', text: 'Spotify no longer returns artist genres to most apps, so that lookup is now off by default; Last.fm lookups use cleaned titles (no “feat.” or “Remastered”).' },
      { kind: 'New', text: 'planSmartPlaylist reports songs the user deleted (userRemovedTrackIds) so apps can keep them out.' },
    ],
    notesUrl: `${site.github}/commits/main/packages/core`,
    npmUrl: `${site.npm}/v/0.3.0`,
  },
  {
    id: 'app-v0-1-0',
    product: 'App',
    version: 'v0.1.0',
    date: '2026-11-14',
    title: 'Deploy your own AutoSort (early release)',
    items: [
      { kind: 'New', text: 'The self-hosted app, with one-click Deploy to Vercel. Vercel creates the database and the daily sync schedule for you.' },
      { kind: 'New', text: 'Smart playlists with a rule editor, suggestions, unmatched songs, undo for every sync, and family invites (up to 5 people).' },
      { kind: 'New', text: 'Sort any playlist by BPM, Camelot key, energy or date, then save the order back to Spotify.' },
      { kind: 'New', text: 'Optional photo covers for new smart playlists with your own OpenRouter key. Only the playlist name and rule are sent.' },
      { kind: 'New', text: 'One-click updates from Settings, after adding the Update AutoSort action to your repository once.' },
      { kind: 'New', text: 'Optional BASE_PATH, to show AutoSort under a path on another site you run.' },
    ],
    notesUrl: `${site.github}/tree/main/apps/web`,
  },
  {
    id: 'website-launch',
    product: 'Website',
    version: 'autosort.app',
    date: '2026-11-14',
    title: 'autosort.app launched',
    items: [{ kind: 'New', text: 'autosort.app is live, with guides, recipes, comparisons, docs and free tools.' }],
    notesUrl: `${site.github}/commits/main`,
  },
  {
    id: 'engine-v0-2-1',
    product: 'Engine',
    version: 'v0.2.1',
    date: '2026-11-13',
    title: 'Loads in more bundlers',
    items: [
      {
        kind: 'Improved',
        text: 'The package now has a "default" export condition, so bundlers that don’t match "import" (such as Next.js server builds) can load it.',
      },
      {
        kind: 'Fixed',
        text: 'Dropped the follow-up call that tried to force new playlists private. Spotify ignores the private flag for Development Mode apps, so it never worked.',
      },
    ],
    notesUrl: `${site.github}/commits/main/packages/core`,
    npmUrl: `${site.npm}/v/0.2.1`,
  },
  {
    id: 'engine-v0-2-0',
    product: 'Engine',
    version: 'v0.2.0',
    date: '2026-11-13',
    title: 'Full playlist editing',
    items: [
      { kind: 'New', text: 'Full-access Spotify scopes, so AutoSort can manage your library, not just read it.' },
      { kind: 'New', text: 'Save and remove Liked Songs, including saving songs with their original “date added”.' },
      { kind: 'New', text: 'Move songs up, down or to the top of a playlist.' },
      { kind: 'New', text: 'Rename playlists.' },
      { kind: 'New', text: 'Upload playlist cover images.' },
    ],
    notesUrl: `${site.github}/commits/main/packages/core`,
    npmUrl: `${site.npm}/v/0.2.0`,
  },
  {
    id: 'engine-v0-1-0',
    product: 'Engine',
    version: 'v0.1.0',
    date: '2026-11-13',
    title: 'First release',
    items: [
      { kind: 'New', text: 'A Spotify Web API client for playlists, songs and artist genres.' },
      { kind: 'New', text: 'Data lookups: BPM, key and energy from ReccoBeats, original release years from MusicBrainz, crowd tags from Last.fm.' },
      { kind: 'New', text: 'Rules for building smart playlists.' },
      { kind: 'New', text: 'Smart-playlist suggestions for a source playlist.' },
      { kind: 'New', text: 'Sorting by Camelot key (harmonic mix) and BPM.' },
      { kind: 'New', text: 'A daily sync planner that files new songs into matching playlists.' },
    ],
    notesUrl: `${site.github}/commits/main/packages/core`,
    npmUrl: `${site.npm}/v/0.1.0`,
  },
];

export const CHANGE_TAG_STYLE: Record<ChangeKind, { bg: string; fg: string }> = {
  New: { bg: '#241A3D', fg: '#C4B5FD' },
  Improved: { bg: 'rgba(56,189,248,0.14)', fg: '#7DD3FC' },
  Fixed: { bg: 'rgba(45,212,191,0.14)', fg: '#5EEAD4' },
};
