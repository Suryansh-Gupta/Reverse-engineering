// Tunable rules for the training arena.
// Numbers marked WIKI come from the community wiki. Numbers marked GUESS are placeholders:
// the wiki does not publish them, so adjust them until the arena feels like the real thing.
(function (root) {
  'use strict';
  var TR = root.TR = root.TR || {};

  TR.CONFIG = {
    tickRate: 60,            // simulation steps per second
    arenaSize: 2000,         // GUESS: side of the square arena, px

    playerHp: 100,           // WIKI
    playerRadius: 30,        // GUESS
    baseSpeed: 350,          // WIKI: tamer speed in the wiki's own units
    speedScale: 0.706,       // MEASURED in the live game: bare-handed walk is ~330 px/s on screen with a 40 px player, i.e. ~8.2 body-radii per second
    moveAccel: 14,           // GUESS: how quickly movement reaches full speed

    meleeArcDeg: 110,        // GUESS: total width of a swing
    meleeReachBonus: 8,      // GUESS: added to the weapon's wiki range
    hitDelay: 0.08,          // GUESS: seconds between click and the hit landing
    knockbackScale: 0,       // player report: weapon hits do not push players in the real game (wiki lists a knockback stat; unused)
    knockbackDecay: 7,       // GUESS

    arrowSpeed: 950,         // GUESS: px per second
    arrowRange: 720,         // GUESS: px before an arrow drops
    arrowRadius: 7,          // GUESS
    shieldArcDeg: 150,       // GUESS: a shield blocks hits arriving within this arc of where you face

    spikeRadius: 30,         // MEASURED in the player's recording: the solid body of a spike is about one player wide
    spikeSpace: 41,          // MEASURED: outer size is ~1.36x a player, and two spikes never sit closer than that (centres ~2.8 player radii apart)
    wallRadius: 40,          // GUESS
    doorRadius: 40,          // GUESS
    padRadius: 34,           // GUESS
    placeGap: 1,             // from the recording: a placed spike sits right against the placer
    placeOverlapTolerance: 8,// unused while placeOnPlayers is on
    foodOtInterval: 0.5,     // GUESS: seconds between heal-over-time ticks (wiki gives 6 ticks, not their spacing)
    foodRevertsToWeapon: true,   // player report
    buildingHitAddsDamage: true, // GUESS: a hit on a building does weapon damage plus the wiki 'building' bonus, so buildings can be broken in a fight
    spikeHpScale: 0.464,         // wiki page says sapphire spike 325 hp, the data module says 700; the page value is used
    placeOnPlayers: true,    // player report: buildings can be placed right onto players
    spikeTick: 0.15,         // WIKI: spike page trivia says 0.15s, the info card says 0.1s
    spikeContactMargin: 6,   // GUESS: how close counts as touching a spike
    buildReload: 0.1,        // WIKI: spike reload
    returnToWeaponAfterBuild: true, // GUESS

    boostImpulse: 1000,      // GUESS: px per second given by a boost pad
    boostDecay: 3.2,         // GUESS
    boostRetrigger: 0.45,    // GUESS: seconds before the same pad can boost you again
    trapArmDelay: 1,         // WIKI: a fresh bear trap is inactive for 1 second
    trapCooldown: 5,         // WIKI: seconds before a sprung trap works again
    trapStun: 1.5,           // GUESS: the wiki says "a few seconds"

    startResources: { wood: 300, stone: 400, gold: 900, food: 300 }, // GUESS
    roundRestartDelay: 4
  };

  // Hats and accessories. Effects the wiki gives as numbers are WIKI; where it only says
  // "faster", "slower" or "more damage" the size of the effect is a GUESS.
  // Keys: speed (multiplier), taken (damage taken multiplier), regen (hp per second),
  // kbDealt / kbTaken (knockback multipliers), boostImmune, trapDamage, arrowDamage,
  // buildingDamage: { weaponType: multiplier }, weaponDamage: { weaponType: multiplier }.
  TR.HATS = {
    none:     { name: 'No hat', note: '' },
    marlou:   { name: 'Marlou Hat', note: '10% faster', speed: 1.10 },                                  // WIKI
    clown:    { name: 'Clown Hat', note: 'Much faster, take 2.5x damage', speed: 1.30, taken: 2.5 },     // taken WIKI, speed GUESS
    knight:   { name: "Knight's Helmet", note: '40% less damage, slower', taken: 0.6, speed: 0.85 },    // taken WIKI, speed GUESS
    bandage:  { name: 'Bandage', note: 'Heals about 1 per second', regen: 1 },                           // WIKI
    circuit:  { name: 'Short-Circuit Hat', note: 'Boost pads do not affect you', boostImmune: true },    // WIKI
    spring:   { name: 'Spring Cap', note: 'More knockback, slower', kbDealt: 1.4, speed: 0.9 },          // GUESS sizes
    anvil:    { name: 'Anvil Hat', note: 'Heavy and protected, slower', taken: 0.8, kbTaken: 0.05, speed: 0.8 }, // weight x20 WIKI, rest GUESS
    trapper:  { name: "Trapper's Hat", note: 'Bear traps hit harder', trapDamage: 1.5 },                 // GUESS size
    arrow:    { name: 'Arrow Hat', note: 'Bows do more damage', arrowDamage: 1.25 },                     // GUESS size
    pot:      { name: 'Broken Pot', note: 'Hammers wreck buildings, slower', speed: 0.9, buildingDamage: { hammer: 2 } } // GUESS sizes
  };
  TR.ACCESSORIES = {
    none:     { name: 'No accessory', note: '' },
    dragonic: { name: 'Dragonic Wings', note: 'Swords and katanas +10% damage', weaponDamage: { sword: 1.1, katana: 1.1 } }, // WIKI
    dark:     { name: 'Dark Wings', note: 'Daggers +10% damage', weaponDamage: { daggers: 1.1 } },                           // WIKI
    demon:    { name: 'Demon Wings', note: 'Axes +20% damage', weaponDamage: { axe: 1.2 } },                                 // WIKI
    baby:     { name: 'Baby Wings', note: 'Spears +20% damage', weaponDamage: { spear: 1.2 } },                              // WIKI
    angel:    { name: 'Angel Wings', note: 'Heals about 3 per second', regen: 3 }                                            // WIKI
  };

  // Gear tier -> food item used at that tier (GUESS: pairing is ours, heal values are WIKI).
  TR.FOOD_BY_TIER = { stone: 'cookie', golden: 'croissant', ruby: 'waffle', amethyst: 'cake', sapphire: 'cake' };
  TR.TIERS = ['stone', 'golden', 'ruby', 'amethyst', 'sapphire'];
  TR.WEAPON_TYPES = ['sword', 'daggers', 'katana', 'spear', 'hammer', 'axe'];
  TR.SECONDARIES = ['shield', 'bow', 'none'];
  TR.PADS = ['boost', 'trap', 'heal'];
  // Hotbar order. Slots follow the order the game unlocks items as you age.
  TR.SLOTS = ['weapon', 'secondary', 'food', 'wall', 'spike', 'door', 'pad'];
})(typeof globalThis !== 'undefined' ? globalThis : this);
