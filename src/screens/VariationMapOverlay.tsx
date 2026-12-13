// Variations: scans the explorer for the plans of an opening
// (`variationMap.ts`: where your knights, bishops, queen and king go). Each
// ticked plan becomes a Plan board on the plan's position — after the
// opponent move that starts it and the moves everyone plays after it — with
// every move from the start kept on the board, so it is clear where the
// position comes from. Create / Add also draws the plan on each board
// (Generate plan, planMaker.ts, at the Plan panel's depth).
// - New opening → "Variations (Lichess)" (`openVariationMap`): creates the
//   opening with one Plan card "Variations". Nothing is saved until "Create";
//   Cancel leaves no opening behind.
// - Card editor → "Add variations (Lichess)" (`openAddVariations`): your
//   moves are the ones on the card's boards (no "Your moves" chips), only
//   plans that are not on a board yet are listed, each compared with the
//   board it looks most like; returns the new boards for that card.
// Every plan in the list shows its position on a small board.
// Your moves follow the shared rule (ownMove.ts) with Stockfish as referee,
// so they are the moves Generate plan picks too; the database is the shared
// explorer setting (chips at the top).
// A card holds at most MAX_BOARDS (8, chess.ts) boards.
// - By name (several names ticked under "Choose by name", openingNames.ts):
//   one step per name, each scanned from that name's position, one card per
//   name; then a "No …" card (nameDeviations.ts) with every opponent move that
//   leaves the names and the move you play there. The opening starts at the
//   moves the names share.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../components/AppText';
import { Icon } from '../components/Icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { showOverlay, useOverlayBack, alertDialog } from '../overlay';
import { colors, radius, touchTarget, type } from '../theme';
import { MAX_BOARDS, toFen } from '../chess';
import { makeMove, type GameState } from '../chessEngine';
import { ChessBoardView } from '../components/ChessBoard';
import { boardMovesFromStart } from '../boardShare';
import { DB_LABEL, fetchExplorer, getExplorerDb, setExplorerDb, type ExplorerDb } from '../lichessExplorer';
import { closestPlan, DEFAULT_PLAN_OPTIONS, planChanges, positionShare, scanPlans, type Plan, type PlanPiece, type VarMove, type VariationChoice } from '../variationMap';
import { useStockfishEngine } from '../engine/useStockfishEngine';
import { engineEvaluator, type EngineEval } from '../ownMove';
import { HelpButton } from '../components/HelpButton';
import { HELP_VARIATIONS, HELP_YOUR_MOVE } from '../helpContent';
import { makePlanBoard } from '../importOpening';
import { allowScreenOff, keepScreenOn } from '../keepAwake';
import { cloudThenPhone, MAKE_PLAN_OPTIONS, makePlan, planSource, withPlanDescription } from '../planMaker';
import { rememberedPlanDepth } from '../components/PlanPanel';
import { addOpening, deleteOpening, getBoardStyle, saveCard, uid } from '../storage';
import { shareText } from '../boardShare';
import { movesText, shortNames, startFromSans, type NamedLine } from '../openingNames';
import { findDeviations, type Deviation } from '../nameDeviations';
import type { BoardMove, OpeningStartPosition, ReactionBoard } from '../types';

// A plan must come up in at least this share of the games; the list is
// sorted from most to least played.
const MIN_PLAN = 0.02;
// Ticked at the start: the plans in at least 10% of the games (Jonas, 2026-12-08); the rarer ones are listed to tick yourself.
const TICK_PLAN = 0.095; // shown as 10%

type Mode = { kind: 'create'; repertoireId: string; name: string } | { kind: 'add'; existing: ReactionBoard[] };

const PREVIEW = 120;

// Your moves on the card's boards, by position (for the scan's `overrides`):
// at every position on a board where it is your turn, the move you play.
function boardOverrides(boards: ReactionBoard[], start: OpeningStartPosition, yourColor: 'w' | 'b'): Map<string, string> {
  const out = new Map<string, string>();
  for (const b of boards) {
    const moves = boardMovesFromStart(b, 'plan');
    const prefix = start.setupMoves;
    if (moves.length < prefix.length || prefix.some((m, i) => m.from !== moves[i].from || m.to !== moves[i].to)) continue;
    let st: GameState = { pieces: start.pieces, turn: start.turn, castling: start.castling, enPassant: start.enPassant };
    try {
      for (const m of moves.slice(prefix.length)) {
        const r = makeMove(st, m.from, m.to, m.promotion);
        if (st.turn === yourColor) {
          const fen = toFen(st.pieces, st.turn, st.castling, st.enPassant);
          if (!out.has(fen)) out.set(fen, r.san);
        }
        st = r.next;
      }
    } catch {
      // A board that can't be replayed says nothing about your moves.
    }
  }
  return out;
}

const posKey = (st: { pieces: GameState['pieces']; turn: 'w' | 'b'; castling: GameState['castling']; enPassant: string | null }) =>
  toFen(st.pieces, st.turn, st.castling, st.enPassant);

function VariationMapOverlay({
  mode,
  start: baseStart,
  yourColor,
  names,
  close
}: {
  mode: Mode;
  start: OpeningStartPosition;
  yourColor: 'w' | 'b';
  names?: NamedLine[];
  close: (result: string | ReactionBoard[] | null) => void;
}) {
  // By name: one step (and one card) per name, each scanned from its own position.
  const steps = useMemo(() => {
    if (mode.kind !== 'create' || !names || names.length < 2) return null;
    const labels = shortNames(names);
    const list = names.flatMap((line, i) => {
      const s = startFromSans(line.sans);
      return s ? [{ line, start: s, label: labels[i] }] : [];
    });
    return list.length ? list : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [step, setStep] = useState(0);
  const start = steps ? steps[step].start : baseStart;
  const doneCards = useRef<{ name: string; boards: ReactionBoard[] }[]>([]);
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [pieces, setPieces] = useState<PlanPiece[]>([]);
  const [choices, setChoices] = useState<VariationChoice[]>([]);
  const [status, setStatus] = useState<string | null>('Starting…');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [overrides, setOverrides] = useState<Map<string, string>>(() =>
    mode.kind === 'add' ? boardOverrides(mode.existing, start, yourColor) : new Map()
  );
  const [boardStyle, setBoardStyle] = useState(0);
  const [db, setDb] = useState<ExplorerDb>('lichess');
  const cancelled = useRef(false);
  // Stockfish, as referee between your popular moves (ownMove.ts).
  const engine = useStockfishEngine();
  const engineRef = useRef(engine);
  engineRef.current = engine;
  const startState: GameState = { pieces: start.pieces, turn: start.turn, castling: start.castling, enPassant: start.enPassant };
  const startPly = start.setupMoves.length;
  const existing = mode.kind === 'add' ? mode.existing : [];
  const maxNew = MAX_BOARDS - existing.length;

  useEffect(() => {
    if (status) keepScreenOn();
    else allowScreenOff();
  }, [status]);
  useEffect(() => () => allowScreenOff(), []);

  useOverlayBack(() => {
    cancelled.current = true;
    close(null);
  });
  useEffect(() => {
    getBoardStyle().then(setBoardStyle).catch(() => undefined);
  }, []);

  // The position a plan's board shows.
  const planState = (p: Plan): GameState => (p.end > 0 ? p.line[p.end - 1].after : startState);
  // How often that position comes up: the opponent's choices on the way.
  const posShare = positionShare;
  // The card's boards: their number, position and the moves from the
  // opening's start to it (null when the board doesn't start there).
  const boardLines = [...existing]
    .sort((a, b) => a.order - b.order)
    .map((b, i) => {
      const moves = boardMovesFromStart(b, 'plan');
      const pre = start.setupMoves;
      const fromStart = moves.length >= pre.length && pre.every((m, k) => m.from === moves[k].from && m.to === moves[k].to);
      return { no: i + 1, key: posKey(b.back), line: fromStart ? moves.slice(pre.length) : null };
    });
  // Whether one of a plan's lines goes through a board's position.
  const through = (p: Plan, b: (typeof boardLines)[number]) =>
    posKey(planState(p)) === b.key ||
    (b.line !== null && p.lines.some((l) => b.line!.length <= l.length && b.line!.every((m, k) => l[k].from === m.from && l[k].to === m.to)));
  // A board's own plan is the most played plan that goes through its
  // position; another plan through it continues from that board.
  function mapBoards(list: Plan[]): { own: Map<Plan, number>; parent: Map<Plan, number>; ownOf: Map<number, Plan> } {
    const own = new Map<Plan, number>();
    const ownOf = new Map<number, Plan>();
    for (const b of boardLines) {
      const best = list.filter((p) => through(p, b)).sort((x, y) => y.share - x.share)[0];
      if (best && !own.has(best)) {
        own.set(best, b.no);
        ownOf.set(b.no, best);
      }
    }
    const parent = new Map<Plan, number>();
    for (const p of list) {
      if (own.has(p)) continue;
      const deepest = boardLines.filter((b) => ownOf.has(b.no) && through(p, b)).sort((x, y) => (y.line?.length ?? 0) - (x.line?.length ?? 0))[0];
      if (deepest) parent.set(p, deepest.no);
    }
    return { own, parent, ownOf };
  }

  // The referee once Stockfish has started (at most 20 s); without it the
  // database alone decides.
  async function waitForEngine(): Promise<EngineEval | undefined> {
    for (let t = 0; t < 80 && !engineRef.current.ready; t++) {
      if (cancelled.current) return undefined;
      setStatus('Starting Stockfish…');
      await new Promise((r) => setTimeout(r, 250));
    }
    if (!engineRef.current.ready) return undefined;
    return engineEvaluator(
      (f, turn, o) => engineRef.current.analyzeOnce(f, turn, o),
      () => setStatus('Stockfish compares your most played moves…')
    );
  }

  async function scan(over: Map<string, string>, chosenDb?: ExplorerDb) {
    setStatus('Starting…');
    setPlans(null);
    try {
      const d = chosenDb ?? (await getExplorerDb());
      setDb(d);
      const referee = await waitForEngine();
      if (cancelled.current) return;
      const opts = { ...DEFAULT_PLAN_OPTIONS, minPlan: MIN_PLAN, minWeight: Math.min(DEFAULT_PLAN_OPTIONS.minWeight, MIN_PLAN), maxRequests: 800 };
      const r = await scanPlans(startState, yourColor, start.setupMoves, (f) => fetchExplorer(f, d), over, opts, setStatus, () => cancelled.current, referee);
      if (cancelled.current) return;
      const sorted = [...r.plans].sort((a, b) => posShare(b) - posShare(a));
      setPlans(sorted);
      setPieces(r.pieces);
      setChoices(r.choices);
      const own = mapBoards(sorted).own;
      const free = sorted.map((p, i) => (own.has(p) ? -1 : i)).filter((i) => i >= 0);
      const common = free.filter((i) => posShare(sorted[i]) >= TICK_PLAN);
      setSelected(new Set((common.length ? common : free.slice(0, 1)).slice(0, maxNew)));
    } catch (e) {
      await alertDialog(e instanceof Error ? e.message : String(e));
      close(null);
      return;
    }
    setStatus(null);
  }

  useEffect(() => {
    void scan(overrides);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // By name: the next name's scan, from its own position.
  useEffect(() => {
    if (step > 0) void scan(new Map());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  function chooseDb(d: ExplorerDb) {
    if (d === db || status) return;
    void setExplorerDb(d);
    void scan(overrides, d);
  }

  function choose(c: VariationChoice, san: string) {
    const next = new Map(overrides);
    next.set(c.fen, san);
    setOverrides(next);
    void scan(next);
  }

  // "5.Nxc6 bxc6 6.e5" (or "5...Nf6 6.Nc3" when the line starts with Black),
  // counted from `from` moves into the line.
  function formatMoves(moves: VarMove[], from = 0, to = moves.length): string {
    return moves
      .slice(from, to)
      .map((m, k) => {
        const ply = startPly + from + k;
        const n = Math.floor(ply / 2) + 1;
        if (ply % 2 === 0) return `${n}.${m.san}`;
        return k === 0 ? `${n}...${m.san}` : m.san;
      })
      .join(' ');
  }
  const moveName = (moves: VarMove[], i: number) => formatMoves(moves, i, i + 1);
  const title = (p: Plan, i: number) => (mode.kind === 'add' ? p.name ?? 'Variation' : `Plan ${i + 1}${p.name ? `: ${p.name}` : ''}`);
  // Add: the plans on the card's boards, with their board numbers.
  const boards = mapBoards(plans ?? []);
  const alreadyOn = (p: Plan) => boards.own.get(p);
  const boardPlans = [...boards.own].map(([p, no]) => ({ p, no }));
  // What a plan has different from another: in Add from the board it
  // continues from (else the most similar board), in Create from the most
  // similar earlier plan.
  const changes = (p: Plan, base: Plan, label: string) => planChanges(pieces, p, base, label, startPly, DEFAULT_PLAN_OPTIONS.planMoves);
  function difference(p: Plan, earlier: { p: Plan; label: string }[]): { label: string; diff: string[]; continues: boolean } | null {
    const parentNo = mode.kind === 'add' ? boards.parent.get(p) : undefined;
    if (parentNo !== undefined) {
      const base = boards.ownOf.get(parentNo)!;
      const label = `board ${parentNo}`;
      return { label, diff: changes(p, base, label), continues: true };
    }
    const pool = mode.kind === 'add' && boardPlans.length ? boardPlans.map((x) => ({ p: x.p, label: `board ${x.no}` })) : earlier;
    if (pool.length === 0) return null;
    const best = pool[closestPlan(pieces, p, pool.map((x) => x.p))];
    return { label: best.label, diff: changes(p, best.p, best.label), continues: false };
  }
  const alsoText = (p: Plan) => (p.alsoAfter.length ? `Also after ${p.alsoAfter.map((a) => moveName(a.moves, a.at)).join(', ')}` : '');
  const afterText = (p: Plan) => (p.end > 0 ? `After ${formatMoves(p.line, 0, p.end)}` : 'The start position');

  // The moves from the standard start to the plan's position.
  function history(moves: VarMove[]): BoardMove[] {
    return [
      ...start.setupMoves.map((m) => ({ ...m, piecesAfter: { ...m.piecesAfter }, castlingAfter: { ...m.castlingAfter }, arrowsAfter: [], circlesAfter: [] })),
      ...moves.map((m) => ({
        from: m.from,
        to: m.to,
        promotion: m.promotion,
        piecesAfter: { ...m.after.pieces },
        turnAfter: m.after.turn,
        castlingAfter: { ...m.after.castling },
        enPassantAfter: m.after.enPassant,
        arrowsAfter: [],
        circlesAfter: []
      }))
    ];
  }

  function toggle(i: number) {
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(i)) n.delete(i);
      else if (n.size < maxNew) n.add(i);
      return n;
    });
  }

  // The boards, each with its plan drawn (Generate plan); null when cancelled.
  async function makeBoards(picked: { p: Plan; i: number }[], firstOrder: number): Promise<ReactionBoard[] | null> {
    const depth = await rememberedPlanDepth();
    const out: ReactionBoard[] = [];
    for (let k = 0; k < picked.length; k++) {
      if (cancelled.current) return null;
      const { p, i } = picked[k];
      const d = difference(p, picked.slice(0, k).map((e) => ({ p: e.p, label: `plan ${e.i + 1}` })));
      const text = [
        title(p, i),
        `${afterText(p)}.`,
        d?.continues ? `Continues from ${d.label}.` : '',
        d && d.diff.length ? `Your plan here, different from ${d.label}:\n${d.diff.join('\n')}` : '',
        alsoText(p) ? `${alsoText(p)}.` : '',
        `About ${shareText(posShare(p))} of the games from ${steps ? "this name's position" : "the opening's start position"}. Source: Lichess explorer (${DB_LABEL[db]})`
      ]
        .filter(Boolean)
        .join('\n');
      const moves = p.line.slice(0, p.end);
      const label = `Plan for board ${k + 1} of ${picked.length}`;
      setStatus(`${label}…`);
      let arrows: ReactionBoard['back']['arrows'] = [];
      let boardText = text;
      try {
        const res = await makePlan(
          planState(p),
          yourColor,
          (f) => fetchExplorer(f, db),
          { ...MAKE_PLAN_OPTIONS, depth },
          (s) => setStatus(`${label}: ${s}`),
          cloudThenPhone(
            () => (engineRef.current.ready ? engineRef.current.analyzeOnce : null),
            () => setStatus(`${label}: Stockfish on your phone…`)
          ),
          () => cancelled.current
        );
        if (cancelled.current) return null;
        if (!res.problem) {
          arrows = res.arrows;
          boardText = withPlanDescription(text, res, planSource(DB_LABEL[db], res));
        } else {
          boardText = `${text}\nNo plan drawn: ${res.problem}`;
        }
      } catch (e) {
        boardText = `${text}\nNo plan drawn: ${e instanceof Error ? e.message : String(e)}`;
      }
      out.push(makePlanBoard(firstOrder + k, history(moves), planState(p), boardText, arrows));
    }
    return out;
  }

  // "No Maróczy Bind" when every name ends in the same level, else "Leaves your variations".
  const devTitle = (() => {
    if (!steps) return '';
    const last = steps.map((s) => s.line.levels[s.line.levels.length - 1]);
    return last.every((l) => l === last[0]) ? `No ${last[0]}` : 'Leaves your variations';
  })();
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  function deviationBoard(d: Deviation, order: number): ReactionBoard {
    const why = d.answer.why === 'engine' ? "Stockfish's choice" : d.answer.why === 'score' ? 'scores best' : 'most played';
    const text = [
      `${devTitle} after ${movesText(d.sans, baseStart.setupMoves.length)}.`,
      `Play ${movesText([d.answer.san], d.moves.length)} (${why}, ${pct(d.answer.share)} of the games).`,
      d.transposes ? `It can still become ${d.transposes.name} after ${movesText(d.transposes.via, d.moves.length)} (${pct(d.transposes.share)}).` : '',
      `About ${shareText(d.share)} of the games from the opening's start position. Source: Lichess explorer (${DB_LABEL[db]})`
    ]
      .filter(Boolean)
      .join('\n');
    return makePlanBoard(order, d.moves, d.state, text, [{ from: d.answer.from, to: d.answer.to, color: 'green' }]);
  }

  // By name: this name's card, then the next name, or (after the last) the
  // "No …" card and the opening with all its cards.
  async function finishStep(picked: { p: Plan; i: number }[]) {
    if (!steps || mode.kind !== 'create') return;
    const made = picked.length ? await makeBoards(picked, 0) : [];
    setStatus(null);
    if (!made) return;
    if (made.length) doneCards.current.push({ name: steps[step].label, boards: made });
    if (step + 1 < steps.length) {
      setPlans(null);
      setSelected(new Set());
      setChoices([]);
      setOverrides(new Map());
      setStep(step + 1);
      return;
    }
    setStatus('Looking for the moves that leave your variations…');
    const referee = await waitForEngine();
    const devs = await findDeviations(
      baseStart,
      steps.map((s) => ({ line: s.line, label: s.label })),
      yourColor,
      (f) => fetchExplorer(f, db),
      referee,
      setStatus,
      () => cancelled.current
    );
    if (cancelled.current) return;
    const cards = [...doneCards.current];
    if (devs.length) cards.push({ name: devTitle, boards: devs.map((d, k) => deviationBoard(d, k)) });
    if (cards.length === 0) {
      setStatus(null);
      await alertDialog('Nothing to create: no boards were ticked and no opponent move leaves your variations.');
      return;
    }
    const opening = await addOpening(mode.repertoireId, mode.name, baseStart.setupMoves.length > 0 ? baseStart : undefined);
    try {
      for (let k = 0; k < cards.length; k++) {
        await saveCard({ id: uid(), openingId: opening.id, order: k, name: cards[k].name, mode: 'plan', boards: cards[k].boards, fastRevision: true });
      }
      close(opening.id);
    } catch (e) {
      await deleteOpening(opening.id);
      setStatus(null);
      await alertDialog(`Nothing was created: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function finish() {
    if (!plans) return;
    const picked = plans.map((p, i) => ({ p, i })).filter(({ i }) => selected.has(i)).slice(0, maxNew);
    if (steps) {
      await finishStep(picked);
      return;
    }
    if (picked.length === 0) return;
    const made = await makeBoards(picked, mode.kind === 'add' ? existing.length : 0);
    setStatus(null);
    if (!made) return;
    if (mode.kind === 'add') {
      close(made);
      return;
    }
    const opening = await addOpening(mode.repertoireId, mode.name, start.setupMoves.length > 0 ? start : undefined);
    try {
      await saveCard({ id: uid(), openingId: opening.id, order: 0, name: 'Variations', mode: 'plan', boards: made, fastRevision: true });
      close(opening.id);
    } catch (e) {
      await deleteOpening(opening.id);
      await alertDialog(`Nothing was created: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const count = selected.size;
  const ready = !!plans && !status;
  const heading = mode.kind === 'add' ? 'Add variations' : `Variations: ${mode.name}`;
  const lastStep = !steps || step === steps.length - 1;
  const boardsText = `${count} board${count === 1 ? '' : 's'}`;
  const buttonText = steps
    ? lastStep
      ? count > 0
        ? `Create (+ ${boardsText})`
        : 'Skip this name and create'
      : count > 0
        ? `Next name (${boardsText})`
        : 'Skip this name'
    : mode.kind === 'add'
      ? `Add ${boardsText}`
      : `Create card with ${boardsText}`;
  return (
    <SafeAreaView style={styles.overlay}>
      <View style={styles.header}>
        <Pressable
          onPress={() => {
            cancelled.current = true;
            close(null);
          }}
          style={styles.headerBtn}
        >
          <Text style={styles.cancel}>Cancel</Text>
        </Pressable>
        <Text style={styles.title} numberOfLines={1}>
          {heading}
        </Text>
        <HelpButton topics={[HELP_VARIATIONS, HELP_YOUR_MOVE]} />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        {steps && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{`Name ${step + 1} of ${steps.length}: ${steps[step].label}`}</Text>
            <Text style={styles.hint}>{`From ${movesText(steps[step].line.sans)}. One card per name; at the end also a card "${devTitle}" with the opponent moves that leave your names and what you play there.`}</Text>
          </View>
        )}
        <Text style={styles.intro}>
          Each ticked plan becomes a board on the position where it starts, with all moves from the start of the opening, and its plan is drawn on it right away (Generate plan; this takes a while per board).
        </Text>
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Database</Text>
          <View style={styles.chips}>
            {(['lichess', 'masters'] as ExplorerDb[]).map((d) => (
              <Pressable
                key={d}
                onPress={() => chooseDb(d)}
                disabled={!!status}
                style={[styles.chip, db === d && styles.chipOn, !!status && db !== d && styles.disabled]}
                accessibilityRole="radio"
                accessibilityState={{ selected: db === d }}
              >
                <Text style={[styles.chipText, db === d && styles.chipTextOn]}>{DB_LABEL[d]}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.hint}>The same database as the Explorer panel and Generate plan.</Text>
        </View>
        {status && (
          <View style={styles.statusRow}>
            <ActivityIndicator size="small" color={colors.textSecondary} />
            <Text style={styles.status}>{status}</Text>
          </View>
        )}
        {ready && (
          <>
            {mode.kind === 'create' && choices.length > 0 && (
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Your moves</Text>
                {choices.map((c) => (
                  <View key={c.fen} style={styles.choice}>
                    <Text style={styles.choiceText}>{`${c.path.length ? `After ${formatMoves(c.path)}` : 'At the start'} you play ${c.played}. Also played:`}</Text>
                    <View style={styles.chips}>
                      {c.alternatives.map((a) => (
                        <Pressable key={a.san} onPress={() => choose(c, a.san)} style={styles.chip}>
                          <Text style={styles.chipText}>{`${a.san} ${Math.round(a.share * 100)}%`}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>
                ))}
              </View>
            )}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>{`Plans, most played first (${count} of at most ${maxNew} new board${maxNew === 1 ? '' : 's'})`}</Text>
              {plans!.length === 0 && <Text style={styles.status}>The explorer has too few games from this position.</Text>}
              {mode.kind === 'add' && boardPlans.length > 0 && (
                <Text style={styles.rowInfo}>{`${boardPlans.length} plan${boardPlans.length === 1 ? ' is' : 's are'} already on your boards.`}</Text>
              )}
              {mode.kind === 'add' && plans!.length > 0 && boardPlans.length === plans!.length && (
                <Text style={styles.status}>No other plans that come up in at least 2% of the games.</Text>
              )}
              {plans!.map((p, i) => {
                if (mode.kind === 'add' && alreadyOn(p) !== undefined) return null;
                const on = selected.has(i);
                const blocked = !on && count >= maxNew;
                const d = difference(p, plans!.slice(0, i).map((q, j) => ({ p: q, label: `plan ${j + 1}` })));
                const st = planState(p);
                return (
                  <Pressable key={i} onPress={() => toggle(i)} disabled={blocked} style={[styles.row, blocked && styles.disabled]} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled: blocked }}>
                    <View style={[styles.box, on && styles.boxOn]}>{on && <Icon name="check" size={18} color={colors.onPrimary} />}</View>
                    <View style={styles.rowBody}>
                      <Text style={styles.rowTitle}>{`${title(p, i)} · ${shareText(posShare(p))} of games`}</Text>
                      <View style={styles.rowSplit}>
                        <ChessBoardView board={{ pieces: st.pieces, style: boardStyle, arrows: [], circles: [] }} size={PREVIEW} flipped={yourColor === 'b'} />
                        <View style={styles.rowText}>
                          <Text style={styles.rowLine}>{afterText(p)}</Text>
                          {d?.continues && <Text style={styles.rowPieces}>{`Continues from ${d.label}`}</Text>}
                          {d && d.diff.length > 0 && <Text style={styles.rowInfo}>{`Your plan here, different from ${d.label}:`}</Text>}
                          {d?.diff.map((x) => (
                            <Text key={x} style={styles.rowInfo}>
                              {x}
                            </Text>
                          ))}
                          {!!alsoText(p) && <Text style={styles.rowInfo}>{alsoText(p)}</Text>}
                        </View>
                      </View>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </>
        )}
      </ScrollView>
      {engine.element}
      <View style={styles.bottom}>
        <Pressable
          onPress={finish}
          disabled={!ready || (!steps && count === 0)}
          style={[styles.createBtn, (!ready || (!steps && count === 0)) && styles.disabled]}
        >
          <Text style={styles.createText}>{buttonText}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

// `names`: two or more names chosen together (one card per name, see above).
export function openVariationMap(
  repertoireId: string,
  name: string,
  start: OpeningStartPosition,
  yourColor: 'w' | 'b',
  names: NamedLine[] = []
): Promise<string | null> {
  return showOverlay<string | ReactionBoard[] | null>(
    (close) => <VariationMapOverlay mode={{ kind: 'create', repertoireId, name }} start={start} yourColor={yourColor} names={names} close={close} />,
    { animation: 'none' }
  ) as Promise<string | null>;
}

// From the card editor: the new boards (orders after the existing ones), or null.
export function openAddVariations(existing: ReactionBoard[], start: OpeningStartPosition, yourColor: 'w' | 'b'): Promise<ReactionBoard[] | null> {
  return showOverlay<string | ReactionBoard[] | null>(
    (close) => <VariationMapOverlay mode={{ kind: 'add', existing }} start={start} yourColor={yourColor} close={close} />,
    { animation: 'none' }
  ) as Promise<ReactionBoard[] | null>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.border },
  headerBtn: { minHeight: touchTarget, justifyContent: 'center', paddingHorizontal: 8 },
  cancel: { color: colors.textSecondary, fontSize: 16 },
  title: { flex: 1, color: colors.textPrimary, ...type.h2 },
  content: { padding: 16, gap: 14 },
  intro: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  status: { flex: 1, color: colors.textSecondary, fontSize: 14 },
  section: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 6 },
  sectionTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', marginBottom: 4 },
  hint: { color: colors.textSecondary, fontSize: 12.5, marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, minHeight: touchTarget, paddingVertical: 8 },
  box: { width: 24, height: 24, marginTop: 2, borderRadius: radius.xs, borderWidth: 2, borderColor: colors.textSecondary, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  rowBody: { flex: 1, gap: 6 },
  rowSplit: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  rowPieces: { color: colors.textPrimary, fontSize: 13, lineHeight: 19 },
  rowInfo: { color: colors.textSecondary, fontSize: 13, lineHeight: 18 },
  rowLine: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
  choice: { gap: 6, marginBottom: 6 },
  choiceText: { color: colors.textPrimary, fontSize: 14, lineHeight: 20 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: touchTarget - 8, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, justifyContent: 'center' },
  chipOn: { backgroundColor: colors.cream, borderColor: colors.cream },
  chipText: { color: colors.textPrimary, fontSize: 14, fontWeight: '600' },
  chipTextOn: { color: colors.onCream, fontWeight: '700' },
  bottom: { padding: 12, borderTopWidth: 1, borderTopColor: colors.border },
  createBtn: { minHeight: touchTarget, borderRadius: radius.pill, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  createText: { color: colors.onPrimary, fontSize: 15, fontWeight: '700' },
  disabled: { opacity: 0.4 }
});
