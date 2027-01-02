// Turns an Opening map scan into cards in the style of Jonas's Italian:
// - Summary (at the opening's start): your general plan in light colours,
//   only as far as it is your next moves in every branch (green = your next
//   move); per opponent choice its move and your answer in one dark tint,
//   linked to its card, with the general plan's later moves numbered after
//   the answer; single-move reactions that really threaten something as
//   threats (!A, !B …).
// - Specific line (Reactions) for a forcing choice (captures and checks).
// - Reaction: !X (Plan) for a quiet choice that changes three or more of
//   your moves; smaller differences stay as the dark pair on the Summary.
// - Rules of thumb (Plan, one board per rule): an opponent move after which
//   one answer is about Stockfish's best wherever it comes and is played
//   after that move rather than any time (rulesOfThumb.ts); the board is the
//   position before the opponent's move, with that move and your answer in
//   one dark tint.
// - Reactions: first move (Plan, one board per reaction, at most 6): the
//   plans' own reactions, drawn the same way.
// - The opening summary tables (Start, Reply, Piece).
// With levels (Jonas, 2026-12-19, the default; levels.ts) the cards are
// those of the levels of understanding instead:
// 1 "The moves" (the moves to the opening's start, from the standard start);
// 2 one card "In order: <variation>" (the most played variation's line,
//   played through, with its steps as the preview: board.sheet), then one
//   "In order" card per other variation with at least 10% of the games,
//   played from the split and compared with it (board.compare);
// 3a the Specific lines, now followed while one move of yours is clearly
//   the best (criticalLine.ts), "Rules of thumb" (the rules, the steps along
//   the lines whose opponent move confronts you, the most played variation's
//   exceptions to a confronting move; 8 boards a card) and "Reactions: first
//   move";
// 3b "Your threats" (ownThreats.ts);
// 4 "Other variations" (the sheet of the other variations with at least 10%
//   of the games, what differs from level 2 marked, and the most played
//   variation's exceptions to a quiet move: a board per variation), "In
//   order: other variations" (not those with a level 2 card) and the
//   "Reaction: !X" cards. No Summary of all variations.
// Plain data only (no storage), so it can be tested on its own; the Opening
// map screen turns it into cards.
import { isSquareAttacked, legalMovesFrom, makeMove, pseudoMovesFrom, type GameState } from './chessEngine';
import type { ExplorerResult } from './lichessExplorer';
import type { LineMove } from './importOpening';
import { groupLine, isForcing, moveLabel, type MapGroup, type MapMove, type MapNode, type MapResult, type MapSplit } from './openingMap';
import { DEFAULT_PLAN_OPTIONS, generatePlan, planDescription, type Move, type PlanReaction } from './planGenerator';
import type { EngineEval } from './ownMove';
import { ideasLine, lineIdeas, moveIdea, planArrowMoves, planIdeas, threatAnswer, threatsMade } from './moveIdeas';
import { DEFAULT_LINE_RULE_OPTIONS, DEFAULT_RULE_OPTIONS, DEFAULT_STOCKFISH_RULE_OPTIONS, findLineRules, findRulesOfThumb, findStockfishRules, isAboutBest, lineRuleText, stockfishRuleText } from './rulesOfThumb';
import { engineLinesFor, type EngineLines } from './planMaker';
import type { Arrow, ArrowColor, BoardCompare, BoardGhosts, BoardRule, BoardSheet, Circle, PieceRoute, RuleMark } from './types';
import { buildGhosts, type GhostArrival, type GhostMoveIn } from './ghostSummary';
import { annotateSheet, buildSummarySheet, toBoardSheet } from './summarySheet';
import { toFen } from './chess';
import { findPieceRoutes, type RouteFamily } from './pieceRoutes';
import { moveForSan } from './lichessExplorer';
import type { LineRule, RuleOfThumb, StockfishRule } from './rulesOfThumb';
import type { CardLevel } from './types';
import { createGameState } from './chessEngine';
import { startingPosition } from './chess';
import { criticalLine, DEFAULT_CRITICAL_OPTIONS, stopText } from './criticalLine';
import { DEFAULT_OWN_THREAT_OPTIONS, findOwnThreats, ownThreatText } from './ownThreats';
import { mainVariations } from './mainVariations';
import { levelRuleCards, movesCard } from './levelRules';
import { compareLines, confronting, differing, lineOf, pinsThrough, ruleIf, setupArrows, theName } from './levelCards';

const COLORS: ArrowColor[] = ['green', 'orange', 'red', 'blue'];
const DARK: Record<string, ArrowColor> = { green: 'darkGreen', orange: 'darkOrange', red: 'darkRed', blue: 'darkBlue' };
const LETTERS = 'ABCDEFGHIJ';
const MAX_REACTIONS = 6;
// A numbered follow-up on the Summary: your next move in at least this share.
const NEXT_SHARE = 0.5;
// Level 4: the other variations with at least this share of all games.
const OTHER_SHARE = 0.1;
// Boards per card (the app's limit) and drills on level 4.
const MAX_CARD_BOARDS = 8;
// The levels' board budget (the eval's e criterion): over it, the last rules
// of thumb (the least played lines) are left out.
const MAX_LEVEL_BOARDS = 24;
const MAX_OTHER_DRILLS = 4;
// Level 2: at most this many variations played from the split (In order cards).
const MAX_SPLIT_DRILLS = 4;

export type BoardSpec =
  | { id: string; kind: 'plan'; path: Move[]; final: GameState; text: string; arrows: Arrow[]; circles: Circle[]; rule?: BoardRule; pieceRoutes?: PieceRoute[]; sheet?: BoardSheet; ghosts?: BoardGhosts }
  | { id: string; kind: 'reactions'; path: Move[]; start: GameState; text: string; line: LineMove[]; fromStandard?: boolean; sheet?: BoardSheet; compare?: BoardCompare };
// `fromStandard`: the board starts at the standard start, not at the
// opening's start (level 1: the moves to the opening's start). `sheet` on a
// Reactions board: its preview (level 2).

export type CardKind = 'moves' | 'summary' | 'setup' | 'sheet' | 'drill' | 'line' | 'rules' | 'firstMove' | 'threats' | 'reaction' | 'variation' | 'middlegame' | 'reaction2' | 'piece';

export interface CardSpec {
  id: string;
  kind: CardKind;
  name: string;
  info: string; // one line for the list on screen
  boards: BoardSpec[];
  level?: CardLevel; // with levels: the level of understanding the card belongs to
  summaryOf?: CardLevel; // the summary card at the end of that level (Card.summaryOf)
}

export interface BuiltOpening {
  cards: CardSpec[]; // in their order: Summary, Specific lines, Rules of thumb, Reactions: first move, Reaction: !X
  openingSummary: string; // the opening's summary tables
  decisions?: string[]; // levels v2: per main variation, setup or not and why (mainVariations.ts)
}

interface Reaction extends PlanReaction {
  fullPath: Move[]; // from the opening's start up to and including the trigger
  why?: string; // a rule of thumb: what the move threatens and how often the answer is played
}

const keyOf = (m: { from: string; to: string }) => `${m.from}${m.to}`;
const KIND_ORDER: Record<CardKind, number> = { moves: 0, summary: 1, setup: 1, sheet: 2, drill: 3, line: 4, rules: 5, firstMove: 6, threats: 7, reaction: 8, variation: 9, middlegame: 10, reaction2: 8, piece: 9 };
const LEVEL_OF: Record<CardKind, CardLevel> = { moves: '1', summary: '2', setup: '2', sheet: '4', drill: '2', line: '3a', rules: '3a', firstMove: '3a', threats: '3b', reaction: '4', variation: '3', middlegame: '4', reaction2: '2', piece: '3' };
const LEVEL_RANK: Record<CardLevel, number> = { '1': 0, '2': 1, '3': 2, '3a': 2, '3b': 2, '4': 3 };
// Levels v2 (Jonas, 2026-12-31): the cards that stay from the older set.
const V2_KEEP = new Set<CardKind>(['moves', 'rules', 'firstMove', 'threats']);
const bare = (san: string) => san.replace(/[+#]$/, '');

export async function buildOpening(args: {
  result: MapResult;
  yourColor: 'w' | 'b';
  setup: Move[]; // the opening's setup moves from the standard start (with SAN)
  fetcher: (fen: string) => Promise<ExplorerResult>;
  source: string; // e.g. "Lichess explorer (Lichess 2200–2500)"
  newId: () => string;
  onProgress?: (text: string) => void;
  cancelled?: () => boolean;
  engineEval?: EngineEval; // Stockfish as referee between your popular moves (ownMove.ts)
  engineLines?: EngineLines; // Stockfish's best moves (Lichess cloud, else the phone) for the rules of thumb
  levels?: boolean; // the cards per level of understanding (default); false = the older set with one Summary
  // Only the cards up to this level (Jonas, 2026-12-22: "Levels 1 and 2"):
  // everything the kept cards are made from is still worked out (the
  // Summary's rules of thumb need the specific lines and the rules), only
  // your threats (3b) and the other variations (4) are skipped.
  upTo?: CardLevel;
}): Promise<BuiltOpening> {
  const { result, yourColor, setup, fetcher, source, newId, onProgress, cancelled, engineEval, engineLines } = args;
  const levels = args.levels !== false;
  // Levels v2 (Jonas, 2026-12-31; mainVariations.ts): 1 the moves, 2 the
  // rules of thumb, single reactions and your threats, 3 the main
  // variations, 4 the middlegame plan. The older level 2 and 4 cards (In
  // order, the Summary, Other variations) and the Specific lines are no
  // longer made; what the rules of thumb are found from still is.
  const v2 = levels;
  const upTo = levels ? LEVEL_RANK[args.upTo ?? '4'] : LEVEL_RANK['4'];
  const startPly = setup.length;
  // Levels by the rules of 2027-01-02 (levelRules.ts, docs/begrippen.html):
  // 1 the moves, 2 the reactions, 3 per piece, 4 the middlegame plan. The
  // older cards are no longer made, so none of their work is done.
  if (v2) {
    const cards: CardSpec[] = [];
    const mc = await movesCard(setup, yourColor, fetcher, newId, source);
    if (mc) cards.push(mc);
    const decisions: string[] = [];
    if (upTo >= LEVEL_RANK['2'] && !cancelled?.()) {
      const lr = await levelRuleCards({ start: result.root.state, startPly, setup, yourColor, fetcher, engineEval, engineLines, newId, source, onProgress, cancelled });
      cards.push(...lr.level2);
      if (lr.summary2) cards.push(lr.summary2);
      if (upTo >= LEVEL_RANK['3']) cards.push(...lr.level3);
      decisions.push(...lr.decisions);
    }
    if (upTo >= LEVEL_RANK['4'] && !cancelled?.()) {
      const mv = await mainVariations({ start: result.root.state, startPly, yourColor, fetcher, engineEval, engineLines, newId, source, levels: { three: true, four: true }, onProgress, cancelled });
      cards.push(...mv.level4);
    }
    return { cards, openingSummary: '', decisions };
  }
  // The Summary is at the opening's start, so every branch is on it; the
  // groups are those of the first split in each branch (e.g. after 4.c3 Nf6
  // and after 4.d3 Nf6 when 4.c3, 4.d3 and 4.O-O all get ...Nf6).
  const at: MapNode = result.root;
  // A quiet group that splits again further on (4.c3 / 4.O-O, then 5.d4 or
  // 5.d3) gives way to the groups of that later split: they are where your
  // plan really changes. A forcing group or a gambit keeps its own line.
  const outer: MapMove[] = [];
  const outerPaths: MapMove[][] = [];
  const groups: { split: MapSplit; g: MapGroup }[] = result.splits.flatMap((split) =>
    split.groups.flatMap((g) => {
      if (g.splits.length === 0 || g.moves.some((m) => m.move.gambit) || isForcing(groupLine(split, g))) return [{ split, g }];
      outer.push(...g.moves.map((m) => m.move));
      outerPaths.push(...g.moves.map((m) => [...split.at.path, m.move]));
      return g.splits.flatMap((sp) => sp.groups.map((h) => ({ split: sp, g: h })));
    })
  );
  const label = (m: MapMove) => moveLabel(m, startPly);

  onProgress?.('Summary: reading the explorer…');
  const rootPlan = await generatePlan(at.state, yourColor, fetcher, { ...DEFAULT_PLAN_OPTIONS, depth: 5 }, (t) => onProgress?.(`Summary: ${t}`), undefined, cancelled, engineEval);

  // A forcing try gets its own recorded line (a Specific line card); so does
  // a gambit (`isGambit`).
  const lines = groups.map(({ split, g }) => groupLine(split, g));
  const gambits = groups.map(({ g }) => g.moves.some((m) => m.move.gambit));
  const forcing = lines.map((l, i) => isForcing(l) || gambits[i]);
  const forcingOpp = new Set<string>();
  const collectOpp = (list: LineMove[]) =>
    list.forEach((n) => {
      if (n.after.turn === yourColor) forcingOpp.add(keyOf(n));
      collectOpp(n.children);
    });
  lines.forEach((l, i) => forcing[i] && collectOpp(l));
  const forcingGroupMoves = groups.flatMap(({ g }, i) => (forcing[i] ? g.moves.map((m) => m.move) : []));
  // With levels (3a) a forcing try's line goes on while one move of yours is
  // clearly the best (criticalLine.ts: Stockfish at least 0.3 pawn better
  // than every other move played in 10% of the games there), not just 4 of
  // your moves; the text says where and why it ends.
  // When not even your first answer is clearly the best, the try is no
  // level 3a line (no Specific line card): its setup is a level 4 variation.
  const shown: LineMove[][] = [...lines];
  const lineEnds: string[][] = lines.map(() => []);
  const noLine: boolean[] = lines.map(() => false);
  if (levels)
    for (const [i, { split, g }] of groups.entries()) {
      if (!forcing[i] || cancelled?.()) continue;
      onProgress?.(`Specific line ${label(g.moves[0].move)}: following it…`);
      const c = await criticalLine(split.at.state, g.moves.map((m) => m.move), split.at.weight, yourColor, fetcher, engineLines, DEFAULT_CRITICAL_OPTIONS, cancelled);
      if (!c.line.some((n) => n.children.length > 0)) {
        noLine[i] = c.stops.length > 0 && c.stops.every((x) => x.reason === 'close');
        continue;
      }
      shown[i] = c.line;
      const base = startPly + split.at.path.length;
      lineEnds[i] = c.stops
        .filter((x) => x.reason === 'close')
        .slice(0, 2)
        .map((x) => stopText(x, (k) => moveNumber(base + k)))
        .filter(Boolean);
    }
  const groupMoves = [...outer, ...groups.flatMap(({ g }) => g.moves.map((m) => m.move))];

  const cards: CardSpec[] = [];
  const groupReactions: string[] = [];
  const replyRows: string[] = [];
  const reactions: Reaction[] = rootPlan.reactions.map((r) => ({ ...r, fullPath: [...at.path, ...r.path] }));
  const onCards = new Set<string>(); // "trigger>answer" pairs drawn on a group's own card
  // `own`: your moves in that group ("from+to"), for the general plan's later
  // moves drawn after its answer (below).
  // `after`: the scan's node after your answer, for the follow-ups (below).
  const draws: { moves: Move[]; reply?: Move; extra: Move[]; link?: string; family: number; own: Set<string>; after?: MapNode; at?: MapNode }[] = [];
  // Per group with its own card: your moves on it ("from+to").
  const groupOwn: Set<string>[] = [];
  // Your moves already played on the way to a node.
  const playedBefore = (n: MapNode) => n.path.filter((m) => (m.ply % 2 === 0) === (at.state.turn === yourColor)).map(keyOf);
  const usedNames = new Set<string>();
  const uniqueName = (base: string, split: MapSplit) => {
    const name = usedNames.has(base) && split.at.path.length ? `${base} (after ${label(split.at.path[split.at.path.length - 1])})` : base;
    usedNames.add(name);
    return name;
  };

  // The first opponent decision when it is no split (all its moves get the
  // same plan): one merged Reply row, "4. !c3 / !d3 / !O-O | Nf6 d6".
  let first: MapNode = result.root;
  while (first.mine && first.children.length > 0) first = first.children[0].node;
  const merged = !first.mine && first.children.length > 0 && !result.splits.some((sp) => sp.at === first) ? first.children.map((c) => c.move) : [];

  for (const [i, { split, g }] of groups.entries()) {
    if (cancelled?.()) break;
    const opp = g.moves[0].move;
    const reply = g.main.mine ? g.main.children[0]?.move : undefined;
    const names = g.moves.map((m) => `!${m.move.san}`).join(' / ');
    const pct = `${Math.round(g.main.weight * 100)}% of all games`;
    let link: string | undefined;
    let extra: Move[] = [];
    let rowMoves = reply?.san ?? '';
    let rowExcept: string[] = [];
    let groupKeys = new Set<string>();

    const line = shown[i];
    if (forcing[i]) {
      // A forcing try: its own recorded line with the variations.
      const { own, variations } = describeLine(line, yourColor);
      if (!noLine[i]) link = newId();
      if (link) cards.push({
        id: link,
        kind: 'line',
        name: uniqueName(`Specific line: ${label(opp)}`, split),
        info: levels ? `Forcing line (captures and checks), followed while one move is clearly best, ${pct}` : `Forcing line (captures and checks), ${pct}`,
        boards: [
          {
            id: newId(),
            kind: 'reactions',
            path: split.at.path,
            start: split.at.state,
            text: [
              own.length ? `Key moves: ${own.join(' ')}` : '',
              variations.length ? `Key reactions: ${variations.join(', ')}` : '',
              ideasLine(lineIdeas(split.at.state, line, yourColor)),
              ...lineEnds[i],
              `Source: ${source}`
            ]
              .filter(Boolean)
              .join('\n'),
            line
          }
        ]
      });
      rowMoves = own.slice(0, 6).join(' ');
      rowExcept = variations.map(toExcept);
      // A gambit is learnt as a line of its own and doesn't take moves out of
      // the general plan on the Summary (Jonas's Italian keeps ...d6 and
      // ...O-O next to the Evans line).
      groupKeys = new Set([...playedBefore(split.at), ...ownKeysIn(line, yourColor)]);
      if (!gambits[i]) groupOwn.push(groupKeys);
    } else {
      onProgress?.(`Plan after ${label(opp)}: reading the explorer…`);
      const gPlan = await generatePlan(g.main.state, yourColor, fetcher, { ...DEFAULT_PLAN_OPTIONS, depth: 5 }, (t) => onProgress?.(`Plan after ${label(opp)}: ${t}`), undefined, cancelled, engineEval);
      const weight = g.main.weight;
      gPlan.reactions.forEach((r) => reactions.push({ ...r, share: r.share * weight, fullPath: [...g.main.path, ...r.path] }));
      const diff = gPlan.ownKeys.filter((k) => !rootPlan.ownKeys.includes(k) && k !== (reply ? keyOf(reply) : ''));
      if (!gPlan.problem && diff.length >= 3) {
        // A quiet try that changes your plan: its own Plan card.
        link = newId();
        cards.push({
          id: link,
          kind: 'reaction',
          name: uniqueName(`Reaction: ${names}`, split),
          info: `${diff.length} of your moves differ from the main plan, ${pct}`,
          boards: [{ id: newId(), kind: 'plan', path: g.main.path, final: g.main.state, text: withIdeas(planDescription(gPlan, source), planIdeas(g.main.state, planArrowMoves(g.main.state, gPlan.arrows, yourColor), yourColor)), arrows: gPlan.arrows, circles: [] }]
        });
        gPlan.pairs.forEach((p) => p.answers.forEach((a) => onCards.add(`${keyOf(p.trigger)}>${keyOf(a)}`)));
        groupKeys = new Set([...playedBefore(g.main), ...gPlan.ownKeys, ...(reply ? [keyOf(reply)] : [])]);
        groupOwn.push(groupKeys);
        rowMoves = gPlan.keyMoves.join(' ');
        rowExcept = gPlan.keyReactions.map(toExcept);
      } else {
        // A small difference: only the dark pair on the Summary.
        extra = diff.slice(0, 2).map((k) => ({ from: k.slice(0, 2), to: k.slice(2, 4), san: gPlan.ownSan[k] ?? k }));
        rowMoves = [reply?.san, ...extra.map((m) => m.san)].filter(Boolean).join(' ');
        rowExcept = g.splits.flatMap((sp) => sp.groups.slice(1).map((sg) => `?${sg.main.children[0]?.move.san ?? '…'} after !${sg.moves[0].move.san}`));
        groupKeys = new Set([...playedBefore(g.main), ...gPlan.ownKeys, ...(reply ? [keyOf(reply)] : [])]);
      }
    }
    draws.push({ moves: g.moves.map((m) => m.move), reply, extra, link, family: i, own: groupKeys, after: reply ? g.main.children[0]?.node : undefined, at: g.main });
    groupReactions.push(`${names} => ${rowMoves || '…'}`);
    replyRows.push(`${moveNumber(startPly + opp.ply)} ${names} | ${rowMoves} | ${rowExcept.join('\\n')}`);
  }

  // The root plan's pairs stay, in their colour family, unless the opponent
  // move is a move of a split or of the first decision (its group has the
  // pair), inside a forcing line (its Specific line has it), or the pair is
  // on a group's own card.
  const skip = new Set([...groupMoves, ...merged].map(keyOf));
  const rootPairs = rootPlan.pairs.filter(
    (p) => !skip.has(keyOf(p.trigger)) && !forcingOpp.has(keyOf(p.trigger)) && !p.answers.some((a) => onCards.has(`${keyOf(p.trigger)}>${keyOf(a)}`))
  );
  // Light moves keep their exceptions, except for an opponent move that has
  // its own row (a move of a split or of the first decision).
  const skipSans = new Set([...groupMoves, ...merged].map((m) => `!${m.san}`));
  // Your plan in light colours: the root plan's light moves that you also
  // play in every branch with its own card (Nxe4 in the Berlin is no
  // general move when 4.d3 gets its own plan; it becomes 4.O-O's answer).
  // In colours without a gap: what is left of the root plan's colours goes
  // to green, orange, red, blue in order.
  // A light colour is a turn (green: your 1st move from here, orange: your
  // 2nd …), so with opponent choices on the Summary only an unbroken run
  // from green stays light. When your 1st move depends on the opponent's
  // choice (the Scotch: ...bxc6 after 5.Nxc6, ...Bb4 after 5.Nc3) nothing is
  // light, and a later general move is drawn after each group's answer in
  // its dark tint, numbered, but only where it really is your next move
  // (`followUps` below). Without opponent choices the colours close up.
  const generalRaw = rootPlan.arrows.filter((a) => !a.color.startsWith('dark') && groupOwn.every((own) => own.has(keyOf(a))));
  const generalColors = new Set(generalRaw.map((a) => a.color));
  let run = 0;
  while (run < COLORS.length && generalColors.has(COLORS[run])) run++;
  const lightOrder = [...generalColors].sort((x, y) => COLORS.indexOf(x) - COLORS.indexOf(y));
  const general =
    draws.length === 0
      ? generalRaw.map((a) => ({ ...a, color: COLORS[lightOrder.indexOf(a.color)] ?? a.color }))
      : generalRaw.filter((a) => COLORS.indexOf(a.color) >= 0 && COLORS.indexOf(a.color) < run);
  const laterGeneral: Move[] = (draws.length === 0 ? [] : generalRaw.filter((a) => !general.includes(a)))
    .sort((x, y) => COLORS.indexOf(x.color) - COLORS.indexOf(y.color))
    .map((a) => ({ from: a.from, to: a.to, san: rootPlan.ownSan[keyOf(a)] ?? keyOf(a) }));
  const generalKeys = new Set(general.map(keyOf));
  const keyMoves = general.map((a) => rootPlan.ownSan[keyOf(a)] ?? keyOf(a));
  if (merged.length > 0) replyRows.unshift(`${moveNumber(startPly + first.path.length)} ${merged.map((m) => `!${m.san}`).join(' / ')} | ${keyMoves.join(' ')} | `);
  const summaryArrows: Arrow[] = general.map((a) => {
      const responses = a.notes?.responses?.filter((r) => !skipSans.has(r.trigger));
      if (!a.notes?.responses || responses?.length === a.notes.responses.length) return a;
      const { responses: _r, ...rest } = a.notes;
      const notes = responses?.length ? { ...rest, responses } : rest;
      return Object.keys(notes).length ? { ...a, notes } : { from: a.from, to: a.to, color: a.color };
    });
  // The Summary shows one position and the app reads whose move an arrow is
  // from the piece on its start square. So your answer starts on one of your
  // pieces, or at the end of one of your light arrows with the same piece
  // (Be3, then !Bxd4 => Bxd4), or of an earlier answer of its own pair; the
  // opponent's move starts on its own piece of that kind, or at the end of
  // an earlier opponent move of its group. Others are not drawn here (Nf6
  // from e4 after ...Nxe4 read as a White pawn's move; the Scotch's !exd6
  // from an empty e5 while the pawn is still on e4 read as yours).
  const pieceOfSan = (san: string) => (/^O-O/.test(san) ? 'K' : /^[KQRBN]/.test(san) ? san[0] : 'P');
  const yoursStartsRight = (m: Move, before: Move[]) => {
    const p = at.state.pieces[m.from];
    if (p) return p[0] === yourColor;
    return general.some((a) => a.to === m.from && at.state.pieces[a.from]?.[1] === pieceOfSan(m.san)) || before.some((b) => b.to === m.from);
  };
  const oppStartsRight = (m: Move, before: Move[] = []) => {
    const p = at.state.pieces[m.from];
    if (p) return p[0] !== yourColor && p[1] === pieceOfSan(m.san);
    return before.some((b) => b.to === m.from);
  };
  const drawable = (answers: Move[]) => answers.filter((m, i) => yoursStartsRight(m, answers.slice(0, i)));
  // A root pair only with an answer drawn here: an opponent arrow without
  // one says nothing (the Maróczy's !Nxd4 kept only 9.Qd1 of the 8.Qxg4
  // line once the recaptures the shield shows were left out).
  const drawnRoot = rootPairs.filter((p) => oppStartsRight(p.trigger) && drawable(p.answers).length > 0);
  for (const p of drawnRoot) [p.trigger, ...drawable(p.answers)].forEach((m) => summaryArrows.push({ from: m.from, to: m.to, color: p.color }));
  // Each group's pair: the opponent's move and your answer in one dark tint.
  const usedFamilies = new Set(drawnRoot.map((p) => COLORS.findIndex((c) => DARK[c] === p.color)));
  // The opponent choices on the Summary with their dark tint: where your
  // pieces go is told by them (design 5, pieceRoutes.ts).
  const routeFamilies: RouteFamily[] = drawnRoot.map((p) => ({ moves: [p.trigger], color: p.color }));
  // A numbered move after a group's answer says "and then you play this":
  // only where it is your next move in at least half of the games after the
  // previous arrow, the opponent's replies in between weighted by their games
  // (Jonas, 2026-12-12: d5 as dark orange 2 after ...Bb4 came only after
  // 6.Nxc6 bxc6 7.Bd3; after 5.Nxc6 bxc6 only 6.Bd3, 28%, is met by d5,
  // 6.e5, 59%, by ...Qe7). The first move that fails ends the follow-ups.
  const followUps = (from: MapNode | undefined, moves: Move[]): Move[] => {
    let nodes: MapNode[] = from ? [from] : [];
    const out: Move[] = [];
    for (const m of moves) {
      const total = nodes.reduce((t, n) => t + n.weight, 0);
      const next: MapNode[] = [];
      let w = 0;
      for (const n of nodes) {
        for (const c of n.children) {
          const mine = c.node.mine ? c.node.children[0] : undefined;
          if (!mine || keyOf(mine.move) !== keyOf(m)) continue;
          w += c.node.weight;
          next.push(mine.node);
        }
      }
      if (total <= 0 || w / total < NEXT_SHARE) break;
      out.push(m);
      nodes = next;
    }
    return out;
  };
  const answersOf = (d: (typeof draws)[number]) => {
    const replyDrawn = d.reply && !generalKeys.has(keyOf(d.reply)) ? [d.reply] : [];
    const taken = new Set([...(d.reply ? [keyOf(d.reply)] : []), ...d.extra.map(keyOf)]);
    const later = laterGeneral.filter((m) => d.own.has(keyOf(m)) && !taken.has(keyOf(m)));
    return drawable([...replyDrawn, ...followUps(d.after, [...d.extra, ...later])]);
  };
  // Why this recapture and not another (Jonas, 2026-12-17: "at !Nxc6 dxc6
  // only when their queen can't take mine ..., else bxc6"): for a pair whose
  // opponent move takes one of your pieces and whose answer takes back on
  // that square, the most played other recapture there (at least 1% of the
  // games) and Stockfish's best reply to it, named: "bxc6, not dxc6: after
  // dxc6, !Qxd8+ trades the queens and only your king can take back, so you
  // can no longer castle." On your answer's arrow (a note in Study) and in
  // the Summary's text.
  const recaptureWhy = new Map<string, string>();
  const oppOf = yourColor === 'w' ? 'b' : 'w';
  const NAMES: Record<string, string> = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };
  if (engineLines)
    for (const d of draws) {
      if (cancelled?.()) break;
      const trig = d.moves[0];
      const node = d.at;
      if (!node || !d.reply || d.moves.length !== 1 || d.reply.to !== trig.to) continue;
      let before = result.root.state;
      try {
        for (const m of node.path.slice(result.root.path.length, -1)) before = makeMove(before, m.from, m.to, m.promotion).next;
      } catch {
        continue;
      }
      if (before.pieces[trig.to]?.[0] !== yourColor) continue;
      const after = node.state;
      const res = await fetcher(toFen(after.pieces, after.turn, after.castling, after.enPassant)).catch(() => null);
      const total = res?.moves.reduce((t, m) => t + m.games, 0) ?? 0;
      const alt = (res?.moves ?? [])
        .map((m) => ({ m, mv: moveForSan(after, m.san) }))
        .filter((x) => x.mv && x.mv.to === trig.to && x.mv.from !== d.reply!.from && x.m.games >= 0.01 * total)
        .sort((a, b) => b.m.games - a.m.games)[0];
      if (!alt?.mv) continue;
      let st2: GameState;
      let altSan: string;
      try {
        const r2 = makeMove(after, alt.mv.from, alt.mv.to, alt.mv.promotion);
        st2 = r2.next;
        altSan = r2.san;
      } catch {
        continue;
      }
      const top = await engineLinesFor(engineLines, st2);
      if (!top || top.length === 0) continue;
      const forMover = (cp: number) => (st2.turn === 'w' ? cp : -cp);
      const best = [...top].sort((a, b) => forMover(b.cp) - forMover(a.cp))[0];
      let r3;
      try {
        r3 = makeMove(st2, best.from, best.to, best.promotion);
      } catch {
        continue;
      }
      const taken = st2.pieces[best.to];
      const backers = Object.entries(r3.next.pieces).filter(([sq, p]) => p?.[0] === yourColor && legalMovesFrom(r3.next, sq).includes(best.to)).map(([, p]) => p![1]);
      const canCastle = yourColor === 'w' ? r3.next.castling.wK || r3.next.castling.wQ : r3.next.castling.bK || r3.next.castling.bQ;
      let what: string;
      if (taken?.[0] === yourColor && taken[1] === 'Q' && backers.length > 0)
        what = backers.every((k) => k === 'K') ? `trades the queens and only your king can take back${canCastle ? ', so you can no longer castle' : ''}` : 'trades the queens';
      else {
        const idea = moveIdea({ ...st2, turn: oppOf }, best, oppOf);
        what = idea ? idea.replace(/^\S+\s/, '') : 'is the answer Stockfish gives';
      }
      recaptureWhy.set(`${keyOf(trig)}>${keyOf(d.reply)}`, `${d.reply.san}, not ${altSan} (${Math.round((alt.m.games / Math.max(1, total)) * 100)}% of the players): after ${altSan}, !${r3.san} ${what}.`);
    }
  const drawColor = new Map<(typeof draws)[number], ArrowColor>(); // each pair's dark tint (levels: per variation)
  for (const d of draws) {
    // A move you play anyway is already on the Summary in a light colour.
    if (!d.link && answersOf(d).length === 0) continue;
    let fam = d.family % COLORS.length;
    for (let k = 0; k < COLORS.length && usedFamilies.has(fam); k++) fam = (fam + 1) % COLORS.length;
    usedFamilies.add(fam);
    const dark = DARK[COLORS[fam]];
    drawColor.set(d, dark);
    routeFamilies.push({ moves: d.moves, color: dark });
    d.moves.filter((m, j) => oppStartsRight(m, d.moves.slice(0, j))).forEach((m, j) => summaryArrows.push({ from: m.from, to: m.to, color: dark, ...(d.link && j === 0 ? { notes: { linkCardId: d.link } } : {}) }));
    answersOf(d).forEach((m) => {
      const why = d.reply && keyOf(m) === keyOf(d.reply) ? recaptureWhy.get(`${keyOf(d.moves[0])}>${keyOf(m)}`) : undefined;
      summaryArrows.push({ from: m.from, to: m.to, color: dark, ...(why ? { notes: { reason: why } } : {}) });
    });
  }
  // "Key reactions": the groups, the root pairs kept, and the exceptions of
  // the light moves drawn here (not for an opponent move that is already
  // named). An exception of a plan move the Summary doesn't show reads
  // wrong: the Scotch's "!Bd3 => cxd5" belonged to Bb4 or O-O, not to d5.
  const pairTriggers = new Set(rootPlan.pairs.map((p) => `!${p.trigger.san}`));
  const exceptionTriggers = new Set<string>();
  const exceptions = (rootPlan.details?.exceptions ?? [])
    .filter((e) => {
      if (!keyMoves.includes(e.move) || pairTriggers.has(e.trigger) || skipSans.has(e.trigger) || exceptionTriggers.has(e.trigger)) return false;
      exceptionTriggers.add(e.trigger);
      return true;
    })
    .map((e) => `${e.trigger} => ${e.text}`);
  // A pair's answers are alternatives (each comes right after the opponent's
  // move, in different lines); the text names the ones drawn on the Summary
  // (Qd1 from an empty g4 in the Maróczy's 8.Qxg4 Nxd4 9.Qd1 is not one).
  const keyReactions = [...groupReactions, ...drawnRoot.map((p) => `!${p.trigger.san} => ${drawable(p.answers).map((a) => a.san).join(' / ')}`), ...exceptions];

  // Where each of your pieces goes from the Summary's position (design 5).
  const pieceRoutes = findPieceRoutes(result.root, yourColor, routeFamilies);

  // The Summary as a sheet of rules of thumb (design B2, summarySheet.ts):
  // per family the order of your moves, the exceptions and the taking back.
  // In Study it replaces the drawing exercise, and its "Per piece" tab
  // replaces the ghost pieces. With levels the most played family (the
  // first: at each decision the most played branch first) is level 2, the others level 4.
  onProgress?.('Summary: the order of your moves…');
  const rawSheet = buildSummarySheet(result, yourColor);
  await annotateSheet(rawSheet, at.state, yourColor, fetcher, engineLines);
  const sheet = rawSheet.families.some((f) => f.steps.length > 0) ? toBoardSheet(rawSheet, at.state, startPly) : null;
  const mainIdx = sheet ? rawSheet.families.findIndex((f) => f.steps.length > 0) : -1;
  const shownFamilies = rawSheet.families.filter((f, i) => f.steps.length > 0 && (i === mainIdx || f.share >= OTHER_SHARE));
  // A pair a level 2 or level 4 sheet already shows (a step or an exception).
  const inSheet = (trigger: string, answer: string) =>
    shownFamilies.some(
      (f) =>
        f.steps.some((st) => bare(st.answer.san) === bare(answer) && st.triggers.some((t) => bare(t.san) === bare(trigger))) ||
        f.exceptions.some((e) => bare(e.answer.san) === bare(answer) && [e.trigger, ...(e.triggers ?? [])].some((t) => bare(t) === bare(trigger)))
    );
  const playFrom = (path: Move[]): GameState | null => {
    let st = at.state;
    try {
      for (const m of path) st = makeMove(st, m.from, m.to, m.promotion).next;
    } catch {
      return null;
    }
    return st;
  };

  // Rules of thumb → their own card, all of them: with Stockfish an answer
  // about its best wherever the opponent's move comes; without it the answer
  // most players choose wherever it comes (rulesOfThumb.ts).
  interface RuleBoard extends Reaction {
    text: string;
    src?: StockfishRule | RuleOfThumb | LineRule;
  }
  let ruleBoards: RuleBoard[] = [];
  if (engineLines) {
    onProgress?.('Rules of thumb: reading the explorer…');
    // What the Specific lines answer, so that a rule never says otherwise.
    const shownAnswers = new Map<string, string[]>();
    const posKey = (s: GameState) => toFen(s.pieces, s.turn, s.castling, s.enPassant);
    const addShown = (before: GameState, list: LineMove[]) => {
      if (before.turn === yourColor && list.length > 0) {
        const k = posKey(before);
        const had = shownAnswers.get(k) ?? [];
        list.forEach((n) => had.includes(keyOf(n)) || had.push(keyOf(n)));
        shownAnswers.set(k, had);
      }
      list.forEach((n) => addShown(n.after, n.children));
    };
    groups.forEach(({ split }, i) => forcing[i] && addShown(split.at.state, shown[i]));
    const found = await findStockfishRules(result.root, yourColor, fetcher, engineLines, DEFAULT_STOCKFISH_RULE_OPTIONS, (t) => onProgress?.(`Rules of thumb: ${t}`), cancelled, (fen) => shownAnswers.get(fen));
    ruleBoards = found.map((r) => ({ trigger: r.trigger, answer: r.answer, path: r.path, after: r.after, share: r.weight, fullPath: r.path, text: stockfishRuleText(r, source), src: r }));
    // And the rules along the opening's own lines (design 5: !Qe2 => Nd5,
    // !c4 => Ba6), unless a rule above has the same pair.
    onProgress?.('Rules of thumb: along the lines…');
    const pairKey = (r: { trigger: Move; answer: Move }) => `${keyOf(r.trigger)}>${keyOf(r.answer)}`;
    const general = new Set(found.map(pairKey));
    const lineFound = (await findLineRules(result.root, yourColor, fetcher, engineLines, DEFAULT_LINE_RULE_OPTIONS, cancelled)).filter((r) => !general.has(pairKey(r)));
    ruleBoards.push(...lineFound.map((r) => ({ trigger: r.trigger, answer: r.answer, path: r.path, after: r.after, share: r.weight, fullPath: r.path, text: lineRuleText(r, source, setup.length), src: r })));
  } else {
    onProgress?.('Rules of thumb: reading the explorer…');
    const found = await findRulesOfThumb(result.root, yourColor, fetcher, DEFAULT_RULE_OPTIONS, cancelled);
    ruleBoards = found.map((r) => ({
      trigger: r.trigger,
      answer: r.answer,
      path: r.path,
      after: r.after,
      share: r.weight,
      fullPath: r.path,
      src: r,
      text: [
        `If !${r.trigger.san} => ${r.answer.san}`,
        `!${r.trigger.san} ${r.reason}. ${r.answer.san} is played in ${Math.round(r.answerShare * 100)}% of ${r.games} games (${r.positions} position${r.positions === 1 ? '' : 's'}).`,
        `Source: ${source}`
      ].join('\n')
    }));
  }
  // A rule's board shows after which move it comes (Jonas, Scotch feedback:
  // "c5, but after which move?"): the position before the opponent's move,
  // with that move and your answer in one dark tint (in Study the
  // opponent's arrow is drawn for you, then you draw the answer).
  const rootLen = result.root.path.length;
  const beforeOf = (fullPath: Move[]): GameState | null => {
    let st = result.root.state;
    try {
      for (const m of fullPath.slice(rootLen, -1)) st = makeMove(st, m.from, m.to, m.promotion).next;
    } catch {
      return null;
    }
    return st;
  };
  // A rule the Summary already shows (the same pair from the same position,
  // linked to its card) is left out: !Nc3 => Bb4 in the Scotch.
  const fenOfState = (s: GameState) => toFen(s.pieces, s.turn, s.castling, s.enPassant);
  const rootFen = fenOfState(result.root.state);
  ruleBoards = ruleBoards.filter((r) => {
    const before = r.fullPath.length > rootLen ? beforeOf(r.fullPath) : null;
    if (!before || fenOfState(before) !== rootFen) return true;
    return !draws.some((d) => d.reply && keyOf(d.reply) === keyOf(r.answer) && d.moves.some((m) => keyOf(m) === keyOf(r.trigger)));
  });
  const boardOf = (r: Reaction, text: string): BoardSpec => {
    const before = r.fullPath.length > rootLen ? beforeOf(r.fullPath) : null;
    if (!before || before.pieces[r.trigger.from]?.[0] === yourColor)
      return { id: newId(), kind: 'plan', path: r.fullPath, final: r.after, text, arrows: [{ from: r.answer.from, to: r.answer.to, color: 'green' }], circles: [{ square: r.trigger.to, color: 'red' }] };
    return {
      id: newId(),
      kind: 'plan',
      path: r.fullPath.slice(0, -1),
      final: before,
      text,
      arrows: [
        { from: r.trigger.from, to: r.trigger.to, color: 'darkGreen' },
        { from: r.answer.from, to: r.answer.to, color: 'darkGreen' }
      ],
      circles: []
    };
  };
  // A rule board as design 5 (BoardRules.tsx): what kind of rule, why (what
  // the opponent's move does, what your answer does), how often it is
  // played, marks for a pin or a threat, and a counterexample: the
  // opponent's other move after which the answer is not about Stockfish's
  // best, with what players play there instead.
  const oppSide = yourColor === 'w' ? 'b' : 'w';
  const PIECE_NAME: Record<string, string> = { P: 'pawn', N: 'knight', B: 'bishop', R: 'rook', Q: 'queen', K: 'king' };
  const sqIn = (text: string | null | undefined, verb: string) => text?.match(new RegExp(`${verb} the \\w+ on ([a-h][1-8])`))?.[1];
  const ruleOf = async (r: Reaction, src: StockfishRule | RuleOfThumb | LineRule, before: GameState): Promise<BoardRule | null> => {
    // The opponent's move: "keeps Bd6 out" says little next to what it attacks.
    const rawIdea = moveIdea({ ...before, turn: oppSide }, r.trigger, oppSide);
    const trigIdea = rawIdea && / and keeps \S+( and \S+)? out/.test(rawIdea) ? rawIdea.replace(/ and keeps \S+( and \S+)? out/, '') : rawIdea && /keeps \S+( and \S+)? out and /.test(rawIdea) ? rawIdea.replace(/keeps \S+( and \S+)? out and /, '') : rawIdea;
    const ansIdea = moveIdea(r.after, r.answer, yourColor);
    const strip = (t: string | null) => t?.replace(/^\S+\s/, '');
    // What the opponent's move threatens (also a capture it unpins: !Qe2
    // threatens exf6) and how your answer meets it.
    const threat = threatsMade(before, r.trigger, oppSide)[0];
    const named = threat && trigIdea?.includes(`on ${threat.to}`);
    const threatText = threat && !named ? `threatens ${threat.san} (the ${PIECE_NAME[threat.target]} on ${threat.to})` : '';
    const trigPart = trigIdea ? `!${r.trigger.san} ${strip(trigIdea)}${threatText ? ` and ${threatText}` : ''}` : threatText ? `!${r.trigger.san} ${threatText}` : src.reason ? `!${r.trigger.san} ${src.reason}` : '';
    const met = threat ? threatAnswer(r.after, r.answer, threat, yourColor) : null;
    const parts = [trigPart, met ?? (ansIdea ? `${r.answer.san} ${strip(ansIdea)}` : '')].filter(Boolean);
    const why = parts.length ? `${parts.join('; ')}.` : undefined;
    const marks: RuleMark[] = [];
    if (threat) marks.push({ kind: 'threat', from: threat.from, to: threat.to, label: threat.san });
    const hit = sqIn(trigIdea, 'attacks');
    if (hit && hit !== threat?.to) marks.push({ kind: 'threat', from: r.trigger.to, to: hit, label: 'threat' });
    const trigPin = sqIn(trigIdea, 'pins');
    if (trigPin) marks.push({ kind: 'pin', from: r.trigger.to, to: trigPin, label: 'pin' });
    const ansPin = sqIn(ansIdea, 'pins') ?? (met ? sqIn(met, 'pins') : undefined);
    if (ansPin) marks.push({ kind: 'pin', from: r.answer.to, to: ansPin, label: 'pin' });
    // Taking back on the square just taken; an exception when the piece goes
    // where the Summary's routes never send it.
    const takesYours = before.pieces[r.trigger.to]?.[0] === yourColor;
    const routes = pieceRoutes.find((p) => p.square === r.answer.from && at.state.pieces[p.square] === before.pieces[r.answer.from]);
    const kind: BoardRule['kind'] = takesYours && r.answer.to === r.trigger.to ? 'recapture' : routes && !routes.routes.some((x) => x.to === r.answer.to) ? 'exception' : 'step';
    const sf = 'checked' in src ? src : undefined;
    const ln = 'line' in src ? src : undefined;
    const share = `Played in ${Math.round((sf?.played ?? ln?.played ?? src.answerShare) * 100)}% of the games there`;
    let contrast: BoardRule['contrast'];
    if (ln?.contrast) {
      const c = ln.contrast;
      contrast = {
        moves: [...setup, ...r.fullPath.slice(0, -1)].map((m) => m.san).join(' '),
        trigger: c.san,
        instead: c.instead,
        text: `After !${c.san} instead, ${c.insteadShare >= 0.5 ? 'most players play' : 'the most played move is'} ${c.instead} (${Math.round(c.insteadShare * 100)}%), ${r.answer.san} ${Math.round(c.answerShare * 100)}%.`
      };
    } else if (sf?.notAfter) {
      const mv = moveForSan(before, sf.notAfter);
      try {
        if (mv) {
          const next = makeMove(before, mv.from, mv.to, mv.promotion).next;
          const res = await fetcher(toFen(next.pieces, next.turn, next.castling, next.enPassant));
          const answerSan = r.answer.san.replace(/[+#]$/, '');
          const other = res.moves.find((x) => x.san.replace(/[+#]$/, '') !== answerSan && moveForSan(next, x.san));
          const total = res.moves.reduce((t, x) => t + x.games, 0);
          if (other && total > 0) {
            contrast = {
              moves: [...setup, ...r.fullPath.slice(0, -1)].map((m) => m.san).join(' '),
              trigger: sf.notAfter,
              instead: other.san,
              text: `After !${sf.notAfter} instead, ${r.answer.san} is not about Stockfish's best; most players play ${other.san} there (${Math.round((other.games / total) * 100)}%).`
            };
          }
        }
      } catch {
        contrast = undefined;
      }
    }
    return {
      kind,
      trigger: r.trigger.san,
      answer: r.answer.san,
      ...(sf?.condition ? { when: sf.condition } : {}),
      ...(why ? { why: why.charAt(0) === '!' ? why : why.charAt(0).toUpperCase() + why.slice(1) } : {}),
      share,
      ...(marks.length ? { marks: marks.slice(0, 3) } : {}),
      ...(contrast ? { contrast } : {})
    };
  };
  // A rule along a line belongs to its line's position, not to the Summary's:
  // it only gets a row in the Piece table.
  const threatsFrom: { r: Reaction; cardId: string; boardId: string; rule?: boolean; line?: boolean }[] = [];
  const ruleNames = new Map<string, string>();
  // Levels: the most played variation's exceptions to a confronting move
  // (indices into its exceptions) go on the Rules of thumb cards (3a); its
  // exceptions to a quiet move stay on the level 4 sheet.
  const confrontingEx = new Set<number>();
  const rawMain = mainIdx >= 0 ? rawSheet.families[mainIdx] : null;
  const mainTitle = mainIdx >= 0 && sheet ? sheet.families[mainIdx].title : '';
  const levelRules: { board: BoardSpec; r?: RuleBoard; line?: boolean }[] = [];
  if (ruleBoards.length > 0) {
    // In the order they come in the game, so the steps are numbered that
    // way: line by line (the scan's lines, most played first), each line's
    // rules by move.
    const orderOf = (path: Move[]): number[] => {
      const out: number[] = [];
      let n: MapNode | undefined = result.root;
      for (const m of path.slice(rootLen)) {
        const i: number = n ? [...n.children].sort((x, y) => y.node.weight - x.node.weight).findIndex((c) => keyOf(c.move) === keyOf(m)) : -1;
        out.push(i < 0 ? 99 : i);
        n = i < 0 || !n ? undefined : [...n.children].sort((x, y) => y.node.weight - x.node.weight)[i].node;
      }
      return out;
    };
    const cmp = (a: number[], b: number[]) => {
      for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i];
      return a.length - b.length;
    };
    ruleBoards.sort((a, b) => cmp(orderOf(a.fullPath), orderOf(b.fullPath)));
    const boards = ruleBoards.map((r) => boardOf(r, r.text));
    onProgress?.('Rules of thumb: their reasons and counterexamples…');
    const rules: (BoardRule | null)[] = [];
    for (const [k, r] of ruleBoards.entries()) {
      const b = boards[k];
      rules.push(b.kind === 'plan' && b.arrows.length === 2 && r.src ? await ruleOf(r, r.src, b.final) : null);
    }
    // Steps are numbered along their line: a rule along a line is step n+1
    // when n steps of the same line come before it (their move and answer
    // lead to its position: !e5 => Qe7 1, !Qe2 => Nd5 2, !c4 => Ba6 3). A
    // rule found with Stockfish holds in several positions: no number.
    const sans = (path: Move[]) => path.map((m) => m.san).join(' ');
    const linePaths = ruleBoards.map((r) => (r.src && 'line' in r.src ? [r.fullPath, ...r.src.alsoAfter].map((p) => `${sans([...p, r.answer])} `) : []));
    for (const [k, r] of ruleBoards.entries()) {
      const rule = rules[k];
      if (!rule) continue;
      if (rule.kind === 'step' && r.src && 'line' in r.src) {
        const here = `${sans(r.fullPath)} `;
        rule.n = 1 + ruleBoards.filter((_, j) => j !== k && rules[j]?.kind === 'step' && linePaths[j].some((p) => here.startsWith(p))).length;
      }
      const b = boards[k];
      if (b.kind === 'plan') boards[k] = { ...b, rule };
    }
    // Two cards (at most 8 boards each): the rules that hold wherever the
    // move comes, and the steps along the opening's lines.
    const isLine = (r: RuleBoard) => !!r.src && 'line' in r.src;
    if (levels) {
      // Level 3a: the rules that hold wherever the move comes, and the steps
      // along the lines whose opponent move confronts you; a quiet one is a
      // step of your setup (levels 2 and 4), unless no sheet shows it.
      const kept: typeof levelRules = [];
      for (const [k, r] of ruleBoards.entries()) {
        const before = r.fullPath.length > rootLen ? beforeOf(r.fullPath) : null;
        if (isLine(r) && before && !confronting(before, r.trigger, yourColor) && inSheet(r.trigger.san, r.answer.san)) continue;
        kept.push({ board: boards[k], r, line: isLine(r) });
      }
      // A rule that holds wherever the move comes gives way to a step along
      // a line with the same opponent move when its answer can be played
      // there too: two answers to !c4 on one card read as a contradiction
      // (Nb6 "when your knight is on d5" next to the step !c4 => Ba6, with
      // the knight on d5 as well; both are about Stockfish's best there).
      const steps = kept.filter((x) => x.line);
      for (const x of kept) {
        const clash = !x.line && x.r && steps.some((l) => {
          const a = l.r!;
          const b = x.r!;
          if (bare(a.trigger.san) !== bare(b.trigger.san) || keyOf(a.answer) === keyOf(b.answer)) return false;
          return a.after.pieces[b.answer.from] === b.after.pieces[b.answer.from] && legalMovesFrom(a.after, b.answer.from).includes(b.answer.to);
        });
        if (!clash) levelRules.push(x);
      }
    } else
      for (const [name, line] of [
        ['Rules of thumb', false],
        ['Rules of thumb: step by step', true]
      ] as const) {
        const ks = ruleBoards.map((r, k) => k).filter((k) => isLine(ruleBoards[k]) === line);
        if (ks.length === 0) continue;
        const cardId = newId();
        cards.push({ id: cardId, kind: 'rules', name, info: ks.map((k) => `!${ruleBoards[k].trigger.san} => ${ruleBoards[k].answer.san}`).join(', '), boards: ks.map((k) => boards[k]) });
        ks.forEach((k) => threatsFrom.push({ r: ruleBoards[k], cardId, boardId: boards[k].id, rule: true, line }));
      }
  }
  if (levels) {
    // The most played variation's exceptions to a confronting move: a rule
    // board each (an exception, gold "!"), the position before the move.
    const pairsShown = new Set(levelRules.flatMap((x) => (x.r ? [`${bare(x.r.trigger.san)}>${bare(x.r.answer.san)}`] : [])));
    for (const [ei, e] of (rawMain?.exceptions ?? []).entries()) {
      const trig = e.path[e.path.length - 1];
      const before = trig ? playFrom(e.path.slice(rootLen, -1)) : null;
      if (!trig || !before || bare(trig.san) !== bare(e.trigger) || before.pieces[trig.from]?.[0] === yourColor) continue;
      if (!confronting(before, trig, yourColor)) continue;
      confrontingEx.add(ei);
      if (pairsShown.has(`${bare(e.trigger)}>${bare(e.answer.san)}`)) continue;
      pairsShown.add(`${bare(e.trigger)}>${bare(e.answer.san)}`);
      const pct = Math.round(e.share * 100);
      levelRules.push({
        board: {
          id: newId(),
          kind: 'plan',
          path: e.path.slice(0, -1),
          final: before,
          text: [`If !${e.trigger} => ${e.answer.san} (an exception in ${theName(mainTitle)}${e.context ? `, after ${e.context}` : ''})`, e.why ?? '', `${pct}% of the games of ${theName(mainTitle)} go this way.`, `Source: ${source}`].filter(Boolean).join('\n'),
          arrows: [
            { from: trig.from, to: trig.to, color: 'darkGreen' },
            { from: e.answer.from, to: e.answer.to, color: 'darkGreen' }
          ],
          circles: [],
          rule: {
            kind: 'exception',
            trigger: e.trigger,
            answer: e.answer.san,
            ...(e.context ? { when: `after ${e.context}` } : {}),
            ...(e.why ? { why: e.why } : {}),
            share: `${pct}% of the games of ${theName(mainTitle)} go this way`
          }
        }
      });
    }
    // Rules with the same answer when the same opponent piece leaves the same
    // square become one rule (Jonas, 2026-12-19: "!Qf2 => Nb6" and "!Qe4 =>
    // Nb6" say the same: the queen leaves e2, c4 is no longer pinned and
    // cxd5 threatens). With a pin through that piece: "If the queen leaves e2
    // and d3" (the squares where the pin holds), a band along the pin and a
    // dot on every other square it can go to; Stockfish checks each move of
    // that piece players play there (at least 30 games and 2%), and one after
    // which your answer is more than 0.3 pawn worse than its best becomes an
    // exception. Without a pin: "If !Qe4 or !Qf2".
    {
      const mergeKey = (x: (typeof levelRules)[number]): string | null => {
        const b = x.board;
        if (b.kind !== 'plan' || !b.rule || b.arrows.length !== 2) return null;
        const [t, a] = b.arrows;
        const p = b.final.pieces[t.from];
        if (!p || p[0] === yourColor) return null;
        return `${p[1]}${t.from}>${a.from}${a.to}`;
      };
      const byKey = new Map<string, number[]>();
      levelRules.forEach((x, i) => {
        const k = mergeKey(x);
        if (k) byKey.set(k, [...(byKey.get(k) ?? []), i]);
      });
      const drop = new Set<number>();
      for (const idx of byKey.values()) {
        if (idx.length < 2) continue;
        const members = idx.map((i) => levelRules[i]);
        const repBoard = members[0].board;
        if (repBoard.kind !== 'plan' || !repBoard.rule) continue;
        const repRule = repBoard.rule;
        const [t, a] = repBoard.arrows;
        const before = repBoard.final;
        const piece = before.pieces[t.from]![1] as 'K' | 'Q' | 'R' | 'B' | 'N' | 'P';
        const name = PIECE_NAME[piece];
        const boardsOf = members.flatMap((m) => (m.board.kind === 'plan' && m.board.rule ? [m.board] : []));
        // Distinct moves only; one move (the same one from two positions) is no list.
        const distinct = [...new Set(boardsOf.map((b) => b.rule!.trigger))].slice(0, 6);
        const triggers = distinct.length >= 2 ? distinct : undefined;
        // The pin every merged move leaves (in each of their positions), the
        // one whose pinned piece then threatens something first (Ba6 on c4,
        // not Qe7 on e5 when the queen may also go to e4).
        const trigMove = moveForSan(before, repRule.trigger);
        const freed = (p: { pinned: string }) => (trigMove ? threatsMade(before, trigMove, oppSide).some((x) => x.from === p.pinned) : false);
        const pin =
          pinsThrough(before, t.from, yourColor)
            .filter((p) =>
              boardsOf.every(
                (b) => !p.keep.includes(b.arrows[0].to) && pinsThrough(b.final, t.from, yourColor).some((q) => q.pinner === p.pinner && q.pinned === p.pinned)
              )
            )
            .sort((x, y) => Number(freed(y)) - Number(freed(x)))[0] ?? null;
        const pinHolds = !!pin;
        const kind: BoardRule['kind'] = boardsOf.every((b) => b.rule!.kind === 'exception') ? 'exception' : 'step';
        const share = boardsOf.map((b) => (b.rule!.share ? `!${b.rule!.trigger}: ${b.rule!.share}` : '')).filter(Boolean).join('; ');
        let rule: BoardRule;
        if (pin && pinHolds) {
          const pinnedPiece = before.pieces[pin.pinned]!;
          const pinnedName = pinnedPiece[1] === 'P' ? pin.pinned : `${pinnedPiece[1]}${pin.pinned}`;
          const pinnerName = `${before.pieces[pin.pinner]![1]}${pin.pinner}`;
          // What the pinned piece threatens once it is free (cxd5).
          const threat = trigMove ? threatsMade(before, trigMove, oppSide).find((x) => x.from === pin.pinned) ?? null : null;
          // Stockfish on the moves of that piece players play here.
          const except: { san: string; best: string; worse: number }[] = [];
          if (engineLines) {
            const res = await fetcher(fenOfState(before)).catch(() => null);
            const total = res?.moves.reduce((s, m) => s + m.games, 0) ?? 0;
            const forYou = (cp: number) => (yourColor === 'w' ? cp : -cp);
            for (const m of res?.moves ?? []) {
              const mv = moveForSan(before, m.san);
              if (!mv || mv.from !== t.from || pin.keep.includes(mv.to) || m.games < 30 || m.games < 0.02 * total) continue;
              let next: GameState;
              try {
                next = makeMove(before, mv.from, mv.to, mv.promotion).next;
              } catch {
                continue;
              }
              if (!legalMovesFrom(next, a.from).includes(a.to)) continue;
              // An exception only where another move is clearly better (0.3 pawn,
              // the bar of a Specific line), not where Stockfish's taste differs a little.
              if (await isAboutBest(engineLines, next, `${a.from}${a.to}`, undefined, forYou, 30)) continue;
              const top = await engineLinesFor(engineLines, next);
              const best = top ? [...top].sort((x, y) => forYou(y.cp) - forYou(x.cp))[0] : null;
              let bestSan = '';
              try {
                bestSan = best ? makeMove(next, best.from, best.to, best.promotion).san : '';
              } catch {
                bestSan = '';
              }
              const own = await engineLinesFor(engineLines, next, [`${a.from}${a.to}`]);
              const ownCp = own?.find((l) => l.from === a.from && l.to === a.to)?.cp;
              except.push({ san: bare(m.san), best: bestSan, worse: best && ownCp !== undefined ? (forYou(best.cp) - forYou(ownCp)) / 100 : 0 });
            }
          }
          const freeText = `${pinnedName} is free${threat ? ` and ${threat.san} threatens your ${PIECE_NAME[threat.target]} on ${threat.to}` : ''}`;
          const exceptText = except.length ? ` Except after ${except.map((e) => `!${e.san}${e.best ? ` (Stockfish: ${e.best}${e.worse > 0 ? `; ${repRule.answer} ${e.worse.toFixed(1)} pawn worse` : ''})` : ''}`).join(', ')}.` : '';
          rule = {
            kind,
            trigger: repRule.trigger,
            ...(triggers ? { triggers } : {}),
            answer: repRule.answer,
            why: `On ${pin.keep.join(' or ')} the ${name} keeps ${pinnedName} pinned by ${pinnerName}. On any other square (orange dots) ${freeText}, so ${repRule.answer}.${exceptText}`,
            ...(share ? { share } : {}),
            leaves: { piece, keep: pin.keep, line: [pin.pinner, pin.end], ...(except.length ? { except: except.map((e) => e.san) } : {}) }
          };
        } else {
          rule = { ...repRule, kind, ...(triggers ? { triggers } : {}), ...(share ? { share } : {}) };
          delete rule.n;
        }
        const title = `${ruleIf(rule)} => ${rule.answer}`;
        const merged: BoardSpec = {
          ...repBoard,
          text: [title, rule.why ?? '', rule.share ?? '', `Source: ${source}`].filter(Boolean).join('\n'),
          // With a pin the opponent's move is any move off the line: only your answer is drawn.
          arrows: rule.leaves ? [{ from: a.from, to: a.to, color: 'darkGreen' }] : repBoard.arrows,
          rule
        };
        levelRules[idx[0]] = { ...members[0], board: merged };
        idx.slice(1).forEach((i) => drop.add(i));
      }
      if (drop.size) {
        const keep = levelRules.filter((_, i) => !drop.has(i));
        levelRules.length = 0;
        levelRules.push(...keep);
      }
    }
    // At most 8 boards a card: "Rules of thumb", "Rules of thumb (2)" …
    for (let c = 0; c * MAX_CARD_BOARDS < levelRules.length; c++) {
      const part = levelRules.slice(c * MAX_CARD_BOARDS, (c + 1) * MAX_CARD_BOARDS);
      const cardId = newId();
      const named = (x: (typeof part)[number]) => (x.board.kind === 'plan' && x.board.rule ? `${ruleIf(x.board.rule).slice(3)} => ${x.board.rule.answer}` : x.r ? `!${x.r.trigger.san} => ${x.r.answer.san}` : '');
      part.forEach((x) => ruleNames.set(x.board.id, named(x)));
      cards.push({ id: cardId, kind: 'rules', name: c === 0 ? 'Rules of thumb' : `Rules of thumb (${c + 1})`, info: part.map(named).filter(Boolean).join(', '), boards: part.map((x) => x.board), level: '3a' });
      part.forEach((x) => x.r && threatsFrom.push({ r: x.r, cardId, boardId: x.board.id, rule: true, line: x.line }));
    }
  }

  // The plans' own single-move reactions → "Reactions: first move"; not the
  // ones already drawn as a pair, nor an opponent move a rule of thumb answers.
  const drawn = new Set([...onCards, ...rootPairs.flatMap((p) => p.answers.map((a) => `${keyOf(p.trigger)}>${keyOf(a)}`)), ...draws.flatMap((d) => d.moves.flatMap((m) => answersOf(d).map((a) => `${keyOf(m)}>${keyOf(a)}`)))]);
  const pathKey = (path: Move[]) => path.map((m) => m.san).join(' ');
  const groupPaths = new Set([...outerPaths.map(pathKey), ...groups.flatMap(({ split, g }) => g.moves.map((m) => pathKey([...split.at.path, m.move])))]);
  const picked: Reaction[] = [];
  for (const r of [...reactions].sort((a, b) => b.share - a.share)) {
    if (groupPaths.has(pathKey(r.fullPath))) continue; // a group of a split already (the same move in the same line)
    if (forcingGroupMoves.some((m) => r.fullPath[m.ply] && keyOf(r.fullPath[m.ply]) === keyOf(m))) continue; // inside a forcing line
    if (drawn.has(`${keyOf(r.trigger)}>${keyOf(r.answer)}`)) continue;
    if (ruleBoards.some((x) => x.trigger.san === r.trigger.san)) continue;
    if (picked.some((p) => p.trigger.san === r.trigger.san || keyOf(p.answer) === keyOf(r.answer))) continue;
    picked.push(r);
    if (picked.length >= MAX_REACTIONS) break;
  }
  if (picked.length > 0) {
    const cardId = newId();
    const boards = picked.map((r) => boardOf(r, [`If !${r.trigger.san} => ${r.answer.san}`, r.why ?? '', `Source: ${source}`].filter(Boolean).join('\n')));
    cards.push({ id: cardId, kind: 'firstMove', name: 'Reactions: first move', info: picked.map((r) => `!${r.trigger.san} => ${r.answer.san}`).join(', '), boards });
    picked.forEach((r, k) => threatsFrom.push({ r, cardId, boardId: boards[k].id }));
  }

  // Threats on the Summary (rules first, at most MAX_REACTIONS), linked to
  // their board; only when both arrows start right there (above) and the
  // pair isn't drawn on the Summary already.
  // A rule only when both moves can really be played from the Summary's
  // position with the same pieces as on its board (the Maróczy's !Nd7 =>
  // Bxg7 needs the bishop on d4, not the knight standing there).
  const opp = yourColor === 'w' ? 'b' : 'w';
  const playableHere = (r: Reaction): boolean => {
    try {
      const before = r.fullPath.length ? r.after : null;
      const trigPiece = before?.pieces[r.trigger.to];
      const ansPiece = before?.pieces[r.answer.from];
      if (!trigPiece || !ansPiece || at.state.pieces[r.trigger.from] !== trigPiece) return false;
      const base: GameState = at.state.turn === opp ? at.state : { ...at.state, turn: opp, enPassant: null };
      if (!legalMovesFrom(base, r.trigger.from).includes(r.trigger.to)) return false;
      const next = makeMove(base, r.trigger.from, r.trigger.to, r.trigger.promotion).next;
      return next.pieces[r.answer.from] === ansPiece && legalMovesFrom(next, r.answer.from).includes(r.answer.to);
    } catch {
      return false;
    }
  };
  // A threat only when the opponent's move threatens something where it
  // comes (the position before it on its own board): it takes, gives check,
  // pins, or attacks one of your pieces (a trade offer too) or an undefended
  // pawn (Jonas: "why is Nd2 a threat?").
  const threatHere = (r: Reaction): boolean => {
    const st = (r.fullPath.length > rootLen ? beforeOf(r.fullPath) : null) ?? at.state;
    const base: GameState = st.turn === opp ? st : { ...st, turn: opp, enPassant: null };
    const idea = moveIdea(base, r.trigger, opp);
    return !!idea && /takes|gives check|pins|attacks|offers a trade/.test(idea);
  };
  const pieceRows: string[] = [];
  const rowSeen = new Set<string>();
  let letters = 0;
  for (const { r, cardId, boardId, line } of threatsFrom) {
    const k = `${keyOf(r.trigger)}>${keyOf(r.answer)}`;
    if (!rowSeen.has(k)) pieceRows.push(`${pieceName(r, setup)} | ?${r.answer.san} | !${r.trigger.san}`);
    rowSeen.add(k);
    if (line || letters >= MAX_REACTIONS || drawn.has(k)) continue;
    if (!oppStartsRight(r.trigger) || !yoursStartsRight(r.answer, [])) continue;
    if (!playableHere(r) || !threatHere(r)) continue;
    if (summaryArrows.some((a) => typeof a.notes?.threat === 'string' && keyOf(a) === keyOf(r.trigger))) continue;
    const letter = LETTERS[letters++];
    summaryArrows.push({ from: r.trigger.from, to: r.trigger.to, color: 'purple', notes: { threat: letter, linkCardId: cardId, linkBoardId: boardId } });
    summaryArrows.push({ from: r.answer.from, to: r.answer.to, color: 'purple', notes: { threat: letter } });
  }

  const summaryText = [
    keyMoves.length ? `Key moves: ${keyMoves.join(' ')}` : '',
    keyReactions.length ? `Key reactions: ${keyReactions.join(', ')}` : '',
    rootPlan.problem && groups.length === 0 ? `No plan could be made here: ${rootPlan.problem}` : '',
    ideasLine(planIdeas(at.state, planArrowMoves(at.state, general, yourColor), yourColor)),
    ...[...recaptureWhy.values()].map((t) => `Taking back: ${t}`),
    `Source: ${source}`
  ]
    .filter(Boolean)
    .join('\n');
  const oldSummary = (): CardSpec => ({
    id: newId(),
    kind: 'summary',
    name: 'Summary',
    info: ['Your plan', groups.length ? `${groups.length} opponent choices` : '', letters ? `${letters} threats` : ''].filter(Boolean).join(', '),
    boards: [{ id: newId(), kind: 'plan', path: at.path, final: at.state, text: summaryText, arrows: summaryArrows, circles: [], ...(sheet ? { sheet } : pieceRoutes.length ? { pieceRoutes } : {}) }]
  });
  if (!levels) cards.push(oldSummary());
  else {
    const numbered = (sans: string[], ply0: number) => sans.map((san, i) => `${(ply0 + i) % 2 === 0 ? `${(ply0 + i) / 2 + 1}.` : i === 0 ? `${Math.floor((ply0 + i) / 2) + 1}...` : ''}${san}`).join(' ');
    // Level 1: the moves to the opening's start, played from the standard
    // start, with how often the opponent plays each of its moves there.
    if (setup.length > 0) {
      const std = createGameState(startingPosition(), 'w');
      const line = lineOf(std, setup);
      if (line) {
        const shares: string[] = [];
        let st = std;
        try {
          for (const [i, m] of setup.entries()) {
            if (st.turn !== yourColor) {
              const res = await fetcher(toFen(st.pieces, st.turn, st.castling, st.enPassant)).catch(() => null);
              const total = res?.moves.reduce((t, x) => t + x.games, 0) ?? 0;
              const games = res?.moves.find((x) => bare(x.san) === bare(m.san))?.games ?? 0;
              if (total > 0) shares.push(`${numbered([m.san], i)} ${Math.round((games / total) * 100)}%`);
            }
            st = makeMove(st, m.from, m.to, m.promotion).next;
          }
        } catch {
          shares.length = 0;
        }
        cards.push({
          id: newId(),
          kind: 'moves',
          name: 'The moves',
          level: '1',
          info: `The moves to the opening's start, ${numbered(setup.map((m) => m.san), 0)}`,
          boards: [
            {
              id: newId(),
              kind: 'reactions',
              fromStandard: true,
              path: [],
              start: std,
              line,
              text: [`The moves to the opening's start: ${numbered(setup.map((m) => m.san), 0)}.`, shares.length ? `How often the opponent plays them: ${shares.join(', ')}.` : '', `Source: ${source}`].filter(Boolean).join('\n')
            }
          ]
        });
      }
    }
    // A variation's most played line through its steps (the step whose line
    // covers most of them), for the "In order" drills.
    const drillOf = (f: (typeof rawSheet.families)[number]): { line: LineMove[]; own: string[] } | null => {
      let best: { line: LineMove[]; own: string[]; covered: number; len: number } | null = null;
      for (const st of f.steps) {
        const moves = [...st.path.slice(rootLen), st.answer];
        const line = lineOf(at.state, moves);
        if (!line) continue;
        const own: string[] = [];
        for (let n: LineMove | undefined = line[0]; n; n = n.children[0]) if (n.after.turn !== yourColor) own.push(n.san);
        const covered = f.steps.filter((x) => own.some((o) => bare(o) === bare(x.answer.san))).length;
        if (!best || covered > best.covered || (covered === best.covered && moves.length < best.len)) best = { line, own, covered, len: moves.length };
      }
      return best && { line: best.line, own: best.own };
    };
    // A family's rules in order: "!Nxc6 => bxc6, !e5 => Qe7, g6, Bg7".
    const orderOf = (f: (typeof rawSheet.families)[number]) => f.steps.map((st) => (st.kind === 'if' && st.triggers[0] ? `!${st.triggers[0].san} => ${st.answer.san}` : st.answer.san));
    // Only a Summary card's arrows can link to another card.
    const unlinked = (a: Arrow): Arrow => {
      if (!a.notes || (a.notes.linkCardId === undefined && a.notes.linkBoardId === undefined)) return a;
      const { linkCardId: _c, linkBoardId: _b, ...rest } = a.notes;
      const { notes: _n, ...bare } = a;
      return Object.keys(rest).length ? { ...bare, notes: rest } : bare;
    };
    const isThreatArrow = (a: Arrow) => a.notes?.threat !== undefined || a.notes?.myThreat !== undefined || a.color === 'purple' || a.color === 'teal';
    const darkOf = (f: (typeof rawSheet.families)[number]): ArrowColor | undefined => {
      const d = draws.find((x) => f.decisions.some((dm) => x.moves.some((m) => keyOf(m) === keyOf(dm) && (m as Partial<MapMove>).ply === dm.ply)));
      return d ? drawColor.get(d) : undefined;
    };
    // A variation's setup (levels 2 and 4): one arrow per piece from its
    // square on the opening's start to where it ends up (levelCards.ts).
    type RawFam = (typeof rawSheet.families)[number];
    const setupOf = (f: RawFam) => setupArrows(f.steps.map((st) => st.answer));
    // The move that puts a piece on its square ("Bg7"), for the texts.
    const sanOf = (f: RawFam, a: { to: string }) => [...f.steps].reverse().find((st) => st.answer.to === a.to)?.answer.san ?? a.to;
    // The moves that lead to a variation ("after !c3 or !d3"), unless it is
  // named by its move already (5.Nc3).
  const afterOf = (title: string, label: string) => (label && !/^\d/.test(title) ? `after ${label.replace(/ \/ /g, ' or ')}, ` : '');
  let mainSetup: { from: string; to: string }[] = [];
  // The variations with an In order card of their own on level 2 (played from the split).
  const closeSeconds = new Set<number>();
  // The Summary's duplicates (ghostSummary.ts): the sheet's moves per piece,
  // the level 3a rules of thumb and, as the orange "later" arrows, the most
  // played moves after the end of the main line (explorer; your move in at
  // least 30% of the games, at most 3 of your moves, 100 games or more).
  const ghostsOf = async (line: LineMove[] | null): Promise<BoardGhosts | null> => {
    if (!sheet || mainIdx < 0) return null;
    const others = sheet.families.map((_, i) => i).filter((i) => i !== mainIdx && sheet.families[i].steps.length > 0 && sheet.families[i].share >= OTHER_SHARE);
    const rules: GhostMoveIn[] = [];
    for (const x of levelRules) {
      const b = x.board;
      if (b.kind !== 'plan' || !b.rule) continue;
      const ans = b.arrows.find((a) => b.final.pieces[a.from]?.[0] === yourColor);
      if (!ans) continue;
      const trig = b.rule.triggers?.length ? b.rule.triggers : [b.rule.trigger];
      // A rule board shows the position before the opponent's move: the
      // path to your answer goes through it.
      const path = b.path.slice(rootLen).map((m) => m.san);
      if (b.final.turn !== yourColor && moveForSan(b.final, b.rule.trigger)) path.push(b.rule.trigger);
      rules.push({
        path,
        from: ans.from,
        to: ans.to,
        san: b.rule.answer,
        label: trig.map((t) => `!${t}`).join(', '),
        note: 'Rule of thumb'
      });
    }
    const later: GhostMoveIn[] = [];
    if (line) {
      const sans: string[] = [];
      let st = at.state;
      for (let n: LineMove | undefined = line[0]; n; n = n.children[0]) {
        sans.push(n.san);
        st = n.after;
      }
      let mine = 0;
      for (let ply = 0; ply < 8 && mine < 3; ply++) {
        if (cancelled?.()) break;
        const res = await fetcher(toFen(st.pieces, st.turn, st.castling, st.enPassant)).catch(() => null);
        if (!res || res.games < 100 || res.moves.length === 0) break;
        const top = [...res.moves].sort((a, b) => b.games - a.games)[0];
        const share = top.games / res.games;
        const mv = moveForSan(st, top.san);
        if (!mv) break;
        if (st.turn === yourColor) {
          if (share < 0.3) break;
          mine += 1;
          const piece = st.pieces[mv.from];
          if (piece && piece[1] !== 'P') later.push({ path: [...sans], from: mv.from, to: mv.to, san: top.san, note: `Later: ${Math.round(share * 100)}% of the players` });
        }
        sans.push(top.san);
        // Your capture starts an exchange: what follows is taking back.
        const took = st.turn === yourColor && (!!st.pieces[mv.to] || /x/.test(top.san));
        try {
          st = makeMove(st, mv.from, mv.to, mv.promotion).next;
        } catch {
          break;
        }
        if (took) break;
      }
    }
    // What a red piece does next (Jonas, 2026-12-21: "Bb5 and then !a6: what
    // do I do?"): from where it arrives, along the most played moves, an
    // opponent's move (≥ 10% of the games) that attacks it with a cheaper
    // piece or while it is undefended, and your most played answer there when
    // it moves that piece (red, "!a6"); its own next move whatever comes
    // (orange). At most 10 plies and 2 moves of that piece; 12 arrivals.
    const arrivals: GhostArrival[] = [];
    const wantShares: string[][] = [];
    buildGhosts({ start: at.state, yourColor, sheet, mainIdx, others, rules, later, arrivals, threatens, wantShares });
    const follow = await followUps(arrivals.slice(0, 12));
    // A variation made by an opponent's move outside the families ("6.Nd2"):
    // its games over the games at the opening's start (explorer).
    const shares = new Map<string, number>();
    const fenOf = (st: GameState) => toFen(st.pieces, st.turn, st.castling, st.enPassant);
    const base = await fetcher(fenOf(at.state)).catch(() => null);
    for (const path of wantShares) {
      const id = path.join(' ');
      if (shares.has(id) || cancelled?.()) continue;
      let st: GameState | null = at.state;
      for (const x of path) {
        const step: ReturnType<typeof moveForSan> = st ? moveForSan(st, x) : null;
        try {
          st = st && step ? makeMove(st, step.from, step.to, step.promotion).next : null;
        } catch {
          st = null;
        }
      }
      const res = st ? await fetcher(fenOf(st)).catch(() => null) : null;
      shares.set(id, base && base.games > 0 && res ? Math.min(1, res.games / base.games) : 0);
    }
    return buildGhosts({ start: at.state, yourColor, sheet, mainIdx, others, rules, later, follow, threatens, shares });
  };
  const VALUE: Record<string, number> = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 100 };
  // A direct threat (Jonas, 2026-12-21: red only after one): the opponent's
  // move gives check or makes a new capture that wins material (threatsMade:
  // !Bg5 on the queen, !e5 on the knight, !Qe2 frees exf6; not !Bh4).
  const threatCache = new Map<string, boolean>();
  const threatens = (path: string[], san: string): boolean => {
    const key = `${path.join(' ')}|${san}`;
    const known = threatCache.get(key);
    if (known !== undefined) return known;
    let st: GameState | null = at.state;
    for (const x of path) {
      const step: ReturnType<typeof moveForSan> = st ? moveForSan(st, x) : null;
      try {
        st = st && step ? makeMove(st, step.from, step.to, step.promotion).next : null;
      } catch {
        st = null;
      }
    }
    let out = false;
    const mv = st ? moveForSan(st, san) : null;
    if (st && mv && st.turn !== yourColor) {
      try {
        out = makeMove(st, mv.from, mv.to, mv.promotion).isCheck || threatsMade(st, mv, st.turn).length > 0;
      } catch {
        out = false;
      }
    }
    threatCache.set(key, out);
    return out;
  };
  const followUps = async (arrivals: GhostArrival[]): Promise<GhostMoveIn[]> => {
    const out: GhostMoveIn[] = [];
    const opp = yourColor === 'w' ? 'b' : 'w';
    const fenOf = (st: GameState) => toFen(st.pieces, st.turn, st.castling, st.enPassant);
    const play = (st: GameState, san: string): GameState | null => {
      const mv = moveForSan(st, san);
      if (!mv) return null;
      try {
        return makeMove(st, mv.from, mv.to, mv.promotion).next;
      } catch {
        return null;
      }
    };
    // An opponent's move that attacks the piece on `sq`: with a cheaper
    // piece, or while it is undefended.
    const attacks = (st: GameState, san: string, sq: string): GameState | null => {
      const mine = st.pieces[sq];
      const mv = moveForSan(st, san);
      if (!mine || !mv || mv.to === sq) return null;
      const after = play(st, san);
      if (!after || after.pieces[sq] !== mine || !pseudoMovesFrom(after, mv.to).includes(sq)) return null;
      const cheaper = VALUE[st.pieces[mv.from]?.[1] ?? 'K'] < VALUE[mine[1]];
      return cheaper || !isSquareAttacked(after.pieces, sq, yourColor) ? after : null;
    };
    // Your answer to an attack. A second, other answer to the same move gets
    // the opponent's move where its line left the first one's as context
    // ("!h3 after !Bf4": after O-O Bc5 h3 the knight takes on e5, after
    // !Bf4 g5 Bg3 h5 h3 Black plays h4). Labels in English (Jonas, 2026-12-22).
    const answered: { piece: string; trig: string; to: string; path: string[] }[] = [];
    let piece = ''; // the piece followed (its square on the opening's start)
    let vkey: string | undefined; // its variation
    const oppAt = (i: number) => (i % 2 === 0) === (at.state.turn === opp); // path[i] is the opponent's
    // The opponent's capture after the two lines part (exd5 changes the
    // structure), else their first move there (!Bf4).
    const contextOf = (path: string[], other: string[]): string | undefined => {
      let k = 0;
      while (k < path.length && k < other.length && path[k] === other[k]) k++;
      const theirs = path.slice(0, -1).flatMap((m, i) => (i >= k && oppAt(i) ? [m] : []));
      return [...theirs].reverse().find((m) => m.includes('x')) ?? theirs[0];
    };
    // The label of an answer (`to`: where the piece goes, "=g4" when it stays), null when known.
    const labelFor = (path: string[], trig: string, to: string): string | null => {
      const same = answered.filter((x) => x.piece === piece && x.trig === trig);
      if (same.some((x) => x.to === to)) return null;
      const prev = same.length > 0 ? contextOf(path, same[0].path) : undefined;
      answered.push({ piece, trig, to, path });
      return prev ? `!${trig} after !${prev}` : `!${trig}`;
    };
    const addAnswer = (path: string[], from: string, to: string, san: string, trig: string, share: number) => {
      const label = labelFor(path, trig, to);
      if (label) out.push({ path, from, to, san, provoked: true, label, note: `After !${trig}: ${Math.round(share * 100)}% of the players`, ...(vkey ? { vkey } : {}) });
    };
    // The piece stays where it is: your answer and the pawn moves on the way
    // that keep it, as text (Jonas, 2026-12-22: only where the piece goes,
    // no arrows of other pieces).
    const addStay = (path: string[], sq: string, san: string, trig: string, keep: string[]) => {
      const label = labelFor(path, trig, `=${sq}`);
      // "g5 and h5 keep it, then h4"; without such pawn moves just the answer.
      const list = keep.length > 1 ? `${keep.slice(0, -1).join(', ')} and ${keep[keep.length - 1]}` : keep[0];
      const note = list ? `${list} ${keep.length > 1 ? 'keep' : 'keeps'} it, then ${san}` : `Then ${san}`;
      if (label) out.push({ path, from: sq, to: sq, san, provoked: true, stay: true, label, note, ...(vkey ? { vkey } : {}) });
    };
    // The squares a pawn on `sq` of `color` attacks.
    const pawnHits = (sq: string, color: 'w' | 'b'): string[] => {
      const f = sq.charCodeAt(0);
      const r = Number(sq[1]) + (color === 'w' ? 1 : -1);
      if (r < 1 || r > 8) return [];
      return [f - 1, f + 1].filter((x) => x >= 97 && x <= 104).map((x) => `${String.fromCharCode(x)}${r}`);
    };
    for (const a of arrivals) {
      if (cancelled?.()) break;
      piece = a.origin;
      vkey = a.vkey;
      let st: GameState | null = at.state;
      for (const san of a.path) st = st ? play(st, san) : null;
      if (!st) continue;
      let sq = a.square;
      const sans = [...a.path];
      let moved = 0;
      let attackedBy: string | null = null; // the opponent's move just played attacks the piece
      // Your pawn moves on the way that defend the piece or attack an
      // opponent's piece (g5 on Bf4, h5 for the knight on g4): how you keep it
      // there when an attack on it is not answered by moving it (Jonas,
      // 2026-12-22: "after !Bf4 and !h3, Nxe5 is not possible").
      const support: string[] = [];
      let kept = false;
      for (let ply = 0; ply < 10 && moved < 2 && !kept; ply++) {
        const res = await fetcher(fenOf(st)).catch(() => null);
        if (!res || res.games < 50 || res.moves.length === 0) break;
        const sorted = [...res.moves].sort((x, y) => y.games - x.games);
        if (st.turn === opp) {
          const mine = st.pieces[sq];
          if (!mine) break;
          for (const m of sorted.filter((x) => x.games / res.games >= 0.1)) {
            const after = attacks(st, m.san, sq);
            if (!after) continue;
            const r2 = await fetcher(fenOf(after)).catch(() => null);
            if (!r2 || r2.games < 30) continue;
            const top = [...r2.moves].sort((x, y) => y.games - x.games)[0];
            const ans = top ? moveForSan(after, top.san) : null;
            if (!top || !ans || top.games / r2.games < 0.3) continue;
            // Taking back the piece that took (bxc6 after !Nxc6) is obvious.
            const took = moveForSan(st, m.san);
            if (took && /x/.test(m.san) && ans.to === took.to && ans.from !== sq) continue;
            if (ans.from === sq) addAnswer([...sans, m.san], sq, ans.to, top.san, m.san, top.games / r2.games);
            else if (!kept) {
              // The piece stays: the pawn moves that keep it, then the answer.
              kept = true;
              addStay([...sans, m.san], sq, top.san, m.san, support);
            }
          }
          const top = sorted[0];
          const mv = moveForSan(st, top.san);
          if (!mv || mv.to === sq) break; // they take it
          attackedBy = attacks(st, top.san, sq) ? top.san : null;
          sans.push(top.san);
          st = play(st, top.san);
        } else {
          const top = sorted[0];
          const share = top.games / res.games;
          const mv = moveForSan(st, top.san);
          if (!mv || share < 0.3) break;
          const mover = st.pieces[mv.from];
          if (mover?.[1] === 'P' && mv.from !== sq && support.length < 3) {
            const after = play(st, top.san);
            const hits = pawnHits(mv.to, yourColor);
            if (after && (hits.includes(sq) || hits.some((h) => after.pieces[h]?.[0] === opp))) support.push(top.san);
          }
          if (mv.from === sq) {
            // Right after an attack on it: an answer, else later whatever
            // comes (only from a position of 500 games or more: Rb4 after
            // Rb8 in 293 games is too rare, Jonas, 2026-12-21).
            if (attackedBy) addAnswer([...sans], sq, mv.to, top.san, attackedBy, share);
            else if (res.games >= 500) out.push({ path: [...sans], from: sq, to: mv.to, san: top.san, note: `Later: ${Math.round(share * 100)}% of the players`, ...(vkey ? { vkey } : {}) });
            moved += 1;
          }
          // The piece takes: an exchange follows.
          const took = mv.from === sq && !!st.pieces[mv.to];
          sans.push(top.san);
          st = play(st, top.san);
          if (mv.from === sq) sq = mv.to;
          if (took) break;
        }
        if (!st) break;
      }
    }
    return out;
  };
    if (!v2 && sheet && rawMain && mainIdx >= 0) {
      // Level 2 (Jonas, 2026-12-20): one card, "In order: <variation>": your
      // setup in the most played variation, played move by move, with that
      // variation's steps as its preview (board.sheet, without exceptions:
      // those are level 3a). In Study the Preview button shows the
      // steps and Hint the step of the move to play; no arrows on the start
      // position. Without such a line: the setup board (one arrow per piece).
      const mainFam = sheet.families[mainIdx];
      const pct = Math.round(mainFam.share * 100);
      const several = sheet.families.length > 1;
      mainSetup = setupOf(rawMain);
      const drill = drillOf(rawMain);
      const notes = [...new Set(rawMain.steps.flatMap((st) => (st.note ? [st.note] : [])))];
      // (Per piece stays as data: where each piece goes in this variation.)
      const preview: BoardSheet = {
        ...sheet,
        families: [{ ...mainFam, exceptions: [] }],
        pieces: sheet.pieces
          .map((p) => ({ ...p, moves: p.moves.filter((m) => m.families.includes(mainIdx) && !m.exception).map((m) => ({ ...m, families: [0] })) }))
          .filter((p) => p.moves.length > 0)
      };
      // Level 2 and part of 3a on one board (Jonas, 2026-12-20, option B):
      // "Summary: where your pieces go", duplicates of your pieces on the
      // opening's start (ghostSummary.ts), the first card of level 2.
      const ghosts = await ghostsOf(drill?.line ?? null);
      if (ghosts)
        cards.push({
          id: newId(),
          kind: 'summary',
          name: 'Summary: where your pieces go',
          level: '2',
          info: `Your pieces: green in ${theName(mainFam.title)} (${pct}% of the games), a colour per other variation`,
          boards: [
            {
              id: newId(),
              kind: 'plan',
              path: at.path,
              final: at.state,
              text: [
                `Where your pieces go. Green: in ${several ? `the most played variation, ${theName(mainFam.title)} (${afterOf(mainFam.title, rawMain.label)}${pct}% of the games)` : 'every line'}. Every other variation has its own colour (the legend). A dashed arrow is the opponent's move, the arrow after it where your piece goes. Tap a piece: per colour its first move, the rest in its row; tap that arrow or row for the rest. Tap a colour in the legend for only that variation.`,
                `Source: ${source}`
              ].join('\n'),
              arrows: [],
              circles: [],
              ghosts
            }
          ]
        });
      if (drill)
        cards.push({
          id: newId(),
          kind: 'drill',
          name: several ? `In order: ${mainFam.title}` : 'In order',
          level: '2',
          info: `Your setup move by move${several ? ` in ${theName(mainFam.title)}, ${pct}% of the games` : ''}: ${drill.own.join(' ')}`,
          boards: [
            {
              id: newId(),
              kind: 'reactions',
              path: at.path,
              start: at.state,
              line: drill.line,
              sheet: preview,
              text: [
                `Your setup${several ? ` in the most played variation, ${theName(mainFam.title)} (${afterOf(mainFam.title, rawMain.label)}${pct}% of the games)` : ''}, one move after the other, in its most played line: ${drill.own.join(' ')}.`,
                ...notes.map((t) => `Taking back: ${t}`),
                `Source: ${source}`
              ].join('\n')
            }
          ]
        });
      // Level 2, "Naspelen vanaf de splitsing" (Jonas, 2026-12-25): every
      // other variation with at least 10% of the games gets its own In order
      // card, played from the opening's start (where it splits off) and
      // compared with the most played one (board.compare, levelCards.ts
      // compareLines): your moves that are the same there play themselves,
      // after each other one Study shows where that piece goes in the most
      // played variation and why it goes elsewhere here. A variation counts
      // when at least one of your moves differs and either the opponent's
      // move that starts it doesn't confront you or two or more of your
      // moves differ (one answer to a threat is a reaction: level 3a). A
      // branch inside a variation (an opponent move with 10% of all games
      // whose most played continuation moves two or more of your pieces
      // elsewhere) gets a card of its own. At most MAX_SPLIT_DRILLS cards,
      // the most played first.
      if (drill) {
        type Cand = { name: string; share: number; line: LineMove[]; own: string[]; fi: number; label: string; compare: BoardCompare };
        const cands: Cand[] = [];
        const mainName = mainFam.title;
        const ownOf = (line: LineMove[]) => {
          const own: string[] = [];
          for (let n: LineMove | undefined = line[0]; n; n = n.children[0]) if (n.after.turn !== yourColor) own.push(n.san);
          return own;
        };
        const sansOf = (line: LineMove[]) => {
          const out: string[] = [];
          for (let n: LineMove | undefined = line[0]; n; n = n.children[0]) out.push(n.san);
          return out;
        };
        const seen = new Set<string>([sansOf(drill.line).join(' ')]);
        // The first opponent move of `line` that is a decision of the family
        // (else its first opponent move), with the position before it.
        const startsWith = (line: LineMove[], fam: RawFam | null) => {
          let st = at.state;
          let first: { before: GameState; move: { from: string; to: string } } | null = null;
          for (let n: LineMove | undefined = line[0]; n; n = n.children[0]) {
            if (st.turn !== yourColor) {
              const hit = !fam || fam.decisions.some((d) => d.from === n!.from && d.to === n!.to);
              if (hit) return { before: st, move: { from: n.from, to: n.to } };
              first ??= { before: st, move: { from: n.from, to: n.to } };
            }
            st = n.after;
          }
          return first;
        };
        for (const fi of sheet.families.map((_, i) => i)) {
          const f = sheet.families[fi];
          if (fi === mainIdx || f.steps.length === 0 || f.share < OTHER_SHARE) continue;
          const d = drillOf(rawSheet.families[fi]);
          if (!d) continue;
          const key = sansOf(d.line).join(' ');
          if (seen.has(key)) continue;
          const compare = compareLines(at.state, startPly, drill.line, d.line, yourColor, mainName);
          const diff = differing(compare);
          const trig = startsWith(d.line, rawSheet.families[fi]);
          if (diff === 0 || (diff < 2 && trig && confronting(trig.before, trig.move, yourColor))) continue;
          seen.add(key);
          cands.push({ name: f.title, share: f.share, line: d.line, own: d.own, fi, label: rawSheet.families[fi].label, compare });
        }
        // Branches inside a variation, from the scan's tree.
        const nodeAt = (moves: { from: string; to: string }[]): MapNode | null => {
          let node: MapNode | undefined = at;
          for (const m of moves) {
            node = node?.children.find((c) => c.move.from === m.from && c.move.to === m.to)?.node;
            if (!node) return null;
          }
          return node ?? null;
        };
        const parents = [{ name: mainName, line: drill.line, fi: mainIdx }, ...cands.map((c) => ({ name: c.name, line: c.line, fi: c.fi }))];
        for (const par of parents) {
          const moves: { from: string; to: string; san: string }[] = [];
          for (let n: LineMove | undefined = par.line[0]; n; n = n.children[0]) moves.push({ from: n.from, to: n.to, san: n.san });
          const ownCount = ownOf(par.line).length;
          for (let i = 0; i < moves.length; i++) {
            const node = nodeAt(moves.slice(0, i));
            if (!node || node.mine) continue;
            for (const ch of node.children) {
              if (ch.move.from === moves[i].from && ch.move.to === moves[i].to) continue;
              if (ch.node.weight < OTHER_SHARE) continue;
              // A move that starts another variation with a card: its own
              // branches come from that variation (named after it).
              const childKey = [...moves.slice(0, i).map((m) => m.san), ch.move.san].join(' ');
              if ([...seen].some((k) => k === childKey || k.startsWith(`${childKey} `))) continue;
              // The most played continuation, as many of your moves as the variation has.
              const seq: { from: string; to: string; promotion?: MapMove['promotion'] }[] = [...moves.slice(0, i), ch.move];
              let own = ownOf(par.line.length ? (lineOf(at.state, seq) ?? []) : []).length;
              let cur: MapNode = ch.node;
              while (own < ownCount && cur.children.length) {
                const next = [...cur.children].sort((a, b) => b.node.weight - a.node.weight)[0];
                seq.push(next.move);
                if (cur.mine) own += 1;
                cur = next.node;
              }
              const line = lineOf(at.state, seq);
              if (!line) continue;
              const key = sansOf(line).join(' ');
              if ([...seen].some((k) => k.startsWith(key) || key.startsWith(k))) continue;
              const compare = compareLines(at.state, startPly, drill.line, line, yourColor, mainName);
              if (differing(compare) < 2) continue;
              seen.add(key);
              cands.push({ name: `${par.name}, !${bare(ch.move.san)}`, share: ch.node.weight, line, own: ownOf(line), fi: par.fi, label: `!${bare(ch.move.san)}`, compare });
            }
          }
        }
        cands.sort((a, b) => b.share - a.share);
        for (const c of cands.slice(0, MAX_SPLIT_DRILLS)) {
          if (c.fi !== mainIdx) closeSeconds.add(c.fi);
          const f = sheet.families[c.fi];
          const p2 = Math.round(c.share * 100);
          const differs = c.compare.moves.filter((m) => !m.same);
          const ownSans = c.own;
          const diffText = differs
            .map((m) => {
              const own = ownSans[c.compare.moves.indexOf(m)] ?? '';
              return m.mainMove ? `${own} (not ${m.mainMove.label.replace(/^\d+\.+/, '')})` : own;
            })
            .filter(Boolean);
          const sameSans = c.compare.moves.filter((m) => m.same).map((m) => ownSans[c.compare.moves.indexOf(m)]).filter(Boolean);
          cards.push({
            id: newId(),
            kind: 'drill',
            name: `In order: ${c.name}`,
            level: '2',
            info: `Played from the split, compared with ${theName(mainName)}: ${diffText.join(', ')}`,
            boards: [
              {
                id: newId(),
                kind: 'reactions',
                path: at.path,
                start: at.state,
                line: c.line,
                compare: c.compare,
                sheet: {
                  ...sheet,
                  families: [{ ...f, exceptions: [] }],
                  pieces: sheet.pieces
                    .map((p) => ({ ...p, moves: p.moves.filter((m) => m.families.includes(c.fi) && !m.exception).map((m) => ({ ...m, families: [0] })) }))
                    .filter((p) => p.moves.length > 0)
                },
                text: [
                  `${c.name} (${c.fi !== mainIdx && c.label === rawSheet.families[c.fi].label ? afterOf(c.name, c.label) : `after ${c.label}, `}${p2}% of the games), played from where it splits off from ${theName(mainName)}. ${sameSans.length ? `Your moves that are the same there play themselves (${sameSans.join(', ')}); you` : 'You'} play the ones that differ: ${diffText.join(', ')}. After each, the small board shows where that piece goes in ${theName(mainName)}.`,
                  `Source: ${source}`
                ].join('\n')
              }
            ]
          });
        }
      }
      if (!drill && mainSetup.length > 0) {
        const order = mainSetup.map((a) => sanOf(rawMain, a));
        cards.push({
          id: newId(),
          kind: 'setup',
          name: several ? `Setup: ${mainFam.title}` : 'Setup',
          level: '2',
          info: `Where your pieces go${several ? ` in ${theName(mainFam.title)}, ${pct}% of the games` : ''}: ${order.join(' ')}`,
          boards: [
            {
              id: newId(),
              kind: 'plan',
              path: at.path,
              final: at.state,
              text: [
                `Where your pieces go${several ? ` in the most played variation, ${theName(mainFam.title)} (${afterOf(mainFam.title, rawMain.label)}${pct}% of the games)` : ''}, in the order you play them: ${order.join(', ')}.`,
                ...notes.map((t) => `Taking back: ${t}`),
                `Source: ${source}`
              ].join('\n'),
              arrows: mainSetup.map((a) => ({ from: a.from, to: a.to, color: 'green' as const })),
              circles: []
            }
          ]
        });
      } else if (!drill) cards.push({ ...oldSummary(), level: '2' });
    } else cards.push({ ...oldSummary(), level: '2' });

    // Level 3b: your own threats and when they work (ownThreats.ts).
    if (engineLines && upTo >= LEVEL_RANK[v2 ? '2' : '3b']) {
      onProgress?.('Your threats: asking Stockfish…');
      const threats = await findOwnThreats(result, yourColor, engineLines, DEFAULT_OWN_THREAT_OPTIONS, cancelled, fetcher);
      if (threats.length > 0)
        cards.push({
          id: newId(),
          kind: 'threats',
          name: 'Your threats',
          level: v2 ? '2' : '3b',
          info: threats.map((t) => `${t.san}${t.condition ? ` ${t.condition}` : t.notWhen ? ` (${t.notWhen})` : ''}`).join(', '),
          boards: threats.map((t) => {
            const head = t.works[0];
            return {
              id: newId(),
              kind: 'plan' as const,
              path: head.node.path,
              final: head.node.state,
              text: [ownThreatText(t, (p) => (p.length ? label(p[p.length - 1]) : 'the start')), `Source: ${source} and Stockfish`].join('\n'),
              arrows: [{ from: t.move.from, to: t.move.to, color: 'green' as const }],
              circles: []
            };
          })
        });
    }

    // Level 4: the other variations (at least 10% of the games) with what
    // differs from level 2, and the most played variation's exceptions to a
    // quiet move.
    if (!v2 && sheet && rawMain && mainIdx >= 0 && upTo >= LEVEL_RANK['4']) {
      const mainFam = sheet.families[mainIdx];
      const others = rawSheet.families.map((_, i) => i).filter((i) => i !== mainIdx && rawSheet.families[i].steps.length > 0 && rawSheet.families[i].share >= OTHER_SHARE);
      const quiet = rawMain.exceptions.map((_, ei) => ei).filter((ei) => !confrontingEx.has(ei));
      // One Setup board per other variation, with only the pieces that go
      // somewhere else than in level 2 (Jonas, 2026-12-19).
      const shownOthers: number[] = [];
      const famBoards = others.flatMap((fi): BoardSpec[] => {
        const raw = rawSheet.families[fi];
        const f = sheet.families[fi];
        const arrows = setupOf(raw).filter((a) => !mainSetup.some((m) => m.from === a.from && m.to === a.to));
        if (arrows.length === 0) return [];
        shownOthers.push(fi);
        const diffs = arrows.map((a) => {
          const m = mainSetup.find((x) => x.from === a.from);
          return m ? `${sanOf(raw, a)} instead of ${sanOf(rawMain, m)}` : sanOf(raw, a);
        });
        return [
          {
            id: newId(),
            kind: 'plan',
            path: at.path,
            final: at.state,
            text: [
              `${theName(f.title).replace(/^t/, 'T')} (${afterOf(f.title, raw.label)}${Math.round(f.share * 100)}% of the games): where your pieces go differently from ${theName(mainFam.title)}: ${diffs.join(', ')}.`,
              `In this variation: ${orderOf(raw).join(', ')}.`,
              `Source: ${source}`
            ].join('\n'),
            // The opponent's moves that lead to this variation come first
            // (Study draws them for you, so the board says which variation it
            // is: b1-c3 for 5.Nc3), when their piece stands there at the start.
            // All in dark green, like a rule board: Study shows the
            // opponent's arrows of the first colour at once (in a later
            // colour they would only come after yours).
            arrows: [
              ...raw.decisions.filter((d) => at.state.pieces[d.from] && at.state.pieces[d.from]![0] !== yourColor).map((d) => ({ from: d.from, to: d.to, color: 'darkGreen' as const })),
              ...arrows.map((a) => ({ from: a.from, to: a.to, color: 'darkGreen' as const }))
            ],
            circles: []
          }
        ];
      });
      const sheetShown = famBoards.length > 0;
      if (famBoards.length > 0) {
        if (quiet.length && famBoards[0].kind === 'plan')
          famBoards[0].text = famBoards[0].text.replace(
            /\nSource:/,
            `\nIn ${theName(mainFam.title)}, after a quiet move: ${quiet.map((ei) => `!${rawMain.exceptions[ei].trigger} => ${rawMain.exceptions[ei].answer.san}`).join(', ')}.\nSource:`
          );
        cards.push({
          id: newId(),
          kind: 'sheet',
          name: 'Other variations',
          level: '4',
          info: shownOthers.map((fi) => `${sheet.families[fi].title} ${Math.round(sheet.families[fi].share * 100)}%`).join(', '),
          boards: famBoards
        });
      }
      const drills = others.filter((fi) => !closeSeconds.has(fi)).slice(0, MAX_OTHER_DRILLS).flatMap((fi): BoardSpec[] => {
        const d = drillOf(rawSheet.families[fi]);
        if (!d) return [];
        const f = sheet.families[fi];
        return [
          {
            id: newId(),
            kind: 'reactions',
            path: at.path,
            start: at.state,
            line: d.line,
            text: [`${theName(f.title).replace(/^t/, 'T')} (${Math.round(f.share * 100)}% of the games): your setup one move after the other, in its most played line: ${d.own.join(' ')}.`, `Source: ${source}`].join('\n')
          }
        ];
      });
      if (drills.length > 0)
        cards.push({ id: newId(), kind: 'drill', name: 'In order: other variations', level: '4', info: others.filter((fi) => !closeSeconds.has(fi)).slice(0, MAX_OTHER_DRILLS).map((fi) => sheet.families[fi].title).join(', '), boards: drills });
      // A quiet group's "Reaction: !X" card shows where your pieces go after
      // !X: level 2 does that for the most played variation and the Other
      // variations sheet for the others, so such a card is left out (and the
      // links to it).
      const shownFams = [mainIdx, ...(sheetShown ? shownOthers : [])].map((fi) => rawSheet.families[fi]);
      const covered = (d: (typeof draws)[number]) => shownFams.some((f) => f.decisions.some((dm) => d.moves.some((m) => keyOf(m) === keyOf(dm) && (m as Partial<MapMove>).ply === dm.ply)));
      const gone = new Set(draws.filter((d) => d.link && covered(d) && cards.find((c) => c.id === d.link)?.kind === 'reaction').map((d) => d.link!));
      if (gone.size > 0) {
        for (let i = cards.length - 1; i >= 0; i--) if (gone.has(cards[i].id)) cards.splice(i, 1);
        for (const c of cards) for (const b of c.boards) if (b.kind === 'plan') b.arrows = b.arrows.map((a) => (a.notes?.linkCardId && gone.has(a.notes.linkCardId) ? unlinked(a) : a));
      }
    }
    for (const c of cards) if (!c.level) c.level = LEVEL_OF[c.kind];
    if (v2) {
      // Only levels 1 and 2 of the older set; links to the rest are undone.
      const gone = new Set(cards.filter((c) => !V2_KEEP.has(c.kind)).map((c) => c.id));
      for (let i = cards.length - 1; i >= 0; i--) if (gone.has(cards[i].id)) cards.splice(i, 1);
      for (const c of cards) {
        c.level = c.kind === 'moves' ? '1' : '2';
        for (const b of c.boards) if (b.kind === 'plan') b.arrows = b.arrows.map((a) => (a.notes?.linkCardId && gone.has(a.notes.linkCardId) ? unlinked(a) : a));
      }
    }
    // Over the board budget: drop the last rule boards (the least played
    // lines), never one another card links to.
    const linked = new Set(cards.flatMap((c) => c.boards.flatMap((b) => (b.kind === 'plan' ? b.arrows.map((a) => a.notes?.linkBoardId).filter(Boolean) : []))));
    let total = cards.reduce((n, c) => n + c.boards.length, 0);
    while (total > MAX_LEVEL_BOARDS) {
      const ci = cards.map((c) => c.kind).lastIndexOf('rules');
      if (ci < 0) break;
      const c = cards[ci];
      const last = c.boards[c.boards.length - 1];
      if (linked.has(last.id)) break;
      c.boards.pop();
      total--;
      if (c.boards.length === 0) cards.splice(ci, 1);
      else c.info = c.boards.map((b) => ruleNames.get(b.id) ?? '').filter(Boolean).join(', ');
    }
  }
  let decisions: string[] | undefined;
  if (v2 && upTo >= LEVEL_RANK['3'] && !cancelled?.()) {
    const mv = await mainVariations({
      start: at.state,
      startPly,
      yourColor,
      fetcher,
      engineEval,
      engineLines,
      newId,
      source,
      levels: { three: true, four: upTo >= LEVEL_RANK['4'] },
      onProgress,
      cancelled
    });
    cards.push(...mv.level3, ...mv.level4);
    decisions = mv.decisions;
  }
  if (upTo < LEVEL_RANK['4']) {
    // Only the cards up to `upTo`; links to a card left out are undone.
    const out = new Set(cards.filter((c) => LEVEL_RANK[c.level ?? '4'] > upTo).map((c) => c.id));
    for (let i = cards.length - 1; i >= 0; i--) if (out.has(cards[i].id)) cards.splice(i, 1);
    const drop = (a: Arrow): Arrow => {
      if (!a.notes?.linkCardId || !out.has(a.notes.linkCardId)) return a;
      const { linkCardId: _c, linkBoardId: _b, ...rest } = a.notes;
      const { notes: _n, ...bare } = a;
      return Object.keys(rest).length ? { ...bare, notes: rest } : bare;
    };
    for (const c of cards) for (const b of c.boards) if (b.kind === 'plan') b.arrows = b.arrows.map(drop);
  }
  cards.sort((a, b) => (levels ? LEVEL_RANK[a.level ?? '4'] - LEVEL_RANK[b.level ?? '4'] : 0) || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);

  // The opening summary tables.
  const startSans = [...setup, ...at.path].map((m) => m.san);
  const startCell = startSans.map((san, i) => `${i % 2 === 0 ? `${i / 2 + 1}. ` : ''}${(i % 2 === 0 ? 'w' : 'b') !== yourColor ? '!' : ''}${san}`).join(' ');
  const tables = [`# Start | Moves\nOpening | ${startCell}`];
  if (replyRows.length) tables.push(`# Reply | Moves | Except\n${replyRows.join('\n')}`);
  if (pieceRows.length) tables.push(`# Piece | Move | If\n${pieceRows.join('\n')}`);
  // The tables are no longer stored on the opening (Jonas, 2026-12-19: the
  // Summary at the start of Study is gone); kept for the older set.
  return { cards, openingSummary: levels ? '' : tables.join('\n\n'), ...(decisions ? { decisions } : {}) };
}

// "4." for White's move, "4..." for Black's (ply counted from the standard start).
function moveNumber(ply: number): string {
  return `${Math.floor(ply / 2) + 1}.${ply % 2 === 0 ? '' : '..'}`;
}

// "!exd5 => cxd5 Be7" → "?cxd5 Be7 after !exd5"
function toExcept(r: string): string {
  const [t, m] = r.split(' => ');
  return `?${m ?? '…'} after ${t}`;
}

// Your moves along the main line, and the opponent's alternatives on the way
// with your first answer ("!Bd3 => d5").
function describeLine(line: LineMove[], yourColor: 'w' | 'b'): { own: string[]; variations: string[] } {
  const own: string[] = [];
  const variations: string[] = [];
  const alt = (siblings: LineMove[]) =>
    siblings.slice(1).forEach((s) => {
      if (s.after.turn === yourColor) variations.push(`!${s.san} => ${s.children[0]?.san ?? '…'}`);
    });
  alt(line);
  for (let n: LineMove | undefined = line[0]; n; n = n.children[0]) {
    if (n.after.turn !== yourColor) own.push(n.san);
    alt(n.children);
  }
  return { own, variations };
}

// A description with an "Ideas:" line just above its Source line.
function withIdeas(text: string, ideas: string[]): string {
  const line = ideasLine(ideas);
  if (!line) return text;
  const lines = text.split('\n');
  const at = lines.findIndex((l) => l.startsWith('Source:'));
  if (at < 0) return [...lines, line].join('\n');
  return [...lines.slice(0, at), line, ...lines.slice(at)].join('\n');
}

// Your moves anywhere in a recorded line ("from+to").
function ownKeysIn(line: LineMove[], yourColor: 'w' | 'b'): Set<string> {
  const out = new Set<string>();
  const walk = (list: LineMove[]) =>
    list.forEach((n) => {
      if (n.after.turn !== yourColor) out.add(keyOf(n));
      walk(n.children);
    });
  walk(line);
  return out;
}

// Jonas's piece names: NQ/NK (the knight from the queen- or kingside), BB/BW
// (dark- or light-squared bishop), Q, R, K, P; "later" when the piece has
// moved before.
function pieceName(r: Reaction, setup: Move[]): string {
  const kind = r.after.pieces[r.answer.from]?.[1] ?? 'P';
  const history = [...setup, ...r.fullPath];
  let sq = r.answer.from;
  for (let i = history.length - 1; i >= 0; i--) if (history[i].to === sq) sq = history[i].from;
  const moved = sq !== r.answer.from;
  let code: string = kind;
  if (kind === 'N') code = sq[0] <= 'd' ? 'NQ' : 'NK';
  if (kind === 'B') code = (sq.charCodeAt(0) - 97 + Number(sq[1])) % 2 === 1 ? 'BB' : 'BW';
  return moved && kind !== 'P' ? `${code} later` : code;
}
