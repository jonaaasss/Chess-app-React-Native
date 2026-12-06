// A generated opening as a Lichess study PGN (docs/IMPORT_REGELS.md, "Lichess
// PGN"): one game (chapter) per board, its moves from the standard start, the
// board's text as a comment with the arrows as [%cal …] and the circles as
// [%csl …]. Lichess has four arrow colours, so:
// - the board's own game: light and dark arrows by colour family (green G,
//   orange Y, red R, blue B; whose move an arrow is shows from the piece on
//   its start square, as in the app); a Reactions board adds its recorded line
//   with its variations;
// - every threat and the board's hidden reactions (Generate plan's
//   `belongsTo` pairs) get a game of their own on the same position: the
//   opponent's move red, your answer green (the plan move a reaction belongs
//   to orange), with the rule in words.
// checkPgn replays every game, variations included, through the app's rules.
import { legalMovesFrom, makeMove, type GameState } from '../../src/chessEngine';
import { moveForSan } from '../../src/lichessExplorer';
import { playLine } from '../../src/openingNames';
import type { Circle } from '../../src/types';
import type { GenArrow, GenBoard, GenOpening } from './spec';

const LETTER: Record<string, string> = {
  green: 'G',
  darkGreen: 'G',
  orange: 'Y',
  darkOrange: 'Y',
  red: 'R',
  darkRed: 'R',
  blue: 'B',
  darkBlue: 'B'
};
const LIGHT = ['green', 'orange', 'red', 'blue'];
const tagOf = (t: unknown, mine: unknown) => (typeof t === 'string' ? t : typeof mine === 'string' ? `★${mine}` : null);
const threatOf = (a: GenArrow) => tagOf(a.notes?.threat, a.notes?.myThreat);
const circleThreat = (c: Circle) => tagOf(c.threat, c.myThreat);

// "1.e4 c5 2.Nf3" / "5...Bg7 6.Be3": SAN moves numbered from a ply.
function numbered(sans: string[], startPly: number): string {
  return sans
    .map((s, i) => {
      const ply = startPly + i;
      const n = Math.floor(ply / 2) + 1;
      if (ply % 2 === 0) return `${n}. ${s}`;
      return i === 0 ? `${n}... ${s}` : s;
    })
    .join(' ');
}

const comment = (parts: string[]) => {
  const text = parts.filter(Boolean).join(' ').replace(/[{}]/g, (c) => (c === '{' ? '(' : ')'));
  return text ? `{ ${text} }` : '';
};
const cal = (arrows: { from: string; to: string; letter: string }[]) => {
  const seen = new Set<string>();
  const out = arrows.filter((a) => a.from !== a.to && !seen.has(a.from + a.to) && seen.add(a.from + a.to)).map((a) => `${a.letter}${a.from}${a.to}`);
  return out.length ? `[%cal ${out.join(',')}]` : '';
};
const csl = (circles: { square: string; letter: string }[]) => (circles.length ? `[%csl ${circles.map((c) => `${c.letter}${c.square}`).join(',')}]` : '');

// "Ng4", "Qxg4", "O-O": an arrow as a move, read from the board (or from the
// piece that an earlier arrow of the story brings to its start square).
function moveName(st: GameState, a: GenArrow, story: GenArrow[]): string {
  let piece = st.pieces[a.from];
  if (!piece) piece = story.map((x) => (x.to === a.from ? st.pieces[x.from] : undefined)).find(Boolean);
  if (!piece) return `${a.from}-${a.to}`;
  const kind = piece[1];
  if (kind === 'K' && Math.abs(a.from.charCodeAt(0) - a.to.charCodeAt(0)) === 2) return a.to[0] === 'g' ? 'O-O' : 'O-O-O';
  const target = st.pieces[a.to];
  const takes = target && target[0] !== piece[0];
  if (kind === 'P') return takes ? `${a.from[0]}x${a.to}` : a.to;
  return `${kind}${takes ? 'x' : ''}${a.to}`;
}

// A story's moves as SAN when they can be played one after the other on the
// board (each by the side whose piece stands on its start square), so a
// capture that only becomes one after the opponent's move is named right
// (!Nxd4, then Bxd4); null when one can't.
function playedNames(st: GameState, story: GenArrow[]): string[] | null {
  let cur = st;
  const out: string[] = [];
  for (const a of story) {
    const side = cur.pieces[a.from]?.[0] as 'w' | 'b' | undefined;
    if (!side) return null;
    const at = { ...cur, turn: side };
    if (!legalMovesFrom(at, a.from).includes(a.to)) return null;
    const r = makeMove(at, a.from, a.to);
    out.push(r.san.replace(/[+#]$/, ''));
    cur = r.next;
  }
  return out;
}

// The recorded line of a Reactions board ("Bg7 Be3 (Nf6 Nc3) O-O") as
// numbered PGN, variations kept.
function linePgn(start: GameState, startPly: number, line: string): string {
  const tokens = line.replace(/\(/g, ' ( ').replace(/\)/g, ' ) ').split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let st = start;
  let ply = startPly;
  let before: { st: GameState; ply: number } | null = null as { st: GameState; ply: number } | null;
  let needNumber = true;
  const stack: { st: GameState; ply: number; before: { st: GameState; ply: number } | null }[] = [];
  for (const t of tokens) {
    if (t === '(') {
      stack.push({ st, ply, before });
      if (before) ({ st, ply } = before);
      before = null;
      out.push('(');
      needNumber = true;
      continue;
    }
    if (t === ')') {
      const top = stack.pop();
      if (top) ({ st, ply, before } = top);
      out.push(')');
      needNumber = true;
      continue;
    }
    const mv = moveForSan(st, t);
    if (!mv) throw new Error(`line move ${t} is not legal`);
    const r = makeMove(st, mv.from, mv.to, mv.promotion);
    const n = Math.floor(ply / 2) + 1;
    out.push(ply % 2 === 0 ? `${n}. ${r.san}` : needNumber ? `${n}... ${r.san}` : r.san);
    needNumber = false;
    before = { st, ply };
    st = r.next;
    ply += 1;
  }
  return out.join(' ').replace(/\( /g, '(').replace(/ \)/g, ')');
}

interface Game {
  event: string;
  moves: string[]; // SAN from the standard start
  note: string; // comment at the board's position
  line?: string; // numbered PGN after the comment
}

function boardGames(o: GenOpening, cardName: string, b: GenBoard, label: string): Game[] {
  const p = playLine(b.moves);
  if (!p) throw new Error(`${label}: moves don't play: ${b.moves.join(' ')}`);
  const st = p.states[p.states.length - 1];
  const games: Game[] = [];
  const plain = b.arrows.filter((a) => !threatOf(a) && !a.belongsTo);
  const main: Game = {
    event: `${o.title}: ${label}`,
    moves: p.sans,
    note: comment([
      b.text,
      cal(plain.map((a) => ({ from: a.from, to: a.to, letter: LETTER[a.color] ?? 'G' }))),
      csl(b.circles.filter((c) => !circleThreat(c)).map((c) => ({ square: c.square, letter: LETTER[c.color] ?? 'R' })))
    ])
  };
  if (b.line) main.line = linePgn(st, p.sans.length, b.line);
  games.push(main);
  // Threats, one game each.
  const letters = [...new Set(b.arrows.map(threatOf).filter((x): x is string => !!x))];
  for (const t of letters) {
    const story = b.arrows.filter((a) => threatOf(a) === t);
    const mine = t.startsWith('★');
    const first = story[0];
    // The board a threat links to names the rule exactly ("If !Ng4 => Qxg4").
    const linked = first.link ? o.cards.find((c) => c.name === first.link)?.boards[(first.linkBoard ?? 1) - 1] : undefined;
    const linkedRule = linked?.text.split('\n')[0].match(/^If (.+)$/)?.[1];
    const names = (mine ? playedNames(st, story) : null) ?? story.map((a) => moveName(st, a, story));
    const rule = linkedRule
      ? `Threat ${t}: if ${linkedRule.replace(/ => /, ', play ')}.`
      : mine
        ? `Your threat ${t.slice(1)}: ${names[0]}, then ${names.slice(1).join(', ') || '—'}.`
        : `Threat ${t}: if !${names[0]}, play ${names.slice(1).join(' or ') || '—'}.`;
    const why = first.notes?.reason ? ` ${first.notes.reason}` : '';
    games.push({
      event: `${o.title}: ${label}, threat ${t}`,
      moves: p.sans,
      note: comment([
        rule + why,
        cal(story.map((a, i) => ({ from: a.from, to: a.to, letter: i === 0 ? (mine ? 'G' : 'R') : mine ? 'Y' : 'G' }))),
        csl(b.circles.filter((c) => circleThreat(c) === t).map((c) => ({ square: c.square, letter: 'R' })))
      ])
    });
  }
  // Hidden reactions: stored in pairs (the opponent's move, your answer).
  const hidden = b.arrows.filter((a) => a.belongsTo);
  if (hidden.length) {
    const rules: string[] = [];
    const arrows: { from: string; to: string; letter: string }[] = [];
    for (let i = 0; i + 1 < hidden.length; i += 2) {
      const [trig, ans] = [hidden[i], hidden[i + 1]];
      const owner = b.arrows.find((a) => !a.belongsTo && !threatOf(a) && LIGHT.includes(a.color) && a.from + a.to === trig.belongsTo);
      const ownerName = owner ? (playedNames(st, [owner])?.[0] ?? moveName(st, owner, [])) : trig.belongsTo;
      const names = playedNames(st, [trig, ans]) ?? [moveName(st, trig, []), moveName(st, ans, [trig])];
      rules.push(`instead of ${ownerName}: if !${names[0]}, play ${names[1]}`);
      if (owner) arrows.push({ from: owner.from, to: owner.to, letter: 'Y' });
      arrows.push({ from: trig.from, to: trig.to, letter: 'R' }, { from: ans.from, to: ans.to, letter: 'G' });
    }
    games.push({
      event: `${o.title}: ${label}, reactions`,
      moves: p.sans,
      note: comment([`Reactions (the plan move in orange, the opponent's move in red, your answer in green): ${rules.join('; ')}.`, cal(arrows)])
    });
  }
  return games;
}

function gamePgn(g: Game, flipped: boolean): string {
  const headers = [
    ['Event', g.event],
    ['Site', 'Chess Playbook'],
    ['Date', '????.??.??'],
    ['White', '?'],
    ['Black', '?'],
    ['Result', '*'],
    ['Annotator', 'Chess Playbook generator (code, no AI)'],
    ['Orientation', flipped ? 'black' : 'white']
  ]
    .map(([k, v]) => `[${k} "${v.replace(/["\\]/g, '')}"]`)
    .join('\n');
  const body = g.moves.length ? `${numbered(g.moves, 0)} ${g.note}` : g.note;
  const line = g.line ? ` ${g.line}` : '';
  return `${headers}\n\n${body}${line} *\n`;
}

export function toLichessPgn(o: GenOpening): string {
  const games: Game[] = [];
  if (o.summary) {
    games.push({ event: `${o.title}: overview`, moves: o.startMoves, note: comment([o.summary]) });
  }
  for (const c of o.cards)
    c.boards.forEach((b, i) => games.push(...boardGames(o, c.name, b, c.boards.length > 1 ? `${c.name} (${i + 1}/${c.boards.length})` : c.name)));
  return games.map((g) => gamePgn(g, o.color === 'b')).join('\n');
}

// Replays every game of a PGN (variations included) through the app's rules
// and checks the arrow and circle squares. Returns the problems found.
export function checkPgn(pgn: string): { games: number; problems: string[] } {
  const problems: string[] = [];
  const games = pgn.split(/\n(?=\[Event )/).filter((g) => g.trim());
  games.forEach((g, gi) => {
    const event = /\[Event "([^"]*)"\]/.exec(g)?.[1] ?? `game ${gi + 1}`;
    const body = g.replace(/^\[.*\]$/gm, '');
    for (const m of body.matchAll(/\[%(cal|csl) ([^\]]*)\]/g)) {
      const ok = m[2].split(',').every((x) => (m[1] === 'cal' ? /^[GRYB][a-h][1-8][a-h][1-8]$/ : /^[GRYB][a-h][1-8]$/).test(x));
      if (!ok) problems.push(`${event}: bad [%${m[1]} ${m[2]}]`);
    }
    const moveText = body.replace(/\{[^}]*\}/g, ' ').replace(/\(/g, ' ( ').replace(/\)/g, ' ) ');
    const tokens = moveText.split(/\s+/).filter((t) => t && t !== '*' && !/^\d+\.(\.\.)?$/.test(t));
    let st = playLine([])!.states[0];
    let before: GameState | null = null;
    const stack: { st: GameState; before: GameState | null }[] = [];
    for (const raw of tokens) {
      const t = raw.replace(/^\d+\.(\.\.)?/, '');
      if (!t) continue;
      if (t === '(') {
        stack.push({ st, before });
        if (before) st = before;
        else problems.push(`${event}: a variation with no move before it`);
        before = null;
        continue;
      }
      if (t === ')') {
        const top = stack.pop();
        if (!top) problems.push(`${event}: ")" without "("`);
        else ({ st, before } = top);
        continue;
      }
      const mv = moveForSan(st, t);
      if (!mv) {
        problems.push(`${event}: ${t} is not legal`);
        break;
      }
      before = st;
      st = makeMove(st, mv.from, mv.to, mv.promotion).next;
    }
    if (stack.length) problems.push(`${event}: a "(" is never closed`);
  });
  return { games: games.length, problems };
}
