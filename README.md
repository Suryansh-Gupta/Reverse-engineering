# Spike Arena Trainer

A local 1v1 practice arena with a training bot, for drilling melee spacing, healing and spike traps
(pairs, triples) against an opponent whose skill you set from Easy to Extreme.

It is an original practice tool: its own code and art, and the bot only plays inside this arena.

## Play

Open `index.html` in a desktop browser (keyboard and mouse needed), or use the single-file build:

    node tools/bundle.js        # writes dist/spike-arena-trainer.html

Controls: WASD move, mouse aim, left button swing / eat / place, `1` weapon, `2`/`Q` food,
`3`/`E`/`Space` spike, `4`/`R` wall, `P` pause, `Enter` next round.

## Layout

| File | What it is |
| --- | --- |
| `src/stats.js` | Weapon, spike, wall and food numbers |
| `src/config.js` | Every tunable rule in one place, each marked WIKI or GUESS |
| `src/sim.js` | Deterministic 60 Hz simulation, no rendering; runs in browser and Node |
| `src/bot.js` | The bot and its five difficulty profiles |
| `src/main.js` | Input, drawing, HUD |
| `tools/selfplay.js` | Headless bot-vs-bot matches: `node tools/selfplay.js 20 sword sapphire` |
| `tools/bundle.js` | Builds the single-file version |

## Where the numbers come from

`src/stats.js` holds combat values (damage, reload, range, knockback, durability, costs, heal amounts)
transcribed from the community wiki at tamingio.fandom.com (text licensed CC BY-SA), retrieved 2026-12-12.
Player health, base speed and the spike tick length also come from the wiki.

The wiki does not publish sizes or geometry, so player radius, spike radius, placement distance, swing arc,
hit delay, knockback scaling, arena size and starting resources in `src/config.js` are placeholders marked
`GUESS`. Change them there; the game and the bot both read that file.

## How the bot works

The bot plays through the same four inputs you have (move, aim, select, use). Difficulty changes its
reaction lag, aim wobble, hesitation, how often it looks for a trap, and which techniques it is allowed:

- spike pair in your path when you chase it
- flanking to the spot from which a third spike closes the trap
- trap check: any spike it can place right now that leaves you no way out (arena walls count)
- backing off between swings, healing thresholds, breaking out when it is the one enclosed

Not built yet: pets, ranged weapons, shields, boost pads, self-play tuning, techniques taken from video
breakdowns, match replay.
