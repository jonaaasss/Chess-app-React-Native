// What you already know of an opening (Jonas, 2026-12-19): every card is
// Known (right first time in its last Study session), Shaky (a mistake that
// time) or New (never studied), from `Card.lastStudy`. The Cards screen shows
// it per card, a bar per level, and marks one card "Next".
import { CARD_LEVELS, levelIncluded, levelKey } from './levels';
import type { Card, LevelChoice } from './types';

export type CardProgress = 'known' | 'shaky' | 'new';

export function cardProgress(card: Card): CardProgress {
  if (!card.lastStudy) return 'new';
  return card.lastStudy.correct ? 'known' : 'shaky';
}

export const PROGRESS_LABEL: Record<CardProgress, string> = {
  known: 'Known',
  shaky: 'Shaky',
  new: 'New'
};

// The card to study next: in study order (level 1 first, cards without a
// level last, only the levels you study), the first level that still has a
// card you don't know; inside it a Shaky card before a New one, each in list
// order. Undefined when you know them all.
export function nextCardId(cards: Card[], levels: LevelChoice): string | undefined {
  for (const level of [...CARD_LEVELS, undefined]) {
    if (!levelIncluded(level, levels)) continue;
    const group = cards.filter((c) => (c.level ? levelKey(c.level) : undefined) === level);
    const pick = group.find((c) => cardProgress(c) === 'shaky') ?? group.find((c) => cardProgress(c) === 'new');
    if (pick) return pick.id;
  }
  return undefined;
}
