// A recording of every Lichess answer (opening explorer, cloud analysis) and
// every Stockfish answer the evaluation uses, so the same input always gives
// the same output. The app's own fetch code runs unchanged: `globalThis.fetch`
// is wrapped and answers from the recording.
// - record (default): a missing answer is fetched live and added.
// - strict: a missing answer is an error (status 599) and counted.
// Kept in web-build/eval-snapshot (not in git; re-recorded in a new session).
import * as fs from 'fs';
import * as path from 'path';

export interface Recorded {
  status: number;
  body: string;
}

export class Snapshot {
  lichess: Record<string, Recorded> = {};
  engine: Record<string, unknown> = {};
  misses = 0;
  fetched = 0;
  private dirty = 0;

  constructor(private dir: string) {
    for (const [file, field] of [
      ['lichess.json', 'lichess'],
      ['engine.json', 'engine']
    ] as const) {
      const p = path.join(dir, file);
      if (fs.existsSync(p)) (this as unknown as Record<string, unknown>)[field] = JSON.parse(fs.readFileSync(p, 'utf8'));
    }
  }

  touch() {
    this.dirty += 1;
    if (this.dirty >= 100) this.save();
  }

  readOnly = false; // strict runs never write (another run may be recording)

  save() {
    if (this.readOnly) return;
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(path.join(this.dir, 'lichess.json'), JSON.stringify(this.lichess));
    fs.writeFileSync(path.join(this.dir, 'engine.json'), JSON.stringify(this.engine));
    this.dirty = 0;
  }
}

const LICHESS = /^https:\/\/(explorer\.lichess\.ovh|lichess\.org\/api\/cloud-eval)/;

export function installFetch(snap: Snapshot, strict: boolean): void {
  snap.readOnly = strict;
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = String(input instanceof Request ? input.url : input);
    if (!LICHESS.test(url)) return realFetch(input, init);
    const hit = snap.lichess[url];
    if (hit) return new Response(hit.body, { status: hit.status });
    if (strict) {
      snap.misses += 1;
      return new Response('{}', { status: 599 });
    }
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await realFetch(input, init);
        const body = await res.text();
        // Rate limits and refused tokens are not answers worth keeping.
        if (res.status !== 429 && res.status !== 401) {
          snap.lichess[url] = { status: res.status, body };
          snap.fetched += 1;
          snap.touch();
        }
        return new Response(body, { status: res.status });
      } catch (e) {
        if (attempt >= 3) throw e;
        await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
      }
    }
  }) as typeof fetch;
}
