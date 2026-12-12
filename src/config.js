// Tunable rules for the training arena.
// Numbers marked WIKI come from the community wiki. Numbers marked GUESS are placeholders:
// the wiki does not publish them, so adjust them until the arena feels like the real thing.
(function (root) {
  'use strict';
  var TR = root.TR = root.TR || {};

  TR.CONFIG = {
    tickRate: 60,            // simulation steps per second
    arenaSize: 1500,         // GUESS: side of the square arena, px

    playerHp: 100,           // WIKI
    playerRadius: 30,        // GUESS
    baseSpeed: 350,          // WIKI: tamer speed in the wiki's own units
    speedScale: 0.8,         // GUESS: wiki speed units -> px per second
    moveAccel: 14,           // GUESS: how quickly movement reaches full speed

    meleeArcDeg: 110,        // GUESS: total width of a swing
    meleeReachBonus: 8,      // GUESS: added to the weapon's wiki range
    hitDelay: 0.08,          // GUESS: seconds between click and the hit landing
    knockbackScale: 3.0,     // GUESS: wiki knockback -> px per second impulse
    knockbackDecay: 7,       // GUESS

    spikeRadius: 38,         // GUESS
    wallRadius: 40,          // GUESS
    placeGap: 4,             // GUESS: gap between you and what you place
    placeOverlapTolerance: 8,// GUESS: how far a new building may overlap a player
    spikeTick: 0.15,         // WIKI: spike page trivia says 0.15s, the info card says 0.1s
    spikeContactMargin: 6,   // GUESS: how close counts as touching a spike
    buildReload: 0.1,        // WIKI: spike reload
    returnToWeaponAfterBuild: true, // GUESS

    startResources: { wood: 300, stone: 400, gold: 900, food: 300 }, // GUESS
    roundRestartDelay: 4
  };

  // Gear tier -> food item used at that tier (GUESS: pairing is ours, heal values are WIKI).
  TR.FOOD_BY_TIER = { stone: 'cookie', golden: 'croissant', ruby: 'waffle', amethyst: 'cake', sapphire: 'cake' };
  TR.TIERS = ['stone', 'golden', 'ruby', 'amethyst', 'sapphire'];
  TR.WEAPON_TYPES = ['sword', 'daggers', 'katana', 'spear', 'hammer', 'axe'];
})(typeof globalThis !== 'undefined' ? globalThis : this);
