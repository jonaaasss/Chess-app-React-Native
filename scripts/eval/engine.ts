// The app's own Stockfish build (assets/engine/stockfish-18-asm.js) under
// Node, with the same contract as the app's `analyzeOnce`: MultiPV 3, a fresh
// hash per search (`ucinewgame`, as the app does for one-off searches),
// evaluations from White's point of view. Answers are kept in the snapshot.
import { spawn, type ChildProcess } from 'child_process';
import * as path from 'path';
import type { Snapshot } from './snapshot';
import type { PromotionPiece } from '../../src/types';

export interface EngineLine {
  multipv: number;
  cp: number | null;
  mate: number | null;
  from: string;
  to: string;
  promotion?: PromotionPiece;
}

export interface AnalyzeOptions {
  searchMoves?: string[];
  depth?: number;
  timeoutMs?: number;
}

const DEFAULT_DEPTH = 14;

export class NodeStockfish {
  private proc: ChildProcess | null = null;
  private buf = '';
  private listener: ((line: string) => void) | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  searches = 0;

  constructor(private snap: Snapshot, private strict: boolean) {}

  private start() {
    if (this.proc) return;
    const file = path.join(__dirname, '..', '..', '..', '..', 'assets', 'engine', 'stockfish-18-asm.js');
    this.proc = spawn(process.execPath, [file], { stdio: ['pipe', 'pipe', 'ignore'] });
    this.proc.stdout!.on('data', (d: Buffer) => {
      this.buf += d.toString();
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        this.listener?.(line);
      }
    });
    this.send('uci');
    this.send('setoption name MultiPV value 3');
  }

  private send(cmd: string) {
    this.proc!.stdin!.write(`${cmd}\n`);
  }

  stop() {
    this.proc?.kill();
    this.proc = null;
  }

  analyzeOnce = (fen: string, turn: 'w' | 'b', options: AnalyzeOptions = {}): Promise<EngineLine[]> => {
    const moves = options.searchMoves?.length ? ` searchmoves ${options.searchMoves.join(' ')}` : '';
    const go = `depth ${options.depth ?? DEFAULT_DEPTH}${moves}`;
    const key = `${fen}|${go}`;
    const hit = this.snap.engine[key] as EngineLine[] | undefined;
    if (hit) return Promise.resolve(hit);
    if (this.strict) {
      this.snap.misses += 1;
      return Promise.resolve([]);
    }
    const run = this.chain.then(
      () =>
        new Promise<EngineLine[]>((resolve) => {
          this.start();
          const best = new Map<number, { depth: number; line: EngineLine }>();
          this.listener = (line) => {
            if (line.startsWith('info ') && line.includes(' pv ') && !/upperbound|lowerbound/.test(line)) {
              const depth = Number(/ depth (\d+)/.exec(line)?.[1] ?? 0);
              const multipv = Number(/ multipv (\d+)/.exec(line)?.[1] ?? 1);
              const cpM = / score cp (-?\d+)/.exec(line);
              const mateM = / score mate (-?\d+)/.exec(line);
              const uci = / pv (\S+)/.exec(line)?.[1];
              if (!uci) return;
              const sign = turn === 'w' ? 1 : -1;
              const promo = uci[4]?.toUpperCase() as PromotionPiece | undefined;
              const el: EngineLine = {
                multipv,
                cp: cpM ? sign * Number(cpM[1]) : null,
                mate: mateM ? sign * Number(mateM[1]) : null,
                from: uci.slice(0, 2),
                to: uci.slice(2, 4),
                ...(promo ? { promotion: promo } : {})
              };
              const prev = best.get(multipv);
              if (!prev || depth >= prev.depth) best.set(multipv, { depth, line: el });
            } else if (line.startsWith('bestmove')) {
              this.listener = null;
              const lines = [...best.values()].sort((a, b) => a.line.multipv - b.line.multipv).map((x) => x.line);
              this.snap.engine[key] = lines;
              this.snap.touch();
              this.searches += 1;
              resolve(lines);
            }
          };
          this.send('ucinewgame');
          this.send(`position fen ${fen}`);
          this.send(`go ${go}`);
        })
    );
    this.chain = run.catch(() => undefined);
    return run;
  };
}
