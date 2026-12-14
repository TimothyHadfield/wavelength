// Wavelength's part of the shared profile (game-profile): its achievements and how a finished game
// becomes a Profile.recordResult() call. Pure, so test/profile.test.mjs can check it in node.
// Classic script: sets globalThis.WL_PROFILE.
(function (root) {
const BULL = 4;

// rounds: [{ team, points: { activeTeam, opposingTeam } }] in play order
function gameExtra(rounds, finalScores, winnerTeam) {
    let bullseyes = 0, bullRun = 0, bestRun = 0, perTeam = [0, 0], runs = [0, 0], bestPerTeam = [0, 0];
    for (const r of rounds) {
        const t = r.team === 1 ? 1 : 0;
        if (r.points && r.points.activeTeam === BULL) {
            bullseyes++; perTeam[t]++; runs[t]++; bullRun++;
        } else { runs[t] = 0; bullRun = 0; }
        bestPerTeam[t] = Math.max(bestPerTeam[t], runs[t]);
        bestRun = Math.max(bestRun, bullRun);
    }
    const w = winnerTeam === 1 ? 1 : 0;
    return {
        rounds: rounds.length, bullseyes, bestRun,
        bullseyesBy: perTeam, bestRunBy: bestPerTeam,
        winnerScore: finalScores[w], loserScore: finalScores[1 - w],
    };
}

// mode: 'friends' (one phone, no "me"), 'online' or 'computer' (myTeam known)
// coop: one team, no winner or loser score (so Clean sweep and Marathon never count it)
function resultFromGame({ mode, rounds, finalScores, winnerTeam, myTeam, coop }) {
    const extra = gameExtra(rounds, finalScores, winnerTeam);
    if (coop) { extra.coop = true; extra.coopScore = finalScores[0]; delete extra.winnerScore; delete extra.loserScore; }
    const mine = myTeam === 0 || myTeam === 1;
    return {
        mode,
        won: mine ? winnerTeam === myTeam : null,
        score: mine ? finalScores[myTeam] : undefined,
        extra: { ...extra, myTeam: mine ? myTeam : -1 },
    };
}

// ---- the game log (kit 2.0): names for the Stats tab and one game's own numbers
const LOG = { scoreName: 'Points', roundsName: 'Turns', seatTitle: 'Who went first', seats: { 1: 'Your team', 2: 'The other team' }, note: '16 points or more wins. Quitting is a loss.', par: q => (q.m === 'online' ? 0.5 : null),
    x: { bull: { name: 'Bullseyes', pct: true }, pts: { name: 'Points a turn', dp: 1 }, zero: { name: 'Turns with no points', pct: true }, run: { name: 'Bullseyes in a row', dp: 1 },
        off: { name: 'Degrees off target', dp: 0 }, calls: { name: 'Left / right calls right', pct: true } } };
// rounds as in gameExtra, plus targetAngle and guessAngle when known; myTeam -1 = everyone at the table (one phone)
function details({ rounds, finalScores, myTeam, coop }) {
    const mine = myTeam === 0 || myTeam === 1, me = coop ? 0 : myTeam;
    const turns = rounds.filter(r => r.points && (!mine || r.team === myTeam)), theirs = mine ? rounds.filter(r => r.points && r.team !== myTeam && r.points.activeTeam < BULL) : [];
    const n = turns.length, rate = f => (n ? turns.filter(f).length / n : null), isBull = r => !!r.points.bull || r.points.activeTeam === BULL;
    let run = 0, best = 0; for (const r of turns) { run = isBull(r) ? run + 1 : 0; best = Math.max(best, run); }
    const aimed = turns.filter(r => typeof r.targetAngle === 'number' && typeof r.guessAngle === 'number');
    return { score: coop || mine ? finalScores[me] : null, others: mine ? [finalScores[1 - myTeam]] : undefined, rounds: rounds.length,
        x: { bull: rate(isBull), pts: n ? turns.reduce((a, r) => a + (r.points.bull ? 3 : r.points.activeTeam), 0) / n : null, zero: rate(r => !r.points.activeTeam), run: n ? best : null,
            off: aimed.length ? aimed.reduce((a, r) => a + Math.abs(r.targetAngle - r.guessAngle), 0) / aimed.length : null,
            calls: theirs.length ? theirs.filter(r => r.points.opposingTeam > 0).length / theirs.length : null } };
}

// My bullseyes: on one phone every bullseye counts (everyone at the table played it)
const myBulls = (x) => (x.myTeam >= 0 ? x.bullseyesBy[x.myTeam] : x.bullseyes);
const myRun = (x) => (x.myTeam >= 0 ? x.bestRunBy[x.myTeam] : x.bestRun);

const achievements = [
    { id: 'first', title: 'First game', desc: 'Finish a game', test: c => c.stats.games >= 1 },
    { id: 'bull', title: 'Bullseye', desc: 'Land in the 4-point centre', test: c => !!c.last && myBulls(c.last.extra) >= 1 },
    { id: 'reader', title: 'Mind reader', desc: 'Bullseyes on two turns in a row', test: c => !!c.last && myRun(c.last.extra) >= 2 },
    { id: 'hat', title: 'Hat trick', desc: 'Three bullseyes in one game', test: c => !!c.last && myBulls(c.last.extra) >= 3 },
    { id: 'sweep', title: 'Clean sweep', desc: 'Win with the other team on 3 or less', test: c => !!c.last && c.last.extra.loserScore <= 3 && c.last.result !== 'l' },
    { id: 'marathon', title: 'Marathon', desc: 'Finish a game played to 20', test: c => !!c.last && c.last.extra.winnerScore >= 20 },
    { id: 'distance', title: 'Long distance', desc: 'Finish an online game', test: c => !!c.last && c.last.mode === 'online' },
    { id: 'regular', title: 'Regular', desc: 'Play 10 games', test: c => c.stats.games >= 10 },
];

root.WL_PROFILE = { achievements, resultFromGame, gameExtra, LOG, details };
})(typeof window !== 'undefined' ? window : globalThis);
