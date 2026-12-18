import type { IncomingMessage, ServerResponse } from 'node:http';
import { HttpError } from './errors.ts';
import { json, readBody } from './body.ts';

// The agent desktop's screen on the System screen (owner, 2026-12-18): Viber's login QR — after a new phone the
// owner signs the desktop in again without a terminal — and any dialog Viber shows, with clicks passed back.
// Nothing is stored: the last screenshot lives in memory. The desktop shoots only while the owner looks:
//   owner  GET  /api/viber/screen        → the last PNG (header X-Shot-At); asking keeps the desktop shooting
//   owner  POST /api/viber/screen/click  {x, y} in the screen's pixels → queued for the bridge
//   bridge POST /api/viber/screen/poll   → {wanted, clicks} (clicks are handed out once)
//   bridge PUT  /api/viber/screen        PNG body
// The bridge's token opens /api/viber/* as well; it already controls the desktop, so it gains nothing here.

const WATCH_MS = 3 * 60_000;     // shooting goes on this long after the owner's last look
const MAX_PNG = 4 * 1024 * 1024;
const MAX_CLICKS = 5;
export const SCREEN = { width: 1280, height: 800 };   // deploy/desktop: the desktop's fixed size

type Click = { x: number; y: number };

export class ViberScreen {
  png: Buffer | null = null;
  at: string | null = null;
  private wantedUntil = 0;
  private clicks: Click[] = [];
  private now: () => number;
  constructor(now: () => number = Date.now) { this.now = now; }

  look(): void { this.wantedUntil = this.now() + WATCH_MS; }
  wanted(): boolean { return this.now() < this.wantedUntil; }
  click(x: unknown, y: unknown): void {
    if (!Number.isInteger(x) || !Number.isInteger(y) || (x as number) < 0 || (y as number) < 0 || (x as number) >= SCREEN.width || (y as number) >= SCREEN.height) {
      throw new HttpError(400, `x, y — точка экрана ${SCREEN.width}×${SCREEN.height}`);
    }
    if (this.clicks.length >= MAX_CLICKS) throw new HttpError(429, 'Нажатия ещё не выполнены — подождите снимок');
    this.clicks.push({ x: x as number, y: y as number });
    this.look();
  }
  poll(): { wanted: boolean; clicks: Click[] } {
    const clicks = this.clicks;
    this.clicks = [];
    return { wanted: this.wanted(), clicks };
  }
  shot(png: Buffer): void {
    if (png.length < 8 || png.readUInt32BE(0) !== 0x89504e47) throw new HttpError(400, 'Ожидается PNG');
    this.png = png;
    this.at = new Date(this.now()).toISOString();
  }
}

// Handles the screen's paths; false when the path is not one of them.
export async function viberScreen(request: IncomingMessage, response: ServerResponse, path: string, screen: ViberScreen): Promise<boolean> {
  if (path === 'screen' && request.method === 'GET') {
    screen.look();
    if (!screen.png) throw new HttpError(404, 'Снимок экрана готовится — несколько секунд');
    response.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store', 'Content-Length': screen.png.length, 'X-Shot-At': screen.at ?? '' });
    response.end(screen.png);
    return true;
  }
  if (path === 'screen' && request.method === 'PUT') {
    screen.shot(await readBody(request, MAX_PNG));
    response.writeHead(204, { 'Cache-Control': 'no-store' }).end();
    return true;
  }
  if (path === 'screen/poll' && request.method === 'POST') { json(response, 200, screen.poll()); return true; }
  if (path === 'screen/click' && request.method === 'POST') {
    let body: Record<string, unknown>;
    try { body = JSON.parse((await readBody(request, 1024)).toString('utf8')) as Record<string, unknown>; }
    catch (error) { if (error instanceof HttpError) throw error; throw new HttpError(400, 'Некорректный JSON'); }
    screen.click(body?.x, body?.y);
    response.writeHead(204, { 'Cache-Control': 'no-store' }).end();
    return true;
  }
  return false;
}
