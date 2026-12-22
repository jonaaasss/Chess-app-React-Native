// The words of the Summary sheet (design B2, src/summarySheet.ts): shared by
// the Study view (SummarySheetView), the developer export and the eval.
import type { BoardGhosts, BoardSheet, BoardSheetException, BoardSheetFamily, BoardSheetPiece, BoardSheetStep } from './types';

export const pct = (x: number): string => `${Math.round(x * 100)}%`;

// "If !e5" for an answer, "Then" (with the usual moves before it) otherwise.
export function stepHead(s: BoardSheetStep): { head: string; usual?: string } {
  if (s.kind === 'if' && s.triggers[0]) return { head: `If !${s.triggers[0].san}` };
  const usual = s.triggers
    .slice(0, 3)
    .map((t) => `!${t.san}`)
    .join(', ');
  return { head: 'Then', ...(usual ? { usual: `usually after ${usual}` } : {}) };
}

// "If !Qf2 / !Qe4", with the earlier move that makes the difference.
export function exceptionHead(e: BoardSheetException): { head: string; context?: string } {
  const trig = (e.triggers ?? [e.trigger])
    .slice(0, 3)
    .map((t) => `!${t}`)
    .join(' / ');
  return { head: `If ${trig}`, ...(e.context ? { context: `after ${e.context}` } : {}) };
}

// What an exception does to the order.
export function exceptionLead(e: BoardSheetException): string {
  if (e.rejoins) return `${e.answer} first, then the same order (${pct(e.share)} of these games).`;
  if (e.anyTime) return `At any time from step ${e.at} (${pct(e.share)} of these games).`;
  return `Instead of step ${e.at} (${pct(e.share)} of these games).`;
}

// The moves of a path with their numbers, the opponent's marked "!":
// "5.!Nxc6 bxc6 6.!e5".
export function sheetMovesLine(path: string[], ply: number, yourColor: 'w' | 'b'): string {
  return path
    .map((san, i) => {
      const abs = ply + i;
      const white = abs % 2 === 0;
      const mark = (white ? 'w' : 'b') !== yourColor ? '!' : '';
      if (white) return `${Math.floor(abs / 2) + 1}.${mark}${san}`;
      return i === 0 ? `${Math.floor(abs / 2) + 1}...${mark}${san}` : `${mark}${san}`;
    })
    .join(' ');
}

// When a piece goes to a square: the condition and the families it is in
// ("always" for a move every family plays whatever comes).
export function pieceWhen(m: BoardSheetPiece['moves'][number], families: BoardSheetFamily[]): string {
  const all = families.length > 1 && m.families.length >= families.length;
  if (all) return m.cond === 'then' ? 'always' : m.cond;
  const names = m.families.map((i) => families[i]?.title).filter(Boolean);
  return [m.cond, names.join(', ')].filter(Boolean).join(' · ');
}

// The sheet as plain text (Settings → Developer export).
export function sheetLines(sheet: BoardSheet, yourColor: 'w' | 'b'): string[] {
  const out: string[] = ['Sheet:'];
  for (const f of sheet.families) {
    out.push(`  ${f.title} (${pct(f.share)}${f.label ? `, ${f.label}` : ''})${f.path.length ? `: ${sheetMovesLine(f.path, sheet.ply, yourColor)}` : ''}`);
    for (const s of f.steps) {
      const h = stepHead(s);
      out.push(`    ${s.n}. ${h.head}${h.usual ? ` (${h.usual})` : ''} => ${s.answer}${s.why ? ` · ${s.why}` : ''}${s.note ? ` · Taking back: ${s.note}` : ''}`);
      for (const e of f.exceptions.filter((x) => x.at === s.n)) {
        const eh = exceptionHead(e);
        out.push(`       ! ${eh.head}${eh.context ? ` ${eh.context}` : ''} => ${e.answer} · ${exceptionLead(e)}${e.why ? ` ${e.why}` : ''}`);
      }
    }
  }
  if (sheet.pieces.length) out.push(`  Per piece: ${sheet.pieces.map((p) => `${p.square}: ${p.moves.map((m) => `${m.san}${m.exception ? '*' : ''} (${pieceWhen(m, sheet.families)})`).join(', ')}`).join(' | ')}`);
  return out;
}

// The Summary's duplicates as plain text (Settings → Developer export, the
// eval's card dump): per piece its squares and arrows.
export function ghostLines(g: BoardGhosts): string[] {
  if (!g.variations) {
    const out: string[] = [`Where your pieces go (green: ${g.main.title}, ${pct(g.main.share)}):`];
    for (const p of g.pieces) {
      const spots = p.spots.map((s) => `${s.san} ${s.main ? 'green' : `red ${s.label ?? ''}`.trim()}`);
      const arrows = p.arrows.map((a) => `${a.from}-${a.to} ${a.san} ${a.provoked ? `red ${a.label ?? ''}`.trim() : `orange${a.label ? ` ${a.label}` : ''}`}`);
      out.push(`  ${p.square}: ${[...spots, ...arrows].join(', ')}`);
    }
    return out;
  }
  // One colour per variation: the variation's title instead of the colour.
  const vars = g.variations;
  const nameOf = (v?: number) => (v === undefined ? g.main.title : vars[v]?.title ?? '?');
  const out: string[] = [`Where your pieces go (${[`${g.main.title} ${pct(g.main.share)}`, ...vars.map((x) => `${x.title} ${pct(x.share)}`)].join(', ')}):`];
  for (const p of g.pieces) {
    const spots = p.spots.map((s) => `${s.san} [${nameOf(s.v)}${s.their ? `, after ${s.label ?? ''}`.trimEnd() : ''}]`);
    const arrows = p.arrows.map((a) => `${a.from}-${a.to} ${a.san} [${nameOf(a.v)}${a.provoked ? `, after ${a.label ?? ''}`.trimEnd() : ''}]`);
    const stays = (p.stays ?? []).map((s) => `stays on ${s.at} [${nameOf(s.v)}, after ${s.label ?? ''}${s.note ? `: ${s.note}` : ''}]`);
    out.push(`  ${p.square}: ${[...spots, ...arrows, ...stays].join(', ')}`);
  }
  return out;
}
