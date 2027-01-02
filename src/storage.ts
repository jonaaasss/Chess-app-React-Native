import AsyncStorage from '@react-native-async-storage/async-storage';
import { boardStateToReactionBoard, cloneBoardFace, cloneReactionBoard, newReactionBoard, newReactionBoardFromStart } from './chess';
import { buildExampleContent } from './exampleContent';
import { readFile, readFromAsyncStorageDatabase, storeFileUri, writeFile } from './storeFile';
import type { Card, CardMode, GroupId, Opening, OpeningStartPosition, Repertoire } from './types';

const EXAMPLE_HIDDEN_KEY = 'exampleRepertoireHidden';
const SHOW_MULTIPLE_REPERTOIRES_KEY = 'showMultipleRepertoires';
const BOARD_STYLE_KEY = 'boardStyle';

const STORAGE_KEY = 'chess-flashcards-data';

interface Store {
  repertoires: Repertoire[];
  openings: Opening[];
  cards: Card[];
  settings: Record<string, unknown>;
}

function emptyStore(): Store {
  return { repertoires: [], openings: [], cards: [], settings: {} };
}

let store: Store | null = null;

// Backfills fields added after cards were first persisted, so data saved
// before "Reactions" mode existed keeps loading and behaving exactly as
// "Others" mode (no board-editing behavior changes for existing cards).
function migrate(s: Store): void {
  for (const card of s.cards) {
    const legacy = card as unknown as {
      mode?: string;
      name?: string;
      reactionBoards?: Card['boards'];
      boards?: Card['boards'];
      front?: { text?: string; board?: import('./types').BoardState | null };
      back?: { text?: string };
    };
    if (!card.mode) card.mode = 'others';
    if (card.name === undefined) card.name = '';
    if (!card.boards) {
      if (legacy.reactionBoards && legacy.reactionBoards.length > 0) {
        card.boards = legacy.reactionBoards;
      } else if (legacy.front?.board) {
        card.boards = [boardStateToReactionBoard(legacy.front.board, uid(), 0)];
      } else {
        card.boards = [];
      }
    }
    delete legacy.reactionBoards;
    // Levels (src/levels.ts) came later; anything else is dropped.
    if (card.level !== undefined && !['1', '2', '3', '3a', '3b', '4'].includes(card.level)) delete card.level;
    // Study results (src/cardProgress.ts) came later too.
    const ls = card.lastStudy as unknown as { at?: unknown; correct?: unknown } | undefined;
    if (ls !== undefined && (typeof ls !== 'object' || ls === null || typeof ls.at !== 'number' || typeof ls.correct !== 'boolean')) delete card.lastStudy;

    // Backfills boards saved before the front/back split — both sides
    // start out identical to whatever the single board used to be, so
    // nothing about existing Others/Plan boards visibly changes on load.
    for (const board of card.boards) {
      const legacyBoard = board as unknown as { front?: unknown; back?: unknown };
      if (!legacyBoard.front || !legacyBoard.back) {
        const face = {
          pieces: { ...board.pieces },
          turn: board.turn,
          castling: { ...board.castling },
          enPassant: board.enPassant,
          arrows: board.arrows.map((a) => ({ ...a })),
          circles: board.circles.map((c) => ({ ...c })),
          text: '',
          moves: []
        };
        board.front = cloneBoardFace(face);
        board.back = cloneBoardFace(face);
      }
    }

    // Backfills faces saved before `text`/`moves` existed on BoardFace.
    for (const board of card.boards) {
      for (const face of [board.front, board.back]) {
        const legacyFace = face as unknown as { text?: string; moves?: unknown };
        if (legacyFace.text === undefined) legacyFace.text = '';
        if (!legacyFace.moves) legacyFace.moves = [];
      }
    }

    // Backfills faces saved before each move carried its own arrows/circles
    // (see BoardMove.arrowsAfter/circlesAfter). Before this, a face's
    // `arrows`/`circles` were always whatever's currently drawn — i.e. on
    // its *final* position, not position 0 — so that's exactly where they
    // move to: onto the last move (if there is one), leaving every earlier
    // move blank (what used to be drawn there, if anything, was already
    // lost the moment a later move was made, back when a move cleared the
    // face's one shared arrows/circles). A face with no moves needed no
    // migration at all — its arrows/circles already meant position 0.
    for (const board of card.boards) {
      for (const face of [board.front, board.back]) {
        const legacyFace = face as unknown as { moves: Array<{ arrowsAfter?: unknown; circlesAfter?: unknown }> };
        if (legacyFace.moves.length === 0 || legacyFace.moves[legacyFace.moves.length - 1].arrowsAfter) continue;
        legacyFace.moves.forEach((move, i) => {
          const isLast = i === legacyFace.moves.length - 1;
          move.arrowsAfter = isLast ? face.arrows : [];
          move.circlesAfter = isLast ? face.circles : [];
        });
        face.arrows = [];
        face.circles = [];
      }
    }

    // An arrow's single free-text `description` became structured `notes`
    // (see types.ts's ArrowNotes) — whatever was written there was an
    // explanation of the move, so it carries over as the "reason".
    for (const board of card.boards) {
      for (const face of [board.front, board.back]) {
        const lists = [face.arrows, ...face.moves.map((m) => m.arrowsAfter)];
        for (const arrows of lists) {
          for (const arrow of arrows) {
            const legacyArrow = arrow as unknown as { description?: string };
            if (legacyArrow.description === undefined) continue;
            const text = legacyArrow.description.trim();
            if (text && !arrow.notes) arrow.notes = { reason: text };
            delete legacyArrow.description;
          }
        }
      }
    }

    // Text used to live on the card itself (one front/back pair for the
    // whole card) — it now lives per-board. Reactions/Others keep using the
    // old front→front, back→back mapping; a Plan card only shows a single
    // description (on the board's `back`), so its old front and back text
    // are merged there rather than half of it silently becoming invisible.
    // A card always has at least one board going forward, so one is
    // created here if this old card had none.
    if (legacy.front || legacy.back) {
      if (card.boards.length === 0) {
        card.boards = [newReactionBoard(uid(), 0)];
      }
      const first = card.boards[0];
      if (card.mode === 'plan') {
        const planText = legacy.back?.text || legacy.front?.text || '';
        if (planText) first.back.text = planText;
      } else {
        if (legacy.front?.text) first.front.text = legacy.front.text;
        if (legacy.back?.text) first.back.text = legacy.back.text;
      }
      delete legacy.front;
      delete legacy.back;
    } else if (card.boards.length === 0) {
      card.boards = [newReactionBoard(uid(), 0)];
    }
  }
  // Summary threats used to be an on/off switch; now each has a letter and
  // is drawn in purple. An old "on" becomes threat A.
  for (const card of s.cards) {
    if (card.mode !== 'summary') continue;
    for (const board of card.boards) {
      for (const face of [board.front, board.back]) {
        for (const list of [face.arrows, ...face.moves.map((m) => m.arrowsAfter)]) {
          for (const a of list) {
            if ((a.notes?.threat as unknown) === true) {
              a.notes = { ...a.notes, threat: 'A' };
              a.color = 'purple';
            }
          }
        }
      }
    }
  }
  // "Front & back" cards are no longer offered: Jonas chose to remove the
  // existing ones (old backups that still hold them lose them on restore).
  s.cards = s.cards.filter((c) => c.mode !== 'others');
}

// The whole store lives in a file (see `storeFile.ts`).
const STORE_FILE = storeFileUri(STORAGE_KEY);
const BEFORE_RESTORE_FILE = storeFileUri(`${STORAGE_KEY}.before-restore`);

async function readFromAsyncStorage(key: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(key);
  } catch {
    return readFromAsyncStorageDatabase(key);
  }
}

async function load(): Promise<Store> {
  if (store) return store;
  let raw = await readFile(STORE_FILE);
  if (raw === null) {
    // First start with file storage: take over what AsyncStorage holds, and
    // put it in the file before anything else happens. The AsyncStorage copy
    // is left untouched as a safety net.
    raw = await readFromAsyncStorage(STORAGE_KEY);
    if (raw) await writeFile(STORE_FILE, raw);
  }
  store = raw ? (JSON.parse(raw) as Store) : emptyStore();
  migrate(store);
  return store;
}

// Told after every save, so the cloud backup can notice that something changed.
const changeListeners = new Set<() => void>();

export function onStoreChange(listener: () => void): () => void {
  changeListeners.add(listener);
  return () => {
    changeListeners.delete(listener);
  };
}

async function persist(): Promise<void> {
  if (!store) return;
  await writeFile(STORE_FILE, JSON.stringify(store));
  changeListeners.forEach((listener) => listener());
}

// ---------- Backup / restore of the whole store ----------

// Where the data on the phone is kept just before a restore replaces it.
const BEFORE_RESTORE_KEY = 'chess-flashcards-data.before-restore';

export async function exportStoreJson(): Promise<string> {
  return JSON.stringify(await load());
}

// Replaces everything on the phone with a backup made by `exportStoreJson`.
// What was there is kept under a separate key first, for "Undo".
export async function replaceStoreFromJson(json: string): Promise<void> {
  const parsed = JSON.parse(json) as Store;
  if (!Array.isArray(parsed.repertoires) || !Array.isArray(parsed.openings) || !Array.isArray(parsed.cards)) {
    throw new Error('This backup is not valid.');
  }
  parsed.settings = parsed.settings ?? {};
  migrate(parsed);
  const current = await load();
  await writeFile(BEFORE_RESTORE_FILE, JSON.stringify(current));
  store = parsed;
  await persist();
  await ensureSeeded();
}

export async function getBeforeRestoreJson(): Promise<string | null> {
  try {
    return (await readFile(BEFORE_RESTORE_FILE)) ?? (await readFromAsyncStorage(BEFORE_RESTORE_KEY));
  } catch {
    return null;
  }
}

// What the user has made themselves: the seeded example repertoire doesn't
// count, so a phone with only that is "fresh".
export async function getUserDataSummary(): Promise<{
  repertoires: number;
  openings: number;
  cards: number;
  hasUserData: boolean;
}> {
  const s = await load();
  const ownRepertoires = s.repertoires.filter((r) => !r.isExample);
  const ownRepertoireIds = new Set(ownRepertoires.map((r) => r.id));
  const ownOpenings = s.openings.filter((o) => ownRepertoireIds.has(o.repertoireId));
  const ownOpeningIds = new Set(ownOpenings.map((o) => o.id));
  const cards = s.cards.filter((c) => ownOpeningIds.has(c.openingId)).length;
  return {
    repertoires: ownRepertoires.length,
    openings: ownOpenings.length,
    cards,
    hasUserData: ownRepertoires.length > 0
  };
}

export function uid(): string {
  // React Native has no built-in Web Crypto by default, so we generate
  // a random v4-shaped id manually instead of relying on crypto.randomUUID.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export async function ensureSeeded(): Promise<void> {
  const s = await load();
  const groups: GroupId[] = ['white', 'black'];
  let changed = false;
  for (const group of groups) {
    const hasOwn = s.repertoires.some((r) => r.group === group && !r.isExample);
    if (!hasOwn) {
      const order = s.repertoires.filter((r) => r.group === group).length;
      s.repertoires.push({ id: uid(), group, name: 'Main Repertoire', order, isExample: false });
      changed = true;
    }
    const hasExample = s.repertoires.some((r) => r.group === group && r.isExample);
    if (!hasExample) {
      const order = s.repertoires.filter((r) => r.group === group).length;
      const exampleId = uid();
      s.repertoires.push({ id: exampleId, group, name: 'Example Repertoire', order, isExample: true });
      const { openings, cards } = buildExampleContent(group, exampleId, uid);
      s.openings.push(...openings);
      s.cards.push(...cards);
      changed = true;
    }
  }
  if (changed) await persist();
}

// ---------- Repertoires ----------

export async function getRepertoires(group: GroupId): Promise<Repertoire[]> {
  const s = await load();
  // The example always sorts first, regardless of its stored `order` — a
  // fixed, predictable landmark rather than something that could drift
  // depending on when it happened to be seeded relative to the user's own.
  return s.repertoires
    .filter((r) => r.group === group)
    .sort((a, b) => Number(!!b.isExample) - Number(!!a.isExample) || a.order - b.order);
}

export async function getRepertoire(id: string): Promise<Repertoire | undefined> {
  const s = await load();
  return s.repertoires.find((r) => r.id === id);
}

// The list a group's repertoires actually show as — excludes the example
// when it's hidden. Fetching a specific repertoire by id (above) is
// unaffected: hiding only changes what's listed, not what's reachable once
// you already have its id.
export async function getVisibleRepertoires(group: GroupId): Promise<Repertoire[]> {
  const all = await getRepertoires(group);
  const hidden = await getExampleRepertoireHidden();
  return hidden ? all.filter((r) => !r.isExample) : all;
}

// Whether tapping into this group should skip straight to its one
// repertoire's openings instead of showing the repertoire list — true
// almost always, since most people never use more than one.
export async function resolveGroupEntry(group: GroupId): Promise<{ skipToRepertoireId?: string }> {
  const showMultiple = await getShowMultipleRepertoires();
  if (showMultiple) return {};
  const visible = await getVisibleRepertoires(group);
  return visible.length === 1 ? { skipToRepertoireId: visible[0].id } : {};
}

export async function restoreExampleRepertoire(repertoireId: string): Promise<void> {
  const s = await load();
  const rep = s.repertoires.find((r) => r.id === repertoireId && r.isExample);
  if (!rep) return;
  const openingIds = s.openings.filter((o) => o.repertoireId === repertoireId).map((o) => o.id);
  s.cards = s.cards.filter((c) => !openingIds.includes(c.openingId));
  s.openings = s.openings.filter((o) => o.repertoireId !== repertoireId);
  const { openings, cards } = buildExampleContent(rep.group, repertoireId, uid);
  s.openings.push(...openings);
  s.cards.push(...cards);
  await persist();
}

export async function addRepertoire(group: GroupId, name: string): Promise<Repertoire> {
  const s = await load();
  const existing = await getRepertoires(group);
  const rep: Repertoire = { id: uid(), group, name, order: existing.length };
  s.repertoires.push(rep);
  await persist();
  return rep;
}

export async function renameRepertoire(id: string, name: string): Promise<void> {
  const s = await load();
  const rep = s.repertoires.find((r) => r.id === id);
  if (!rep) return;
  rep.name = name;
  await persist();
}

export async function deleteRepertoire(id: string): Promise<void> {
  const s = await load();
  const openings = s.openings.filter((o) => o.repertoireId === id);
  for (const o of openings) {
    await deleteOpening(o.id);
  }
  s.repertoires = s.repertoires.filter((r) => r.id !== id);
  await persist();
}

// ---------- Openings ----------

export async function getOpenings(repertoireId: string): Promise<Opening[]> {
  const s = await load();
  return s.openings.filter((o) => o.repertoireId === repertoireId).sort((a, b) => a.order - b.order);
}

export async function getOpening(id: string): Promise<Opening | undefined> {
  const s = await load();
  return s.openings.find((o) => o.id === id);
}

export async function addOpening(repertoireId: string, name: string, startPosition?: OpeningStartPosition): Promise<Opening> {
  const s = await load();
  const existing = await getOpenings(repertoireId);
  const opening: Opening = { id: uid(), repertoireId, name, order: existing.length, startPosition };
  s.openings.push(opening);
  await persist();
  return opening;
}

export async function renameOpening(id: string, name: string): Promise<void> {
  const s = await load();
  const o = s.openings.find((x) => x.id === id);
  if (!o) return;
  o.name = name;
  await persist();
}

// Blank clears it (the key is dropped, same as an opening that never had one).
export async function setOpeningSummary(id: string, summary: string | undefined): Promise<void> {
  const s = await load();
  const o = s.openings.find((x) => x.id === id);
  if (!o) return;
  const trimmed = summary?.trim();
  if (trimmed) o.summary = trimmed;
  else delete o.summary;
  await persist();
}

// undefined drops the key: the opening follows the global level choice.
export async function saveOpeningLevels(id: string, levels: Opening['levels']): Promise<void> {
  const s = await load();
  const o = s.openings.find((x) => x.id === id);
  if (!o) return;
  if (levels) o.levels = levels;
  else delete o.levels;
  await persist();
}

export async function deleteOpening(id: string): Promise<void> {
  const s = await load();
  s.cards = s.cards.filter((c) => c.openingId !== id);
  s.openings = s.openings.filter((o) => o.id !== id);
  await persist();
}

// ---------- Cards ----------

// By level (src/levels.ts: level 1 first, cards without a level last);
// inside a level the Summary card (at most one) first, whatever its `order`.
const LEVEL_RANK: Record<string, number> = { '1': 0, '2': 1, '3': 2, '3a': 3, '3b': 4, '4': 5 };
const levelRankOf = (c: Card) => (c.level ? LEVEL_RANK[c.level] ?? 6 : 6);

export async function getCards(openingId: string): Promise<Card[]> {
  const s = await load();
  return s.cards
    .filter((c) => c.openingId === openingId)
    .sort(
      (a, b) =>
        levelRankOf(a) - levelRankOf(b) || Number(b.mode === 'summary') - Number(a.mode === 'summary') || a.order - b.order
    );
}

export async function getCard(id: string): Promise<Card | undefined> {
  const s = await load();
  return s.cards.find((c) => c.id === id);
}

export async function addCard(openingId: string, name: string, mode: CardMode): Promise<Card> {
  const s = await load();
  const existing = await getCards(openingId);
  const opening = s.openings.find((o) => o.id === openingId);
  const card: Card = {
    id: uid(),
    openingId,
    order: existing.length,
    name,
    mode,
    boards: [newReactionBoardFromStart(uid(), 0, opening?.startPosition)],
    // Summary and Plan cards start in the quick daily run; Reactions don't.
    ...(mode === 'summary' || mode === 'plan' ? { fastRevision: true } : {})
  };
  s.cards.push(card);
  await persist();
  return card;
}

export async function renameCard(id: string, name: string): Promise<void> {
  const s = await load();
  const c = s.cards.find((x) => x.id === id);
  if (!c) return;
  c.name = name;
  await persist();
}

export async function saveCard(card: Card): Promise<void> {
  const s = await load();
  const idx = s.cards.findIndex((c) => c.id === card.id);
  if (idx >= 0) {
    // A copy loaded before its study result was recorded (an editor opened
    // in Study) keeps that result.
    const kept = s.cards[idx].lastStudy;
    s.cards[idx] = !card.lastStudy && kept ? { ...card, lastStudy: kept } : card;
  } else {
    s.cards.push(card);
  }
  await persist();
}

// How a card went in round 1 of a Study session (src/cardProgress.ts).
export async function recordStudyResult(cardId: string, correct: boolean): Promise<void> {
  const s = await load();
  const card = s.cards.find((c) => c.id === cardId);
  if (!card) return;
  card.lastStudy = { at: Date.now(), correct };
  await persist();
}

export async function deleteCard(id: string): Promise<void> {
  const s = await load();
  s.cards = s.cards.filter((c) => c.id !== id);
  await persist();
}

export async function reorderCards(_openingId: string, orderedIds: string[]): Promise<void> {
  const s = await load();
  orderedIds.forEach((id, i) => {
    const c = s.cards.find((x) => x.id === id);
    if (c) c.order = i;
  });
  await persist();
}

// Stores a new order after a drag on the Repertoires or Openings screen
// (see Reorderable.tsx), the same way reorderCards does for cards.
async function reorderById(list: { id: string; order: number }[], orderedIds: string[]): Promise<void> {
  orderedIds.forEach((id, i) => {
    const item = list.find((x) => x.id === id);
    if (item) item.order = i;
  });
  await persist();
}

export async function reorderOpenings(orderedIds: string[]): Promise<void> {
  const s = await load();
  await reorderById(s.openings, orderedIds);
}

export async function reorderRepertoires(orderedIds: string[]): Promise<void> {
  const s = await load();
  await reorderById(s.repertoires, orderedIds);
}

export async function moveOrDuplicateCard(
  cardId: string,
  targetOpeningId: string,
  mode: 'move' | 'duplicate'
): Promise<void> {
  const s = await load();
  const card = s.cards.find((c) => c.id === cardId);
  if (!card) return;
  const targetCards = await getCards(targetOpeningId);
  if (mode === 'move') {
    card.openingId = targetOpeningId;
    card.order = targetCards.length;
  } else {
    const newCard: Card = {
      id: uid(),
      openingId: targetOpeningId,
      order: targetCards.length,
      name: card.name,
      mode: card.mode,
      boards: card.boards.map((rb) => cloneReactionBoard(rb, uid())),
      ...(card.level ? { level: card.level } : {}),
      ...(card.summaryOf ? { summaryOf: card.summaryOf } : {})
    };
    s.cards.push(newCard);
  }
  await persist();
}

// ---------- Restoring what was just deleted (for "Undo") ----------
// Deleting never renumbers the siblings' `order`, so putting the entities
// back with their old values slots them into the same place. Each returns
// false when the level above no longer exists (there's nowhere to put it).

export async function restoreCard(card: Card): Promise<boolean> {
  const s = await load();
  if (!s.openings.some((o) => o.id === card.openingId)) return false;
  if (!s.cards.some((c) => c.id === card.id)) s.cards.push(card);
  await persist();
  return true;
}

export async function restoreOpening(opening: Opening, cards: Card[]): Promise<boolean> {
  const s = await load();
  if (!s.repertoires.some((r) => r.id === opening.repertoireId)) return false;
  if (!s.openings.some((o) => o.id === opening.id)) s.openings.push(opening);
  for (const card of cards) {
    if (!s.cards.some((c) => c.id === card.id)) s.cards.push(card);
  }
  await persist();
  return true;
}

export async function restoreRepertoire(rep: Repertoire, openings: Opening[], cards: Card[]): Promise<void> {
  const s = await load();
  if (!s.repertoires.some((r) => r.id === rep.id)) s.repertoires.push(rep);
  for (const opening of openings) {
    if (!s.openings.some((o) => o.id === opening.id)) s.openings.push(opening);
  }
  for (const card of cards) {
    if (!s.cards.some((c) => c.id === card.id)) s.cards.push(card);
  }
  await persist();
}

// ---------- Aggregate stats ----------

export async function getGroupStats(group: GroupId): Promise<{ repertoires: number; openings: number; cards: number }> {
  const reps = await getVisibleRepertoires(group);
  let openingsCount = 0;
  let cardsCount = 0;
  for (const r of reps) {
    const openings = await getOpenings(r.id);
    openingsCount += openings.length;
    for (const o of openings) {
      const cards = await getCards(o.id);
      cardsCount += cards.length;
    }
  }
  return { repertoires: reps.length, openings: openingsCount, cards: cardsCount };
}

export async function getRepertoireStats(repertoireId: string): Promise<{ openings: number; cards: number }> {
  const openings = await getOpenings(repertoireId);
  let cardsCount = 0;
  for (const o of openings) {
    const cards = await getCards(o.id);
    cardsCount += cards.length;
  }
  return { openings: openings.length, cards: cardsCount };
}

// ---------- Settings ----------

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const s = await load();
  return key in s.settings ? (s.settings[key] as T) : fallback;
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  const s = await load();
  s.settings[key] = value;
  await persist();
}

// Whether the user closed the how-it-works tip in the board editor, kept
// per mode (each mode's tip is different, so hiding one shouldn't hide the
// rest). Remembered state only — deliberately not surfaced on the Settings
// screen. Defaults to shown.
export async function getBoardEditorTipHidden(mode: CardMode): Promise<boolean> {
  return getSetting<boolean>(`boardEditorTipHidden.${mode}`, false);
}

export async function setBoardEditorTipHidden(mode: CardMode, hidden: boolean): Promise<void> {
  await setSetting(`boardEditorTipHidden.${mode}`, hidden);
}

// The home screen's "Study Your First Opening" button; on by default, can be
// hidden from the home screen itself and re-enabled in Settings.
export async function getShowFirstOpeningGuide(): Promise<boolean> {
  return getSetting<boolean>('showFirstOpeningGuide', true);
}

export async function setShowFirstOpeningGuide(show: boolean): Promise<void> {
  await setSetting('showFirstOpeningGuide', show);
}

export async function getExampleRepertoireHidden(): Promise<boolean> {
  return getSetting<boolean>(EXAMPLE_HIDDEN_KEY, false);
}

export async function setExampleRepertoireHidden(hidden: boolean): Promise<void> {
  await setSetting(EXAMPLE_HIDDEN_KEY, hidden);
}

export async function getShowMultipleRepertoires(): Promise<boolean> {
  return getSetting<boolean>(SHOW_MULTIPLE_REPERTOIRES_KEY, false);
}

export async function getBoardStyle(): Promise<number> {
  return getSetting<number>(BOARD_STYLE_KEY, 0);
}

export async function setBoardStyle(style: number): Promise<void> {
  await setSetting(BOARD_STYLE_KEY, style);
}

export async function setShowMultipleRepertoires(show: boolean): Promise<void> {
  await setSetting(SHOW_MULTIPLE_REPERTOIRES_KEY, show);
}

// Temporary developer aid: dumps a repertoire's content as plain text (see
// DevExportOverlay.tsx) so it can be copied out and turned into
// exampleContent.ts by hand, without needing to hand-type move lists.
// Off by default (Settings' "Developer" section) in both Dev and Permanent.
const DEV_EXPORT_ENABLED_KEY = 'devExportEnabled';

export async function getDevExportEnabled(): Promise<boolean> {
  return getSetting<boolean>(DEV_EXPORT_ENABLED_KEY, false);
}

export async function setDevExportEnabled(enabled: boolean): Promise<void> {
  await setSetting(DEV_EXPORT_ENABLED_KEY, enabled);
}

// Reactions study: "Play myself" (false) or "Auto-play" (true). One remembered
// choice for Study and the link viewer alike; the last one picked is kept.
// Cached in memory too, so a card opened after the first one starts in the
// right mode at once instead of flipping after the store has loaded.
let reactionAutoPlayCache: boolean | null = null;

export function getReactionAutoPlayCached(): boolean | null {
  return reactionAutoPlayCache;
}

export async function getReactionAutoPlay(): Promise<boolean> {
  reactionAutoPlayCache = await getSetting<boolean>('reactionAutoPlay', false);
  return reactionAutoPlayCache;
}

export async function setReactionAutoPlay(auto: boolean): Promise<void> {
  reactionAutoPlayCache = auto;
  await setSetting('reactionAutoPlay', auto);
}

// Study: whether the board's Description above the board is collapsed. One
// remembered choice for every card (and the link viewer); cached in memory so
// the next card starts collapsed at once.
let descriptionCollapsedCache: boolean | null = null;

export function getDescriptionCollapsedCached(): boolean | null {
  return descriptionCollapsedCache;
}

export async function getDescriptionCollapsed(): Promise<boolean> {
  descriptionCollapsedCache = await getSetting<boolean>('descriptionCollapsed', false);
  return descriptionCollapsedCache;
}

export async function setDescriptionCollapsed(collapsed: boolean): Promise<void> {
  descriptionCollapsedCache = collapsed;
  await setSetting('descriptionCollapsed', collapsed);
}
