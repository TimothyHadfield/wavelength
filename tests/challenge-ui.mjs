// Challenge games + game log, headless: node tests/challenge-ui.mjs <url> [shotDir]   (a co-op game: the only kind that can be a challenge)
import { check } from '../../_profile/tools/challenge-check.mjs';
const st = (p) => p.evaluate(() => JSON.parse(JSON.stringify(gameState)));
// one whole card: look away, clue, aim `by` degrees off the target, reveal, next
const turn = async (p, by = 0) => {
  await p.click('#psychicReadyBtn'); await p.waitForTimeout(80); await p.fill('#clueInput', 'clue'); await p.click('#submitClueBtn'); await p.waitForTimeout(80);
  await p.evaluate((d) => setGuess(gameState.round.targetAngle + (gameState.round.targetAngle > 90 ? -d : d)), by); await p.click('#lockGuessBtn');
  await p.waitForFunction(() => gameState.phase === 'REVEAL' && !document.getElementById('revealPanel').classList.contains('waiting')); await p.click('#nextRoundBtn'); await p.waitForTimeout(80);
};
await check({
  game: 'wavelength', url: process.argv[2], out: process.argv[3], localOnly: true,
  init: () => { try { if (!localStorage.getItem('wavelength:opts')) localStorage.setItem('wavelength:opts', JSON.stringify({ coop: true, timer: 0 })); } catch (e) {} },
  ready: async (p) => { if (await p.isVisible('#startGameBtn')) { const i = p.locator('#team1Players input'); await i.nth(0).fill('Ann'); await i.nth(1).fill('Bob'); } },
  start: async (p) => { await p.click('#startGameBtn'); },
  move: (p) => turn(p), resume: async () => {},
  leave: async (p) => { if (!(await p.isVisible('#endGameBtn'))) { if (await p.isVisible('#psychicReadyBtn')) await p.click('#psychicReadyBtn'); await p.waitForTimeout(150); await p.click('.game-menu-btn'); } await p.click('#endGameBtn'); },
  home: async (p) => { await p.waitForTimeout(300); },
  lost: () => { localStorage.removeItem('wavelength:game'); },
  // one bullseye (3 points + a card), then seven cards 13 degrees off (3 points each) = 24 points, 8 turns
  finish: async (p) => { await turn(p); for (let i = 0; i < 30 && (await st(p)).phase !== 'GAME_OVER'; i++) await turn(p, 10); },
  finishMs: 8000, need: ['n', 'k', 'v', 'sc'], x: ['bull', 'pts', 'zero', 'run', 'off'],
  verify: async (g, p) => { const G = await st(p); return g.r === 'w' && g.m === 'coop' && g.sc === 24 && g.sc === G.teams[0].score && g.k === 8 && g.x.bull === 0.13 && g.x.pts === 3 && g.x.zero === 0 && g.x.run === 1 ? true : JSON.stringify(G.teams[0]); },
});