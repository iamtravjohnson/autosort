# @autosort/core

The AutoSort engine: split a Spotify playlist into rule-based smart playlists, sort by BPM, key and the Camelot wheel, and keep everything in sync. Plain TypeScript, no framework or database; you bring token storage and a cache.

## Daily sync in one call

```ts
import { SpotifyClient, syncSmartPlaylists } from '@autosort/core';

const client = new SpotifyClient({ getAccessToken: () => getTokenFromYourDb() });

const result = await syncSmartPlaylists({
  client,
  sources: [{ type: 'playlist', id: FAVS_PLAYLIST_ID }],
  targets: savedDefinitions, // { id, name, rule, order, playlistId?, state? }
  // Genres come from MusicBrainz tags (free, no key). With a Last.fm Pro key, add
  // `lastfm: new LastfmClient({ apiKey })` for richer tags, including moods and themes.
  enrich: { cache: yourCache },
});

// Save each outcome's plan.nextState + playlistId, and previousUris as an undo point.
// plan.userRemovedTrackIds lists songs the user deleted in Spotify: add them to the target's exclude list.
```

## Building blocks

- **Spotify:** `buildAuthorizeUrl`, `createPkcePair`, `exchangeCode`, `refreshTokens` and `SpotifyClient`, with retries and quota detection. The client covers:
  - Playlists: list, create, rename, cover upload.
  - Playlist items: add, replace, bulk-remove, move up/down (`moveItems` + `moveArgs`).
  - Liked Songs and library: read, save/remove (`saveToLibrary`, `removeFromLibrary`), and like with original dates (`saveTracksWithDates`).
- **Scopes:** `SPOTIFY_SCOPES` covers AutoSort's features; `SPOTIFY_ALL_SCOPES` grants full personal access. `missingScopes` shows what an existing connection lacks.
- **Data:** `enrichTracks` gathers ReccoBeats audio features, lyric counts from LRCLIB for Love Songs (free, no key; lines about love, a breakup or faith are counted and the lyrics dropped, so only counts are cached), plus MusicBrainz original years and genre tags for each song, album and artist (free, no key; one shared client keeps to MusicBrainz's one-request-a-second limit). Pass `lastfm` to use Last.fm's tags instead; since December 1, 2026 its API keys need Last.fm Pro, and if Last.fm rejects the key the run switches to MusicBrainz. It is cached, runs within a budget, and can stop at a `deadline`, so a big library fills in over a few runs. Artist tags come first, busiest artists first (one lookup gives all of an artist's songs a genre), then song and album tags, then original years (until then, album years stand in).
- **Genres:** `analyzeGenres` scores each genre from the song's own tags, then its album's, then its main artist's, and checks rap against how much rapping is in the audio. Featured artists barely count. When the evidence is thin the song gets no genre (it's left out, not misfiled) and its likely genres go in `genreNear`. Every result has plain-English `genreReasons`. Spotify no longer returns artist genres to most apps, so the old Spotify step is off by default. Accuracy on Billboard genre-chart songs is measured in [eval/RESULTS.md](eval/RESULTS.md), for MusicBrainz and Last.fm tags (with MusicBrainz, for example: Country 100% found, 1 wrong placement; Rap 89%, 5 wrong).
- **Rules:** `matchesRule`, `parseRule` (zod), `ruleChips` ("Genre: Country", "Clean only").
- **Suggestions:** `suggestPlaylists` proposes Country, 90s Country, Clean Rap, Worship, Love Songs, Workout… with minimum sizes that scale with the library (`suggestionSizes`), skipping near-duplicates; `unmatchedTracks` lists songs no rule claims.
- **Sorting:** `sortTracks` by any field, `harmonic` (Camelot + BPM), `energyArc`, seeded `shuffle`, with pinned positions.
- **Camelot:** `toCamelot`, `transition`, `compatibleKeys`, `camelotTable`.
- **Sync:** `planSmartPlaylist` (pure, idempotent; keeps songs the user deleted out and reports them as `userRemovedTrackIds`) and `applyChange` / `restorePlaylist`.
- **Recipes:** built-in rule sets in `RECIPES`.
