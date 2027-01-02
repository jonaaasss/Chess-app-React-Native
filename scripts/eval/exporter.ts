// A generated opening as import JSON (docs/IMPORT_REGELS.md), so criterion
// (a) can run it through the app's own checker, parseOpeningImport.
// `belongsTo` (Generate plan's hidden reactions) is kept: the import checks
// it against a plan arrow on the same board.
import type { BoardSheet, Circle } from '../../src/types';
import type { GenArrow, GenOpening } from './spec';

function exportArrow(a: GenArrow): Record<string, unknown> {
  const n = a.notes ?? {};
  const notes = {
    ...(n.reason ? { reason: n.reason } : {}),
    ...(n.next ? { next: n.next } : {}),
    ...(n.responses?.length ? { responses: n.responses } : {})
  };
  const base = {
    from: a.from,
    to: a.to,
    ...(Object.keys(notes).length ? { notes } : {}),
    ...(a.link ? { link: a.link } : {}),
    ...(a.linkBoard ? { linkBoard: a.linkBoard } : {}),
    ...(a.belongsTo ? { belongsTo: a.belongsTo } : {})
  };
  if (typeof n.threat === 'string') return { ...base, threat: n.threat };
  if (typeof n.myThreat === 'string') return { ...base, myThreat: n.myThreat };
  return { ...base, color: a.color };
}

function exportCircle(c: Circle): Record<string, unknown> {
  if (typeof c.threat === 'string') return { square: c.square, threat: c.threat };
  if (typeof c.myThreat === 'string') return { square: c.square, myThreat: c.myThreat };
  return { square: c.square, color: c.color };
}

export function toImportJson(o: GenOpening): string {
  return JSON.stringify(
    {
      format: 'chess-playbook-import',
      version: 1,
      opening: { name: o.title, ...(o.startMoves.length ? { start: o.startMoves.join(' ') } : {}), ...(o.summary ? { summary: o.summary } : {}) },
      cards: o.cards.map((c) => ({
        name: c.name,
        mode: c.mode,
        ...(c.fastRevision ? { fastRevision: true } : {}),
        ...(c.level ? { level: c.level } : {}),
        ...(c.summaryOf ? { summaryOf: c.summaryOf } : {}),
        boards: c.boards.map((b) => ({
          moves: b.moves.join(' '),
          text: b.text,
          ...(c.mode === 'reactions' ? { line: b.line ?? '' } : {}),
          arrows: b.arrows.map(exportArrow),
          circles: b.circles.map(exportCircle),
          ...(b.rule ? { rule: b.rule } : {}),
          ...(b.pieceRoutes?.length ? { pieceRoutes: b.pieceRoutes } : {}),
          ...(b.sheet ? { sheet: exportSheet(b.sheet) } : {}),
          ...(b.compare ? { compare: { main: b.compare.main, moves: b.compare.moves.map((m) => ({ ply: m.ply, ...(m.same ? { same: true } : {}), ...(m.mainMove ? { mainLine: m.mainMove.line.join(' ') } : {}), ...(m.stays ? { stays: true } : {}), ...(m.why ? { why: m.why } : {}) })) } } : {}),
          ...(b.ghosts ? { ghosts: { main: b.ghosts.main, ...(b.ghosts.variations ? { variations: b.ghosts.variations } : {}), pieces: b.ghosts.pieces.map(({ square, spots, arrows, stays }) => ({ square, spots, arrows, ...(stays ? { stays } : {}) })) } } : {})
        }))
      }))
    },
    null,
    1
  );
}

// The sheet in the import format: paths as moves text, no fen/ply (the
// importer takes them from the board's own position).
function exportSheet(sh: BoardSheet): unknown {
  return {
    families: sh.families.map((f) => ({
      ...f,
      path: f.path.join(' '),
      steps: f.steps.map((s) => ({ ...s, path: s.path.join(' ') })),
      exceptions: f.exceptions.map((e) => ({ ...e, path: e.path.join(' ') }))
    })),
    pieces: sh.pieces.map(({ square, moves }) => ({ square, moves }))
  };
}
