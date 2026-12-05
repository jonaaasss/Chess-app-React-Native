// Jonas's own opening (the gold set) from his shared data (share.js pull),
// in the same shape as a generated opening, so the same criteria can score it.
import { faceAnnotations } from '../../src/chess';
import type { Arrow, Card, MoveNode, Opening, ReactionBoard, Repertoire } from '../../src/types';
import { lineText, sansOf, type GenArrow, type GenBoard, type GenCard, type GenOpening } from './spec';

interface Store {
  repertoires: Repertoire[];
  openings: Opening[];
  cards: Card[];
}

function samePieces(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const ka = Object.keys(a).filter((k) => a[k]);
  const kb = Object.keys(b).filter((k) => b[k]);
  return ka.length === kb.length && ka.every((k) => a[k] === b[k]);
}

export function goldOpening(store: Store, openingName: string, id: string): GenOpening {
  const opening = store.openings.find((o) => o.name === openingName);
  if (!opening) throw new Error(`No opening "${openingName}" in the store`);
  const rep = store.repertoires.find((r) => r.id === opening.repertoireId);
  const color = rep?.group === 'black' ? 'b' : 'w';
  const cards = store.cards.filter((c) => c.openingId === opening.id).sort((a, b) => a.order - b.order);
  const names = new Map(cards.map((c) => [c.id, c]));
  const problems: string[] = [];
  const arrow = (a: Arrow): GenArrow => {
    if (!a.notes?.linkCardId) return a;
    const { linkCardId, linkBoardId, ...rest } = a.notes;
    const card = names.get(linkCardId);
    const bi = card && linkBoardId ? card.boards.findIndex((b) => b.id === linkBoardId) : -1;
    return {
      from: a.from,
      to: a.to,
      color: a.color,
      ...(a.belongsTo ? { belongsTo: a.belongsTo } : {}),
      ...(Object.keys(rest).length ? { notes: rest } : {}),
      ...(card ? { link: card.name } : {}),
      ...(bi >= 0 ? { linkBoard: bi + 1 } : {})
    };
  };
  const board = (c: Card, b: ReactionBoard, i: number): GenBoard => {
    const face = b.back;
    const moves = c.mode === 'reactions' ? b.setupMoves : [...b.setupMoves, ...face.moves];
    const sans = sansOf(moves);
    if (!sans) problems.push(`${c.name} board ${i + 1}: its moves can't be replayed`);
    const pieces = c.mode === 'reactions' ? b.pieces : face.pieces;
    const last = moves.length ? moves[moves.length - 1].piecesAfter : null;
    if (last && !samePieces(last, pieces)) problems.push(`${c.name} board ${i + 1}: position set up by hand`);
    if (c.mode === 'reactions')
      return { moves: sans ?? [], text: b.front.text, arrows: b.arrows.map(arrow), circles: b.circles, line: lineText(b.recording as MoveNode[]) };
    const ann = faceAnnotations(face);
    return { moves: sans ?? [], text: face.text, arrows: ann.arrows.map(arrow), circles: ann.circles };
  };
  const out: GenCard[] = cards.map((c) => ({
    name: c.name,
    mode: c.mode === 'others' ? 'plan' : c.mode,
    ...(c.fastRevision ? { fastRevision: true } : {}),
    boards: c.boards.map((b, i) => board(c, b, i))
  }));
  const startMoves = opening.startPosition ? sansOf(opening.startPosition.setupMoves) ?? [] : [];
  return { id, title: `${opening.name} (Jonas)`, color, pipeline: 'gold', startMoves, summary: opening.summary, cards: out, problems };
}
