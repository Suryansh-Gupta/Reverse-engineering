# Spike Arena Trainer

A local 1v1 practice arena with a training bot, for drilling melee spacing, healing and spike traps
(pairs, triples) against an opponent whose skill you set from Easy to Extreme.

It is an original practice tool: its own code and art, and the bot only plays inside this arena.

## Play

Open `index.html` in a desktop browser (keyboard and mouse needed), or build the single file:

    node tools/bundle.js        # writes dist/spike-arena-trainer.html

Default keys: WASD move, mouse aim, left button use, `1`-`7` hotbar (weapon, shield or bow, food, wall,
spike, door, pad), `Q` food, `E` secondary, `Space` spike, `R` pad, `B` hat shop, `P` pause. Every key is
rebindable under Keys. The defaults are ours; the wiki does not list the game's own defaults.

## What is modelled

- Six melee weapon types in five tiers, shield (frontal block and bash), bow (arrows cost wood)
- Food, spikes, walls, doors (owner walks through; open to all while someone stands in them)
- Boost pads, bear traps (arm delay, stun, cooldown), heal pads
- Ten hats and five accessories with stat effects, swappable mid-round from the shop
- Tournament ladder (Easy to Extreme, first to two rounds each), free duel and four drills

## Layout

| File | What it is |
| --- | --- |
| `src/stats.js` | Weapon, shield, bow, building, pad and food numbers |
| `src/config.js` | Every tunable rule, hat and accessory in one place, each marked WIKI or GUESS |
| `src/sim.js` | Deterministic 60 Hz simulation, no rendering; runs in browser and Node |
| `src/bot.js` | The bot and its five difficulty profiles |
| `src/art.js` | All drawing (original art) |
| `src/main.js` | Input, HUD, shop, keybinds, tournament flow |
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

The bot also raises a shield between swings, shoots a bow at range, boosts after a retreating opponent,
drops bear traps in a chaser's path and uses a heal pad, depending on its loadout.

Not built yet: pets, the age/upgrade tree, gloves and the age-6 weapon variants other than katana,
turrets and towers, self-play tuning, techniques taken from video breakdowns, match replay.
