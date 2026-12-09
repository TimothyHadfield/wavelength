// End of a game (Tim, 2026-12-09): "Once a game finishes, the user wants to be able to see how everything
// went ... or just have a picture of the board". A one-phone game resumed at the last reveal (Team 1 reaches
// 10 with a 3-point guess on a real built-in card), then Next Turn: the game-over screen shows; "See the
// board" brings back the final dial (target and pointer drawn, the card's two ends, the scores) with a
// "Game over · <winner> wins · Show result" bar on screen; "Show result" goes back to the game-over screen.
// WebKit 393x659 (phone) and Chromium 1280x800 (laptop).
//   node tests/endview-ui.mjs [url] [--shots dir]      (no url: serves this folder itself)
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, extname, dirname } from 'node:path';
import { mkdirSync, readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
const pw = createRequire(join(homedir(), '.claude/tools/') + 'x.js')('playwright');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const args = process.argv.slice(2);
const shots = args.includes('--shots') ? args[args.indexOf('--shots') + 1] : null;
if (shots) mkdirSync(shots, { recursive: true });
let url = args.find((a) => a.startsWith('http')), server = null;
if (!url) {
  const T = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
  server = createServer(async (rq, rs) => {
    let p = decodeURIComponent(rq.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
    try { const d = await readFile(join(ROOT, p)); rs.writeHead(200, { 'Content-Type': T[extname(p)] || 'application/octet-stream' }); rs.end(d); } catch { rs.writeHead(404); rs.end(); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}/`;
}
let failed = 0;
const check = (ok, msg) => { console.log((ok ? 'PASS ' : 'FAIL ') + msg); if (!ok) failed++; };

// ---- fixture: the real built-in cards, a game at its last reveal (the shape saveGame() writes)
const box = {};
vm.runInNewContext(readFileSync(join(ROOT, 'js/cards.js'), 'utf8'), { globalThis: box, window: undefined });
const pool = box.WL_LISTS[0].cards;
const card = pool[5];
const hist = [[1, 3], [0, 2], [1, 0], [0, 4], [1, 3], [0, 0], [1, 0]].map(([team, a]) => ({ spectrumCard: pool[team + a], targetAngle: 90, clue: 'x', guessAngle: 90, counterGuess: 'LEFT', pointsAwarded: { activeTeam: a, opposingTeam: a === 4 ? 0 : 1 }, revealed: true, team }));
const round = { spectrumCard: card, targetAngle: 117, hinterName: 'Ann', clue: 'Tuesday', guessAngle: 108, counterGuess: 'RIGHT', pointsAwarded: { activeTeam: 3, opposingTeam: 1 }, revealed: true };
const state = {
  phase: 'REVEAL', mode: 'friends', coop: false, cardsLeft: 0, activeTeamIndex: 0, roundNumber: 8, targetScore: 10, recorded: false, myTeam: -1,
  teams: [{ name: 'Team 1', score: 10, color: '#00d9ff', players: ['Ann', 'Ben', 'Cal'], hinterIndex: 0 }, { name: 'Team 2', score: 7, color: '#ff6b6b', players: ['Dee', 'Eve'], hinterIndex: 1 }],
  usedCardIndices: [], roundHistory: [...hist, { ...round, team: 0 }], round,
};
const saved = JSON.stringify({ v: 1, state, pool });

const LOOK = () => {
  const on = (id) => { const e = document.getElementById(id); return !!e && e.classList.contains('active'); };
  const bar = document.querySelector('.end-bar');
  const bb = bar && bar.getBoundingClientRect();
  const cv = document.getElementById('dialCanvas');
  const cb = cv.getBoundingClientRect();
  // the target's gold/teal zone: count strongly coloured pixels on the dial (an empty dial is dark)
  let colour = 0;
  try { const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; for (let i = 0; i < d.length; i += 4 * 7) { const r = d[i], g = d[i + 1], b = d[i + 2]; if (Math.max(r, g, b) - Math.min(r, g, b) > 120) colour++; } } catch (e) { colour = -1; }
  return { over: on('gameOverScreen'), game: on('gameScreen'), bar: bar && bb.height > 0 ? bar.textContent.replace(/\s+/g, ' ').trim() : '',
    barOn: !!bb && bb.height > 0 && bb.top >= 0 && bb.bottom <= innerHeight + 1 && document.elementFromPoint(bb.left + bb.width / 2, bb.top + bb.height / 2)?.closest('.end-bar') === bar,
    dialOn: cb.height > 100 && cb.top < innerHeight && cb.bottom > 0, colour,
    ends: document.getElementById('spectrumLeft').textContent + '|' + document.getElementById('spectrumRight').textContent,
    scores: document.getElementById('team1ScoreDisplay').textContent + ' / ' + document.getElementById('team2ScoreDisplay').textContent,
    scrollW: document.scrollingElement.scrollWidth - innerWidth };
};

for (const [label, engine, vp] of [['phone 393x659', 'webkit', { width: 393, height: 659 }], ['laptop 1280x800', 'chromium', { width: 1280, height: 800 }]]) {
  const browser = await pw[engine].launch();
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2, hasTouch: vp.width < 900 });
  await ctx.addInitScript((v) => { try { if (!sessionStorage.getItem('s')) { localStorage.setItem('wavelength:game', v); sessionStorage.setItem('s', '1'); } } catch (e) {} }, saved);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForTimeout(2200);
  await page.evaluate(() => { document.querySelectorAll('.coach-offer').forEach((e) => e.remove()); });
  await page.locator('#nextRoundBtn').click();
  await page.waitForTimeout(700);
  const a = await page.evaluate(LOOK);
  check(a.over, `${label}: game-over screen shows`);
  if (shots) await page.screenshot({ path: join(shots, `${vp.width}-1-result.png`) });
  const see = page.locator('#gameOverScreen #seeBoardBtn');
  check(await see.count() === 1 && await see.isVisible(), `${label}: "See the board" on the game-over screen`);
  if (await see.count()) {
    await see.click(); await page.waitForTimeout(700);
    const b = await page.evaluate(LOOK);
    check(b.game && !b.over && b.dialOn, `${label}: the final dial is on screen`);
    check(b.colour > 300, `${label}: target zone drawn on the dial (${b.colour} coloured px)`);
    check(b.ends === card.left + '|' + card.right && /10/.test(b.scores), `${label}: last card and final scores (${b.ends}; ${b.scores})`);
    check(/Game over/.test(b.bar) && /Team 1 wins/.test(b.bar) && /Show result/.test(b.bar) && b.barOn, `${label}: Game over bar on screen ("${b.bar}")`);
    check(b.scrollW <= 0, `${label}: no sideways scroll`);
    if (shots) await page.screenshot({ path: join(shots, `${vp.width}-2-board.png`) });
    await page.locator('.end-bar button').click(); await page.waitForTimeout(500);
    const c = await page.evaluate(LOOK);
    check(c.over && !c.game, `${label}: Show result goes back to the game-over screen`);
  }
  check(!errors.length, `${label}: no console errors ${errors.join(' | ')}`);
  await browser.close();
}
if (server) server.close();
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
