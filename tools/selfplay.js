// Headless bot-vs-bot matches. Usage: node tools/selfplay.js [matchesPerPair] [weapon] [tier]
'use strict';
const path = require('path');
for (const f of ['stats', 'config', 'sim', 'bot']) require(path.join(__dirname, '..', 'src', f + '.js'));
const TR = globalThis.TR;

function match(levelA, levelB, seed, weapon, tier, maxSeconds, extra) {
  const lo = Object.assign({ weapon, tier }, extra || {});
  const sim = new TR.Sim({ loadouts: [lo, lo] });
  const bots = [new TR.Bot(sim, 0, { level: levelA, seed }), new TR.Bot(sim, 1, { level: levelB, seed: seed + 1000 })];
  const maxTicks = maxSeconds * sim.cfg.tickRate;
  while (!sim.over && sim.tick < maxTicks) sim.step([bots[0].act(), bots[1].act()]);
  return { winner: sim.winner, time: sim.time, cause: sim.over ? sim.players[1 - sim.winner].lastHurtBy : 'timeout', hp: sim.players.map(p => p.hp) };
}

if (require.main === module) {
  const n = +process.argv[2] || 20, weapon = process.argv[3] || 'sword', tier = process.argv[4] || 'sapphire';
  const L = TR.LEVELS;
  console.log(`${n} matches per pairing, ${tier} ${weapon}. Row beats column:`);
  console.log(''.padEnd(9) + L.map(l => l.padEnd(9)).join(''));
  for (const a of L) {
    let line = a.padEnd(9);
    for (const b of L) {
      if (a === b) { line += '-'.padEnd(9); continue; }
      let w = 0, spike = 0, to = 0;
      for (let s = 1; s <= n; s++) {
        // alternate sides so spawn position does not favour either bot
        const flip = s % 2 === 0;
        const r = flip ? match(b, a, s, weapon, tier, 90) : match(a, b, s, weapon, tier, 90);
        const aWon = r.winner === (flip ? 1 : 0);
        if (r.winner < 0) to++; else if (aWon) { w++; if (r.cause === 'spike') spike++; }
      }
      line += `${w}/${n}(${spike}s${to ? ',' + to + 't' : ''})`.padEnd(9);
    }
    console.log(line);
  }
  console.log('Cell = wins/matches (wins ending on spike damage, timeouts).');
}
module.exports = { match };
