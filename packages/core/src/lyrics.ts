import type { LyricStats } from './types.js';

/**
 * Words that say a line is about loving someone, in English and Spanish. A plain word list, not
 * AI: lyrics are only counted, and the counts are all AutoSort keeps.
 */
const LOVE = /\b(love[sd]?|lovin'?|loving|lover|in love|kiss(es|ed|in'?|ing)?|darlin'?|darling|sweetheart|marry|married|wedding|honeymoon|be mine|i'm yours|you're mine|amor|te quiero|te amo|besos?|besarte|enamorad[oa]s?)\b/i;
/** "Don't love you", "love yourself", "love the way you lie": love words that don't make a love song. */
const NOT_LOVE = /\b(don'?t|never|no|not|used to|fell out of|stop|stopped|can'?t)\b[^.,]{0,12}\b(love|lovin'?|loving|kiss)|\blove (yourself|myself)\b|\blove the way you lie\b/i;
const BREAKUP = /\b(goodbye|good ?bye|gone|leave|leavin'?|leaving|left|walk(ed)? away|without you|miss you|missin'? you|tears|cry|cryin'?|crying|broke|broken|heartbreak|cheat|cheated|cheatin'?|let (you|me|her|him) go|move on|moved on|over you|lie|lies|lied|liar|ex)\b/i;
/** God's love is worship, not a love song. */
const FAITH = /\b(god|jesus|lord|savior|saviour|hallelujah|holy|amen)\b/i;
/** Section labels like "[Chorus]" or "(Verse 2)". */
const SECTION = /^\s*[[(].*[\])]\s*$/;

/** Count a song's lyric lines about love, a breakup, or faith. The text itself isn't kept. */
export function countLyrics(text: string): LyricStats {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !SECTION.test(l));
  const count = (test: (line: string) => boolean) => lines.filter(test).length;
  return {
    lines: lines.length,
    love: count((l) => LOVE.test(l) && !NOT_LOVE.test(l)),
    breakup: count((l) => BREAKUP.test(l)),
    faith: count((l) => FAITH.test(l)),
  };
}

/**
 * When lyrics make a song a love song. Measured on 602 Billboard genre-chart number ones: a song
 * needs several lines about love, a real share of the song, and few about leaving.
 */
export const LYRIC_TUNING = {
  /** At least this many lines about love… */
  loveMinLines: 5,
  /** …making up at least this share of the lyrics. */
  loveMinShare: 0.12,
  /** Breakup songs say "love" a lot too: fewer than this share of lines may be about leaving… */
  breakupMaxShare: 0.08,
  /** …and love lines must outnumber them at least this many times over. */
  loveOverBreakup: 2,
  /** More lines than this about God make it a worship song. */
  faithMaxLines: 2,
  /** A song whose lyrics have at least this many breakup lines, and no more love lines, isn't a love song. */
  breakupVetoLines: 3,
};

/** Whether the lyrics, on their own, make a song a love song. */
export function lyricsSayLove(s: LyricStats, t = LYRIC_TUNING): boolean {
  if (s.instrumental || s.lines === 0) return false;
  return (
    s.love >= t.loveMinLines &&
    s.love / s.lines >= t.loveMinShare &&
    s.breakup / s.lines < t.breakupMaxShare &&
    s.breakup * t.loveOverBreakup < s.love &&
    s.faith <= t.faithMaxLines
  );
}

/** Whether the lyrics are about leaving more than loving (so a title with "love" in it doesn't count). */
export function lyricsSayBreakup(s: LyricStats, t = LYRIC_TUNING): boolean {
  if (s.instrumental || s.lines === 0) return false;
  return s.breakup >= t.breakupVetoLines && s.breakup >= s.love;
}
