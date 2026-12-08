<p align="center">
  <img src="docs/images/banner.png" alt="AutoSort: turn one giant Spotify playlist into perfectly organized ones. Free and open source. Shown: a playlist called Everything, with 2,431 songs, branching into Country, 90s Country, Worship, Clean Rap, Love Songs and Workout playlists.">
</p>

<p align="center">
  Keep adding songs to the one Spotify playlist you always use.<br>
  AutoSort creates the playlists you'd make yourself and files every new song into them each morning.
</p>

<p align="center">
  <a href="https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fiamtravjohnson%2Fautosort%2Ftree%2Fmain%2Fapps%2Fweb&amp;project-name=autosort&amp;repository-name=autosort&amp;env=SPOTIFY_CLIENT_ID%2CSPOTIFY_CLIENT_SECRET&amp;envDescription=Your+Spotify+developer+app%E2%80%99s+Client+ID+and+Client+Secret&amp;envLink=https%3A%2F%2Fautosort.app%2Fdocs%2Fquick-start%23spotify-app&amp;stores=%5B%7B%22type%22%3A%22integration%22%2C%22integrationSlug%22%3A%22neon%22%2C%22productSlug%22%3A%22neon%22%2C%22protocol%22%3A%22storage%22%7D%5D&amp;demo-title=AutoSort&amp;demo-description=Turn+one+giant+Spotify+playlist+into+smart+playlists+that+stay+organized.+Free%2C+open+source%2C+and+yours.&amp;demo-url=https%3A%2F%2Fautosort.app&amp;demo-image=https%3A%2F%2Fraw.githubusercontent.com%2Fiamtravjohnson%2Fautosort%2Fmain%2Fdocs%2Fimages%2Fbanner.png"><img src="https://vercel.com/button" alt="Deploy to Vercel" height="32"></a><br>
  <sub>About 15 minutes on free accounts · or <a href="docs/setup-with-ai.md">have an AI walk you through it</a></sub>
</p>

<p align="center">
  <a href="#what-it-does">Features</a> ·
  <a href="#why-self-hosted">Why self-hosted</a> ·
  <a href="#before-you-deploy">Before you deploy</a> ·
  <a href="https://autosort.app/docs/quick-start">Quick start</a> ·
  <a href="https://autosort.app/changelog">Changelog</a>
</p>

## Why AutoSort

**It makes the playlists for you.** Point it at your "Everything" playlist and Autopilot creates the ones worth having (*Country*, *90s Country*, *Clean Rap*, *Worship*, *Workout*, *Love Songs* and more), sized to your library. As your library grows into something new, it adds a playlist for it.

**Genres that hold up.** A rapper's country song lands in Country, not Rap. Genres come from each song's own tags first, then its album's and artist's, checked against the audio, and they're [measured on Billboard chart number ones](packages/core/eval/RESULTS.md).

**Nothing to look after.** Every morning, new songs are filed into every playlist they fit. Songs you delete from a smart playlist stay out, and every sync can be undone.

**Free, and yours.** AutoSort is open source under the MIT license. You run your own copy on free accounts, your data stays in your own database, and up to 4 family members can use it with you.

## What it does

### Autopilot makes the playlists for you

<p align="center">
  <img src="docs/images/autopilot.png" alt="Autopilot: it makes the playlists for you. Shown: smart playlists for Country, 90s Country, Worship, Clean Rap, Love Songs and Workout, each with its rule and song count, and Autopilot switched on.">
</p>

Autopilot is on by default. It reads every song and creates the smart playlists worth having, sized to your library. Delete one and it stays gone.

### Ask for a playlist in plain words

<p align="center">
  <img src="docs/images/ask.png" alt="Ask for a playlist in plain words. Shown: typing 90s country love songs, read as Genre Country, Decade 1990s and Theme Love Songs, with 23 matching songs and a Create playlist button.">
</p>

Type what you want, like "90s country love songs" or "clean rap for the gym". AutoSort turns it into rules you can see and edit, and shows how many of your songs fit before it creates anything. It's plain word matching, with no AI.

### Genres you can check

<p align="center">
  <img src="docs/images/genres.png" alt="Accurate genres: a rapper's country song stays out of Rap. Shown: a Billboard chart test across 602 genre-chart number ones, catching 100% of Country, 90% of Pop, 90% of Rock, 89% of Rap, 80% of Worship and 79% of Latin songs, and a song explained as in Country because its song and album are tagged country.">
</p>

The playlist editor shows why each song got its genre. The genre rules are tested against Billboard chart number ones, and [the results are in the repo](packages/core/eval/RESULTS.md).

### And more

- A song goes in **every playlist it fits**: a 90s country love song can be in *Country*, *90s Country* and *Love Songs*.
- **Covers**: Spotify's own album mosaic by default, or optional photo covers.
- **Sort** any playlist you own by BPM, energy, or harmonically around the Camelot wheel.

## Why self-hosted?

Since 2026, Spotify limits new developer apps to 5 users. So AutoSort runs as **your own copy** with **your own free Spotify developer app**: you plus up to 4 family members. Your data stays in your own database.

## Before you deploy

You'll need:

- **Spotify Premium** for whoever sets it up (Spotify requires it for developer apps in Development Mode)
- A **Spotify developer app** (free) for its Client ID and Client Secret
- Free **GitHub** and **Vercel** accounts. The Deploy button creates the database for you.

The [quick start](https://autosort.app/docs/quick-start) walks through each step, and [troubleshooting](https://autosort.app/docs/troubleshooting) covers the common errors.

> **Status:** early release. Made by [Travis Johnson](https://travisjohnson.com) ([@iamtravjohnson](https://x.com/iamtravjohnson)). Website: [autosort.app](https://autosort.app)

## What's here

| Path | What it is |
|---|---|
| [`packages/core`](packages/core) | The engine: Spotify client, data lookups, rules, smart-playlist suggestions, sorting (BPM, key, Camelot, energy arcs) and the daily sync planner. No framework or database. |
| [`apps/web`](apps/web) | The self-hosted app (Next.js + Postgres), with one-click deploy to Vercel. |
| [`apps/site`](apps/site) | The autosort.app website and docs. |

## Where the data comes from

| Data | Source |
|---|---|
| Your playlists, songs, explicit flag, release date | Spotify Web API (your account) |
| BPM, key, energy, mood (valence), danceability, speechiness (tells rapping apart) | [ReccoBeats](https://reccobeats.com) (free, no key) |
| Love Songs: lyrics, counted for lines about love (only the counts are kept) | [LRCLIB](https://lrclib.net) (free, no key) |
| Original release year (fixes "Greatest Hits" dates) | [MusicBrainz](https://musicbrainz.org) (free, no key) |
| Genre tags (country, rap, worship…) for each song, album and artist | [MusicBrainz](https://musicbrainz.org) (free, no key) |
| Optional: richer crowd tags, including moods and themes (sad, love songs) | [Last.fm](https://www.last.fm/api) (API keys need Last.fm Pro since December 1, 2026) |

AutoSort doesn't send Spotify data to AI models: Spotify's Developer Policy doesn't allow it. Smart playlists are built from transparent rules you can see and edit.

## Development

```bash
pnpm install
pnpm test        # unit tests
pnpm typecheck
pnpm smoke       # live check of ReccoBeats + MusicBrainz (no keys needed)
```

## License

[MIT](LICENSE). AutoSort is an independent open-source project, not affiliated with or endorsed by Spotify.
