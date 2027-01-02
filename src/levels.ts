// Levels of understanding an opening (Jonas, 2026-12-19). A card can belong
// to one level; a card without a level is always studied. Which levels you
// study is one global choice (Settings → Study → Levels) that an opening can
// override with its own (Cards screen → Levels).
import { getOpening, getSetting, saveOpeningLevels, setSetting } from './storage';
import type { Card, CardLevel, LevelChoice, Opening } from './types';

// The levels (Jonas, 2026-12-31): 1 the moves, 2 single reactions and your
// threats, 3 the main variations, 4 the middlegame plan. '3a' and '3b' are the
// older split of level 3 (cards made before 2026-12-31); they stay valid and
// count as level 3.
export const CARD_LEVELS: CardLevel[] = ['1', '2', '3', '4'];
export const ALL_LEVELS: CardLevel[] = ['1', '2', '3', '3a', '3b', '4'];

// '3a' and '3b' are level 3 for choosing and skipping.
export function levelKey(level: CardLevel): CardLevel {
  return level === '3a' || level === '3b' ? '3' : level;
}

export const DEFAULT_LEVELS: LevelChoice = { upTo: 4, skip: [] };

const NAMES: Record<CardLevel, string> = {
  '1': 'The moves',
  '2': 'Reactions',
  '3': 'Where each piece goes',
  '3a': 'Reactions',
  '3b': 'Your threats',
  '4': 'Middlegame plan'
};

const EXPLAINED: Record<CardLevel, string> = {
  '1': 'The moves up to the opening’s start position.',
  '2': 'Your answer to one opponent move wherever it comes in the main variants, with the condition on the board when it depends on the position.',
  '3': 'Per knight, bishop and the queen the square it goes to in each main variant, and when.',
  '3a': 'Your answers to forcing moves, until the move you play no longer matters much.',
  '3b': 'Your own threats and when they work.',
  '4': 'From where level 3 ends: where your pieces still go and which pawn moves come, and when.'
};

export function levelName(level: CardLevel): string {
  return NAMES[level];
}

export function levelExplained(level: CardLevel): string {
  return EXPLAINED[level];
}

// "Level 3a · Reactions"
export function levelTitle(level: CardLevel): string {
  return `Level ${level} · ${NAMES[level]}`;
}

export function levelNumber(level: CardLevel): 1 | 2 | 3 | 4 {
  return Number(levelKey(level)) as 1 | 2 | 3 | 4;
}

export function isCardLevel(v: unknown): v is CardLevel {
  return typeof v === 'string' && (ALL_LEVELS as string[]).includes(v);
}

// Position in the study order: level 1 first, cards without a level last.
export function levelRank(level: CardLevel | undefined): number {
  return level ? ALL_LEVELS.indexOf(level) : ALL_LEVELS.length;
}

// Anything stored (or imported) is cleaned to a valid choice.
export function cleanLevelChoice(v: unknown): LevelChoice | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as { upTo?: unknown; skip?: unknown };
  const upTo = o.upTo === 1 || o.upTo === 2 || o.upTo === 3 || o.upTo === 4 ? o.upTo : null;
  if (upTo === null) return null;
  const raw = Array.isArray(o.skip) ? (o.skip as unknown[]) : [];
  // An older choice that skipped 3a or 3b skips level 3.
  const skip = CARD_LEVELS.filter((l) => raw.includes(l) || (l === '3' && (raw.includes('3a') || raw.includes('3b'))));
  return { upTo, skip };
}

export type LevelState = 'in' | 'above' | 'skipped';

export function levelState(level: CardLevel | undefined, choice: LevelChoice): LevelState {
  if (!level) return 'in';
  if (levelNumber(level) > choice.upTo) return 'above';
  if (choice.skip.includes(levelKey(level))) return 'skipped';
  return 'in';
}

export function levelIncluded(level: CardLevel | undefined, choice: LevelChoice): boolean {
  return levelState(level, choice) === 'in';
}

// "Up to level 3" / "Up to level 4, level 1 skipped"
export function levelChoiceLabel(choice: LevelChoice): string {
  const skipped = choice.skip.filter((l) => levelNumber(l) <= choice.upTo);
  const head = `Up to level ${choice.upTo}`;
  if (skipped.length === 0) return head;
  return `${head}, ${skipped.length === 1 ? 'level' : 'levels'} ${skipped.join(', ')} skipped`;
}

export async function getGlobalLevels(): Promise<LevelChoice> {
  return cleanLevelChoice(await getSetting<unknown>('levels', null)) ?? DEFAULT_LEVELS;
}

export async function setGlobalLevels(choice: LevelChoice): Promise<void> {
  await setSetting('levels', { upTo: choice.upTo, skip: [...choice.skip] });
}

// The opening's own choice when it has one, else the global one.
export async function effectiveLevels(opening: Opening | string | undefined): Promise<LevelChoice> {
  const o = typeof opening === 'string' ? await getOpening(opening) : opening;
  return cleanLevelChoice(o?.levels) ?? (await getGlobalLevels());
}

// undefined = follow the global choice again.
export async function setOpeningLevels(openingId: string, choice: LevelChoice | undefined): Promise<void> {
  await saveOpeningLevels(openingId, choice ? { upTo: choice.upTo, skip: [...choice.skip] } : undefined);
}

// Study order: by level (cards without a level last); inside a level the
// Summary first, then the card order (or shuffled when `shuffle` is given).
export function orderByLevel(cards: Card[], shuffle?: <T>(xs: T[]) => T[]): Card[] {
  const groups = new Map<number, Card[]>();
  for (const c of cards) {
    const r = levelRank(c.level);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(c);
  }
  const out: Card[] = [];
  for (const r of [...groups.keys()].sort((a, b) => a - b)) {
    let g = groups.get(r)!;
    if (shuffle) g = shuffle(g);
    // The level's own summary card (summaryOf) always last.
    out.push(...g.filter((c) => c.mode === 'summary'), ...g.filter((c) => c.mode !== 'summary' && !c.summaryOf), ...g.filter((c) => c.mode !== 'summary' && c.summaryOf));
  }
  return out;
}

export function openingHasLevels(cards: Card[]): boolean {
  return cards.some((c) => !!c.level);
}
