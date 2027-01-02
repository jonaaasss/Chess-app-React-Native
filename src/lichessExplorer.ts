// The Lichess opening explorer (explorer.lichess.ovh): which moves are played
// in a position, how often, and how they score. Lichess asks for a personal
// API token (no scopes needed); it is typed in once under Settings → Lichess
// and kept on this phone only (its own AsyncStorage key, not in the backup).
// One request at a time, as Lichess asks; answers are remembered for the
// rest of the session so going back and forth costs nothing.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { legalMovesFrom, makeMove, type GameState } from './chessEngine';
import type { PromotionPiece } from './types';

const TOKEN_KEY = 'lichess.token';
const DB_KEY = 'lichess.explorerDb';
export const TOKEN_PAGE = 'https://lichess.org/account/oauth/token/create?description=Chess%20Playbook%20explorer';

export type ExplorerDb = 'lichess' | 'masters';
// The Lichess label follows your rating (setYourRating): "Lichess 1600–1800".
export const DB_LABEL: Record<ExplorerDb, string> = { lichess: 'Lichess 2200–2500', masters: 'Masters' };

// Your rating (Jonas, 2026-12-31; Settings → Lichess → Your rating): the
// Lichess database then holds the games of players at your level, so the
// moves, the shares and the scores are theirs. Not set: 2200–2500, as before.
// Kept on this phone (AsyncStorage `lichess.rating`), not in the backup.
// Since 2027-01-02 (Jonas: "de rating van het geconnecteerde Lichess account,
// enkel het tijdsformaat dat dat account het meest gespeeld heeft"): with a
// token the rating comes from the token's account (`lichess.account`,
// refreshed when older than 7 days): the format with the most games (bullet,
// blitz, rapid or classical) and your rating in it; the explorer then asks
// only that format. Bands: your own and the neighbouring band closest to your
// rating (1727 → 1600 and 1800; 1650 → 1400 and 1600); a position with fewer
// than 100 games there is asked again with the other neighbour added.
const RATING_KEY = 'lichess.rating';
const ACCOUNT_KEY = 'lichess.account';
export const RATING_BANDS = [0, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2500];
export const DEFAULT_BANDS: [number, number] = [2200, 2500];
export const ACCOUNT_MAX_AGE = 7 * 24 * 3600 * 1000;
export const WIDEN_BELOW = 100; // games in a position: fewer → the next band too
export type Speed = 'bullet' | 'blitz' | 'rapid' | 'classical';
export interface AccountRating {
  speed: Speed;
  rating: number;
  games: number;
  at: number; // when it was read (ms)
}
const ALL_SPEEDS = 'blitz,rapid,classical';
let bands: number[] = DEFAULT_BANDS;
let wider: number[] | null = null;
let speeds = ALL_SPEEDS;
let rating: number | null = null;
let account: AccountRating | null = null;
let ratingLoaded: Promise<void> | null = null;

function bandIndex(r: number): number {
  let i = 0;
  for (let k = 0; k < RATING_BANDS.length; k++) if (RATING_BANDS[k] <= r) i = k;
  return i;
}

// Your band and the neighbouring band closest to your rating.
export function bandsFor(r: number | null): [number, number] {
  if (r === null || !Number.isFinite(r)) return DEFAULT_BANDS;
  const i = bandIndex(r);
  if (i >= RATING_BANDS.length - 1) return [RATING_BANDS[i - 1], RATING_BANDS[i]];
  if (i === 0) return [RATING_BANDS[0], RATING_BANDS[1]];
  const up = RATING_BANDS[i + 1] - r <= r - RATING_BANDS[i];
  return up ? [RATING_BANDS[i], RATING_BANDS[i + 1]] : [RATING_BANDS[i - 1], RATING_BANDS[i]];
}

// The two bands plus the next one on the other side (fewer than 100 games).
export function widerBandsFor(r: number | null): number[] | null {
  if (r === null || !Number.isFinite(r)) return null;
  const [lo, hi] = bandsFor(r);
  const li = RATING_BANDS.indexOf(lo);
  const hi_i = RATING_BANDS.indexOf(hi);
  const i = bandIndex(r);
  const other = RATING_BANDS[i === li ? li - 1 : hi_i + 1] ?? RATING_BANDS[li - 1] ?? RATING_BANDS[hi_i + 1];
  return other === undefined ? null : [...new Set([lo, hi, other])].sort((x, y) => x - y);
}

// The format with the most games in a Lichess account's `perfs`.
export function mostPlayed(perfs: Record<string, { games?: number; rating?: number } | undefined>): AccountRating | null {
  let best: AccountRating | null = null;
  for (const speed of ['bullet', 'blitz', 'rapid', 'classical'] as Speed[]) {
    const p = perfs[speed];
    if (!p || !p.games || !p.rating) continue;
    if (!best || p.games > best.games) best = { speed, rating: Math.round(p.rating), games: p.games, at: Date.now() };
  }
  return best;
}

function applyRating() {
  const r = account?.rating ?? rating;
  bands = bandsFor(r);
  wider = widerBandsFor(r);
  speeds = account ? account.speed : ALL_SPEEDS;
  // A band starts at its number and runs to the next one: [1600, 1800] is 1600–1999.
  const top = bands[bands.length - 1];
  const next = RATING_BANDS.find((b) => b > top);
  DB_LABEL.lichess = `Lichess ${bands[0]}–${bands.length === 2 && top === 2500 ? 2500 : next ? next - 1 : `${top}+`}${account ? ` ${account.speed}` : ''}`;
}

export function loadYourRating(): Promise<void> {
  if (!ratingLoaded)
    ratingLoaded = Promise.all([AsyncStorage.getItem(RATING_KEY), AsyncStorage.getItem(ACCOUNT_KEY)])
      .then(([raw, acc]) => {
        const n = raw ? Number(raw) : NaN;
        rating = Number.isFinite(n) && n > 0 ? Math.round(n) : null;
        try {
          const a = acc ? (JSON.parse(acc) as AccountRating) : null;
          account = a && typeof a.rating === 'number' && typeof a.speed === 'string' ? a : null;
        } catch {
          account = null;
        }
        applyRating();
        // Older than 7 days: read again in the background.
        if (!account || Date.now() - account.at > ACCOUNT_MAX_AGE) refreshAccountRating().catch(() => undefined);
      })
      .catch(() => undefined);
  return ratingLoaded;
}

export async function getYourRating(): Promise<number | null> {
  await loadYourRating();
  return rating;
}

export async function getAccountRating(): Promise<AccountRating | null> {
  await loadYourRating();
  return account;
}

async function notifyDb() {
  const db = await getExplorerDb();
  dbListeners.forEach((listener) => listener(db));
}

export async function setYourRating(r: number | null): Promise<void> {
  await loadYourRating();
  const clean = r !== null && Number.isFinite(r) && r > 0 ? Math.round(r) : null;
  try {
    if (clean === null) await AsyncStorage.removeItem(RATING_KEY);
    else await AsyncStorage.setItem(RATING_KEY, String(clean));
  } catch {
    // Only a preference.
  }
  rating = clean;
  applyRating();
  // The same database, with its new label.
  await notifyDb();
}

// Reads the token's account (lichess.org/api/account) and keeps its most
// played format and rating. Null without a token or when Lichess can't be
// reached (the last one read stays).
export async function refreshAccountRating(): Promise<AccountRating | null> {
  const token = await getLichessToken();
  if (!token) return null;
  let res: Response;
  try {
    res = await fetch('https://lichess.org/api/account', { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
  } catch {
    return null;
  }
  if (!res.ok) return null;
  const body = (await res.json()) as { perfs?: Record<string, { games?: number; rating?: number }> };
  const a = body.perfs ? mostPlayed(body.perfs) : null;
  if (!a) return null;
  account = a;
  try {
    await AsyncStorage.setItem(ACCOUNT_KEY, JSON.stringify(a));
  } catch {
    // Read again next time.
  }
  applyRating();
  await notifyDb();
  return a;
}

// For the eval and the web test: use this account rating without reading it.
export function useAccountRatingForTests(a: AccountRating | null): void {
  account = a;
  applyRating();
}

export interface ExplorerMove {
  san: string;
  white: number;
  draws: number;
  black: number;
  games: number;
  opening?: string; // Lichess's name of the position after this move, when it has one
}

export interface ExplorerResult {
  games: number;
  moves: ExplorerMove[];
  opening?: string; // Lichess's name of this position, when it has one
  widened?: boolean; // fewer than 100 games at your level: the next band was added
}

export async function getLichessToken(): Promise<string | null> {
  try {
    return (await AsyncStorage.getItem(TOKEN_KEY))?.trim() || null;
  } catch {
    return null;
  }
}

export async function setLichessToken(token: string): Promise<void> {
  const t = token.trim();
  if (t) await AsyncStorage.setItem(TOKEN_KEY, t);
  else await AsyncStorage.removeItem(TOKEN_KEY);
  cache.clear();
}

export async function getExplorerDb(): Promise<ExplorerDb> {
  try {
    return (await AsyncStorage.getItem(DB_KEY)) === 'masters' ? 'masters' : 'lichess';
  } catch {
    return 'lichess';
  }
}

// One database setting for everything that reads the explorer (Explorer
// panel, Generate plan, Variations, Opening map, "% of games").
const dbListeners = new Set<(db: ExplorerDb) => void>();

export function onExplorerDbChange(listener: (db: ExplorerDb) => void): () => void {
  dbListeners.add(listener);
  return () => {
    dbListeners.delete(listener);
  };
}

export async function setExplorerDb(db: ExplorerDb): Promise<void> {
  try {
    await AsyncStorage.setItem(DB_KEY, db);
  } catch {
    // Only a remembered preference.
  }
  dbListeners.forEach((listener) => listener(db));
}

export class ExplorerError extends Error {
  constructor(message: string, readonly kind: 'noToken' | 'badToken' | 'rateLimit' | 'network' | 'other') {
    super(message);
  }
}

export function urlFor(db: ExplorerDb, fen: string, b: number[] = bands, sp: string = speeds): string {
  const f = encodeURIComponent(fen);
  return db === 'masters'
    ? `https://explorer.lichess.ovh/masters?fen=${f}&moves=12&topGames=0`
    : `https://explorer.lichess.ovh/lichess?variant=standard&speeds=${sp}&ratings=${b.join(',')}&fen=${f}&moves=12&topGames=0&recentGames=0`;
}

// The cache key: other bands than 2200–2500 (or one format) have their own answers.
function keyFor(db: ExplorerDb, fen: string, b: number[] = bands): string {
  if (db !== 'lichess') return `${db}|${fen}`;
  const plain = speeds === ALL_SPEEDS && b.length === 2 && b[0] === DEFAULT_BANDS[0] && b[1] === DEFAULT_BANDS[1];
  if (plain) return `${db}|${fen}`;
  return speeds === ALL_SPEEDS ? `lichess@${b.join(',')}|${fen}` : `lichess@${speeds}@${b.join(',')}|${fen}`;
}

const cache = new Map<string, ExplorerResult>();
// Answers are also kept on the phone (key `lichess.cache`, at most
// CACHE_MAX positions, oldest dropped first), so a scan that was cut off
// (the app closed) goes fast the next time. Version 2 also keeps the
// opening names; the old key is removed.
const CACHE_KEY = 'lichess.cache2';
const OLD_CACHE_KEY = 'lichess.cache';
const CACHE_MAX = 4000;
let cacheLoaded: Promise<void> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
function loadCache(): Promise<void> {
  if (!cacheLoaded) {
    AsyncStorage.removeItem(OLD_CACHE_KEY).catch(() => undefined);
    cacheLoaded = AsyncStorage.getItem(CACHE_KEY)
      .then((raw) => {
        if (!raw) return;
        const entries = JSON.parse(raw) as [string, ExplorerResult][];
        for (const [k, v] of entries) if (!cache.has(k)) cache.set(k, v);
      })
      .catch(() => undefined);
  }
  return cacheLoaded;
}
function saveCacheSoon() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const entries = [...cache.entries()].slice(-CACHE_MAX);
    AsyncStorage.setItem(CACHE_KEY, JSON.stringify(entries)).catch(() => undefined);
  }, 2000);
}
let queue: Promise<unknown> = Promise.resolve();

export function fetchExplorer(fen: string, db: ExplorerDb): Promise<ExplorerResult> {
  const hit = ratingLoaded ? cache.get(keyFor(db, fen)) : undefined;
  if (hit) return Promise.resolve(hit);
  const run = queue.then(async () => {
    await loadYourRating();
    const first = await doFetch(keyFor(db, fen), fen, db, bands);
    // Fewer than 100 games at your level: the next band too (and that answer
    // is kept under the narrow key as well, so it is asked only once).
    if (db === 'lichess' && wider && first.games < WIDEN_BELOW && first.games > 0) {
      const w = await doFetch(keyFor(db, fen, wider), fen, db, wider).catch(() => first);
      if (w.games > first.games) {
        cache.set(keyFor(db, fen), { ...w, widened: true });
        return { ...w, widened: true };
      }
    }
    return first;
  });
  queue = run.catch(() => undefined);
  return run;
}

async function doFetch(key: string, fen: string, db: ExplorerDb, b: number[]): Promise<ExplorerResult> {
  await loadCache();
  const hit = cache.get(key);
  if (hit) return hit;
  const token = await getLichessToken();
  if (!token) throw new ExplorerError('Add your Lichess token in Settings → Lichess.', 'noToken');
  let res: Response;
  // Lichess answers 429 when asked too much; it asks to wait a full minute.
  for (let attempt = 0; ; attempt++) {
    try {
      res = await fetch(urlFor(db, fen, b), { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
    } catch {
      throw new ExplorerError('No connection to Lichess.', 'network');
    }
    if (res.status !== 429 || attempt >= 2) break;
    await new Promise((r) => setTimeout(r, 61000));
  }
  if (res.status === 401 || res.status === 403) throw new ExplorerError('Lichess refused the token. Check it in Settings → Lichess.', 'badToken');
  if (res.status === 429) throw new ExplorerError('Lichess asks to wait a minute (too many requests).', 'rateLimit');
  if (!res.ok) throw new ExplorerError(`Lichess error ${res.status}.`, 'other');
  type Named = { opening?: { name?: string } | null };
  const body = (await res.json()) as Named & { white: number; draws: number; black: number; moves: (Named & { san: string; white: number; draws: number; black: number })[] };
  const result: ExplorerResult = {
    games: body.white + body.draws + body.black,
    moves: (body.moves ?? []).map((m) => ({
      san: m.san,
      white: m.white,
      draws: m.draws,
      black: m.black,
      games: m.white + m.draws + m.black,
      ...(m.opening?.name ? { opening: m.opening.name } : {})
    })),
    ...(body.opening?.name ? { opening: body.opening.name } : {})
  };
  cache.set(key, result);
  saveCacheSoon();
  return result;
}

// The legal move with this SAN in this position (by the app's own SAN, so
// castling and promotions come out right), or null.
export function moveForSan(state: GameState, san: string): { from: string; to: string; promotion?: PromotionPiece } | null {
  const clean = (s: string) => s.replace(/[+#!?]/g, '');
  const want = clean(san);
  const promo = /=([QRBN])/.exec(want)?.[1] as PromotionPiece | undefined;
  for (const [from, piece] of Object.entries(state.pieces)) {
    if (!piece || piece[0] !== state.turn) continue;
    for (const to of legalMovesFrom(state, from)) {
      try {
        const isPromo = piece[1] === 'P' && (to[1] === '8' || to[1] === '1');
        const p = isPromo ? promo ?? 'Q' : undefined;
        if (clean(makeMove(state, from, to, p).san) === want) return { from, to, promotion: p };
      } catch {
        // Not a playable move after all.
      }
    }
  }
  return null;
}
