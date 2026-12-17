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
// Plain data only (no storage), so it can be tested on its own; the Opening
// map screen turns it into cards.
import { legalMovesFrom, makeMove, type GameState } from './chessEngine';
import type { ExplorerResult } from './lichessExplorer';
import type { LineMove } from './importOpening';
import { groupLine, isForcing, moveLabel, type MapGroup, type MapMove, type MapNode, type MapResult, type MapSplit } from './openingMap';
import { DEFAULT_PLAN_OPTIONS, generatePlan, planDescription, type Move, type PlanReaction } from './planGenerator';
import type { EngineEval } from './ownMove';
import { ideasLine, lineIdeas, moveIdea, planArrowMoves, planIdeas } from './moveIdeas';
import { DEFAULT_RULE_OPTIONS, DEFAULT_STOCKFISH_RULE_OPTIONS, findRulesOfThumb, findStockfishRules, stockfishRuleText } from './rulesOfThumb';
import type { EngineLines } from './planMaker';
import type { Arrow, ArrowColor, BoardRule, Circle, PieceRoute, RuleMark } from './types';
import { toFen } from './chess';
import { findPieceRoutes, type RouteFamily } from './pieceRoutes';
import { moveForSan } from './lichessExplorer';
import type { RuleOfThumb, StockfishRule } from './rulesOfThumb';

const COLORS: ArrowColor[] = ['green', 'orange', 'red', 'blue'];
const DARK: Record<string, ArrowColor> = { green: 'darkGreen', orange: 'darkOrange', red: 'darkRed', blue: 'darkBlue' };
const LETTERS = 'ABCDEFGHIJ';
const MAX_REACTIONS = 6;
// A numbered follow-up on the Summary: your next move in at least this share.
const NEXT_SHARE = 0.5;

export type BoardSpec =
  | { id: string; kind: 'plan'; path: Move[]; final: GameState; text: string; arrows: Arrow[]; circles: Circle[]; rule?: BoardRule; pieceRoutes?: PieceRoute[] }
  | { id: string; kind: 'reactions'; path: Move[]; start: GameState; text: string; line: LineMove[] };

export type CardKind = 'summary' | 'line' | 'rules' | 'firstMove' | 'reaction';

export interface CardSpec {
  id: string;
  kind: CardKind;
  name: string;
  info: string; // one line for the list on screen
  boards: BoardSpec[];
}

export interface BuiltOpening {
  cards: CardSpec[]; // in their order: Summary, Specific lines, Rules of thumb, Reactions: first move, Reaction: !X
  openingSummary: string; // the opening's summary tables
}

interface Reaction extends PlanReaction {
  fullPath: Move[]; // from the opening's start up to and including the trigger
  why?: string; // a rule of thumb: what the move threatens and how often the answer is played
}

const keyOf = (m: { from: string; to: string }) => `${m.from}${m.to}`;
const KIND_ORDER: Record<CardKind, number> = { summary: 0, line: 1, rules: 2, firstMove: 3, reaction: 4 };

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
}): Promise<BuiltOpening> {
  const { result, yourColor, setup, fetcher, source, newId, onProgress, cancelled, engineEval, engineLines } = args;
  const startPly = setup.length;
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
  const groupMoves = [...outer, ...groups.flatMap(({ g }) => g.moves.map((m) => m.move))];

  const cards: CardSpec[] = [];
  const groupReactions: string[] = [];
  const replyRows: string[] = [];
  const reactions: Reaction[] = rootPlan.reactions.map((r) => ({ ...r, fullPath: [...at.path, ...r.path] }));
  const onCards = new Set<string>(); // "trigger>answer" pairs drawn on a group's own card
  // `own`: your moves in that group ("from+to"), for the general plan's later
  // moves drawn after its answer (below).
  // `after`: the scan's node after your answer, for the follow-ups (below).
  const draws: { moves: Move[]; reply?: Move; extra: Move[]; link?: string; family: number; own: Set<string>; after?: MapNode }[] = [];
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

    const line = lines[i];
    if (forcing[i]) {
      // A forcing try: its own recorded line with the variations.
      const { own, variations } = describeLine(line, yourColor);
      link = newId();
      cards.push({
        id: link,
        kind: 'line',
        name: uniqueName(`Specific line: ${label(opp)}`, split),
        info: `Forcing line (captures and checks), ${pct}`,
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
    draws.push({ moves: g.moves.map((m) => m.move), reply, extra, link, family: i, own: groupKeys, after: reply ? g.main.children[0]?.node : undefined });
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
  for (const d of draws) {
    // A move you play anyway is already on the Summary in a light colour.
    if (!d.link && answersOf(d).length === 0) continue;
    let fam = d.family % COLORS.length;
    for (let k = 0; k < COLORS.length && usedFamilies.has(fam); k++) fam = (fam + 1) % COLORS.length;
    usedFamilies.add(fam);
    const dark = DARK[COLORS[fam]];
    routeFamilies.push({ moves: d.moves, color: dark });
    d.moves.filter((m, j) => oppStartsRight(m, d.moves.slice(0, j))).forEach((m, j) => summaryArrows.push({ from: m.from, to: m.to, color: dark, ...(d.link && j === 0 ? { notes: { linkCardId: d.link } } : {}) }));
    answersOf(d).forEach((m) => summaryArrows.push({ from: m.from, to: m.to, color: dark }));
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

  // Rules of thumb → their own card, all of them: with Stockfish an answer
  // about its best wherever the opponent's move comes; without it the answer
  // most players choose wherever it comes (rulesOfThumb.ts).
  interface RuleBoard extends Reaction {
    text: string;
    src?: StockfishRule | RuleOfThumb;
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
    groups.forEach(({ split }, i) => forcing[i] && addShown(split.at.state, lines[i]));
    const found = await findStockfishRules(result.root, yourColor, fetcher, engineLines, DEFAULT_STOCKFISH_RULE_OPTIONS, (t) => onProgress?.(`Rules of thumb: ${t}`), cancelled, (fen) => shownAnswers.get(fen));
    ruleBoards = found.map((r) => ({ trigger: r.trigger, answer: r.answer, path: r.path, after: r.after, share: r.weight, fullPath: r.path, text: stockfishRuleText(r, source), src: r }));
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
  const sqIn = (text: string | null | undefined, verb: string) => text?.match(new RegExp(`${verb} the \\w+ on ([a-h][1-8])`))?.[1];
  const ruleOf = async (r: Reaction, src: StockfishRule | RuleOfThumb, before: GameState): Promise<BoardRule | null> => {
    const trigIdea = moveIdea({ ...before, turn: oppSide }, r.trigger, oppSide);
    const ansIdea = moveIdea(r.after, r.answer, yourColor);
    const strip = (t: string | null) => t?.replace(/^\S+\s/, '');
    const parts = [trigIdea ? `!${r.trigger.san} ${strip(trigIdea)}` : src.reason ? `!${r.trigger.san} ${src.reason}` : '', ansIdea ? `${r.answer.san} ${strip(ansIdea)}` : ''].filter(Boolean);
    const why = parts.length ? `${parts.join('; ')}.` : undefined;
    const marks: RuleMark[] = [];
    const hit = sqIn(trigIdea, 'attacks');
    if (hit) marks.push({ kind: 'threat', from: r.trigger.to, to: hit, label: 'threat' });
    const trigPin = sqIn(trigIdea, 'pins');
    if (trigPin) marks.push({ kind: 'pin', from: r.trigger.to, to: trigPin, label: 'pin' });
    const ansPin = sqIn(ansIdea, 'pins');
    if (ansPin) marks.push({ kind: 'pin', from: r.answer.to, to: ansPin, label: 'pin' });
    // Taking back on the square just taken; an exception when the piece goes
    // where the Summary's routes never send it.
    const takesYours = before.pieces[r.trigger.to]?.[0] === yourColor;
    const routes = pieceRoutes.find((p) => p.square === r.answer.from && at.state.pieces[p.square] === before.pieces[r.answer.from]);
    const kind: BoardRule['kind'] = takesYours && r.answer.to === r.trigger.to ? 'recapture' : routes && !routes.routes.some((x) => x.to === r.answer.to) ? 'exception' : 'step';
    const sf = 'checked' in src ? src : undefined;
    const share = sf ? `Played in ${Math.round(sf.played * 100)}% of the games there` : `Played in ${Math.round((src as RuleOfThumb).answerShare * 100)}% of the games there`;
    let contrast: BoardRule['contrast'];
    if (sf?.notAfter) {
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
  const threatsFrom: { r: Reaction; cardId: string; boardId: string; rule?: boolean }[] = [];
  if (ruleBoards.length > 0) {
    const cardId = newId();
    // In the order they come in the game, so the steps are numbered that way.
    ruleBoards.sort((a, b) => a.fullPath.length - b.fullPath.length);
    const boards = ruleBoards.map((r) => boardOf(r, r.text));
    onProgress?.('Rules of thumb: their reasons and counterexamples…');
    let step = 0;
    for (const [k, r] of ruleBoards.entries()) {
      const b = boards[k];
      if (b.kind !== 'plan' || b.arrows.length !== 2 || !r.src) continue;
      const rule = await ruleOf(r, r.src, b.final);
      if (!rule) continue;
      if (rule.kind === 'step') rule.n = ++step;
      boards[k] = { ...b, rule };
    }
    cards.push({ id: cardId, kind: 'rules', name: 'Rules of thumb', info: ruleBoards.map((r) => `!${r.trigger.san} => ${r.answer.san}`).join(', '), boards });
    ruleBoards.forEach((r, k) => threatsFrom.push({ r, cardId, boardId: boards[k].id, rule: true }));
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
  for (const { r, cardId, boardId, rule } of threatsFrom) {
    const k = `${keyOf(r.trigger)}>${keyOf(r.answer)}`;
    if (!rowSeen.has(k)) pieceRows.push(`${pieceName(r, setup)} | ?${r.answer.san} | !${r.trigger.san}`);
    rowSeen.add(k);
    if (letters >= MAX_REACTIONS || drawn.has(k)) continue;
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
    `Source: ${source}`
  ]
    .filter(Boolean)
    .join('\n');
  cards.push({
    id: newId(),
    kind: 'summary',
    name: 'Summary',
    info: ['Your plan', groups.length ? `${groups.length} opponent choices` : '', letters ? `${letters} threats` : ''].filter(Boolean).join(', '),
    boards: [{ id: newId(), kind: 'plan', path: at.path, final: at.state, text: summaryText, arrows: summaryArrows, circles: [], ...(pieceRoutes.length ? { pieceRoutes } : {}) }]
  });
  cards.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);

  // The opening summary tables.
  const startSans = [...setup, ...at.path].map((m) => m.san);
  const startCell = startSans.map((san, i) => `${i % 2 === 0 ? `${i / 2 + 1}. ` : ''}${(i % 2 === 0 ? 'w' : 'b') !== yourColor ? '!' : ''}${san}`).join(' ');
  const tables = [`# Start | Moves\nOpening | ${startCell}`];
  if (replyRows.length) tables.push(`# Reply | Moves | Except\n${replyRows.join('\n')}`);
  if (pieceRows.length) tables.push(`# Piece | Move | If\n${pieceRows.join('\n')}`);
  return { cards, openingSummary: tables.join('\n\n') };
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
