// Deterministic fixed-step combat simulation. No rendering, no DOM: runs in the browser and in Node.
(function (root) {
  'use strict';
  var TR = root.TR = root.TR || {};

  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  TR.rng = mulberry32;

  function angDiff(a, b) {
    var d = a - b;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return d;
  }
  TR.angDiff = angDiff;

  function pickTier(table, tier) {
    if (table[tier]) return table[tier];
    var order = TR.TIERS, i = order.indexOf(tier);
    for (var k = i; k < order.length; k++) if (table[order[k]]) return table[order[k]];
    for (var j = i; j >= 0; j--) if (table[order[j]]) return table[order[j]];
    return table[Object.keys(table)[0]];
  }

  var BUILD_KINDS = { wall: 1, spike: 1, door: 1, pad: 1 };

  function computeMods(wtype, hat, acc) {
    var H = TR.HATS[hat] || TR.HATS.none, AC = TR.ACCESSORIES[acc] || TR.ACCESSORIES.none;
    return {
      speed: (H.speed || 1) * (AC.speed || 1),
      taken: (H.taken || 1) * (AC.taken || 1),
      regen: (H.regen || 0) + (AC.regen || 0),
      kbDealt: H.kbDealt || 1,
      kbTaken: H.kbTaken || 1,
      boostImmune: !!H.boostImmune,
      trapDamage: H.trapDamage || 1,
      arrowDamage: H.arrowDamage || 1,
      weaponDamage: (AC.weaponDamage && AC.weaponDamage[wtype]) || 1,
      buildingDamage: (H.buildingDamage && H.buildingDamage[wtype]) || 1
    };
  }
  var FLAT = { boost: 1, trap: 1, heal: 1 };

  // loadout: { weapon, tier, secondary: 'shield'|'bow'|'none', pad: 'boost'|'trap'|'heal', hat, acc, infinite }
  function Sim(opts) {
    opts = opts || {};
    this.cfg = Object.assign({}, TR.CONFIG, opts.config || {});
    this.dt = 1 / this.cfg.tickRate;
    this.tick = 0;
    this.time = 0;
    this.buildings = [];
    this.arrows = [];
    this.events = [];
    this.nextId = 1;
    this.winner = -1;
    this.over = false;
    this.spikeTickEvery = Math.max(1, Math.round(this.cfg.spikeTick * this.cfg.tickRate));
    var A = this.cfg.arenaSize;
    var loadouts = opts.loadouts || [{}, {}];
    this.players = [
      this._makePlayer(0, loadouts[0], A * 0.5 - 280, A * 0.5, 0),
      this._makePlayer(1, loadouts[1], A * 0.5 + 280, A * 0.5, Math.PI)
    ];
    // Natural cover, mirrored through the centre so neither side is favoured. Solid, cannot be broken.
    // Layout is my own; the real maps have rocks and trees that get used as the back of a trap.
    if (opts.obstacles !== false) {
      var OB = [[0, -260, 50, 'rock'], [-380, -340, 44, 'tree'], [380, -360, 50, 'rock'], [-560, 0, 44, 'tree'], [-180, -600, 44, 'tree'], [-660, -560, 50, 'rock']]; // sizes MEASURED in the live game
      for (var oi = 0; oi < OB.length; oi++) for (var sg = -1; sg <= 1; sg += 2) {
        this.buildings.push({ id: this.nextId++, kind: OB[oi][3], slot: 'none', owner: -1, tier: 'none', x: A * 0.5 + sg * OB[oi][0], y: A * 0.5 + sg * OB[oi][1], r: OB[oi][2],
          hp: Infinity, maxHp: Infinity, damage: 0, dir: 0, born: 0, hurt: 0, open: false, ready: 0, lastBoost: [-9, -9], healT: 0 });
      }
    }
  }

  Sim.prototype._makePlayer = function (idx, lo, x, y, aim) {
    lo = lo || {};
    var tier = lo.tier || 'sapphire';
    var wtype = lo.weapon || 'sword';
    var sec = lo.secondary || 'none';
    var padType = lo.pad || 'boost';
    var hat = TR.HATS[lo.hat] ? lo.hat : 'none', acc = TR.ACCESSORIES[lo.acc] ? lo.acc : 'none';
    var H = TR.HATS[hat], AC = TR.ACCESSORIES[acc];
    var res = this.cfg.startResources;
    var mod = computeMods(wtype, hat, acc);
    return {
      idx: idx, x: x, y: y, r: this.cfg.playerRadius,
      vx: 0, vy: 0, kx: 0, ky: 0, bx: 0, by: 0, mvx: 0, mvy: 0,
      hp: this.cfg.playerHp, alive: true, aim: aim,
      item: 'weapon', prevUse: false, stun: 0,
      cd: { weapon: 0, secondary: 0, food: 0, build: 0 },
      swing: null, swingAnim: 0,
      weaponType: wtype, tier: tier, hat: hat, acc: acc, mod: mod,
      weapon: pickTier(TR.STATS.weapons[wtype], tier),
      secondaryType: sec,
      bow: pickTier(TR.STATS.bows, tier),
      shield: pickTier(TR.STATS.shields, tier),
      spike: (function (sp) { sp = Object.assign({}, sp); sp.hp = Math.round(sp.hp * TR.CONFIG.spikeHpScale); return sp; })(pickTier(TR.STATS.spikes, tier)),
      wall: pickTier(TR.STATS.walls, tier),
      door: pickTier(TR.STATS.doors, tier),
      padType: padType,
      pad: TR.STATS.pads[padType] || TR.STATS.pads.boost,
      // Mushroom Soup, wiki Food page: heals 12 at once, then 8 per tick for 6 ticks; reload 0.35s; costs 18 food.
      // (The wiki's data module says 9 and 9 instead; the page values are used.)
      food: { name: 'Mushroom Soup', heal: 12, healOt: 8, otTicks: 6, reload: 0.35, speed: 60, cost: 18 },
      res: { wood: res.wood, stone: res.stone, gold: res.gold, food: res.food },
      infinite: lo.infinite !== false,
      count: { spike: 0, wall: 0, door: 0, pad: 0 },
      stats: { dealt: 0, spikeDealt: 0, healed: 0, placed: 0, swings: 0, hits: 0, blocked: 0 },
      lastHurtBy: ''
    };
  };

  // Swap hat and accessory mid-round, as the in-game shop allows.
  Sim.prototype.setGear = function (idx, hat, acc) {
    var p = this.players[idx];
    if (TR.HATS[hat]) p.hat = hat;
    if (TR.ACCESSORIES[acc]) p.acc = acc;
    p.mod = computeMods(p.weaponType, p.hat, p.acc);
  };

  Sim.prototype.itemSpeed = function (p) {
    switch (p.item) {
      case 'weapon': return p.weapon.speed;
      case 'secondary': return p.secondaryType === 'bow' ? p.bow.speed : p.secondaryType === 'shield' ? p.shield.speed : p.weapon.speed;
      case 'food': return p.food.speed;
      default: return p[p.item] ? p[p.item].speed : 60;
    }
  };

  Sim.prototype.moveSpeed = function (p) {
    return this.cfg.baseSpeed * this.cfg.speedScale * this.itemSpeed(p) / 100 * p.mod.speed;
  };

  Sim.prototype.buildRadius = function (kind) {
    var c = this.cfg;
    return kind === 'spike' ? c.spikeRadius : kind === 'wall' ? c.wallRadius : kind === 'door' ? c.doorRadius : c.padRadius;
  };

  Sim.prototype.canAfford = function (p, kind) {
    var st = p[kind];
    if (!st || p.count[kind] >= st.max) return false;
    if (p.infinite) return true;
    return p.res.wood >= st.cost.wood && p.res.stone >= st.cost.stone && p.res.gold >= st.cost.gold;
  };

  // Does building b block player idx from walking through it?
  Sim.prototype.solidFor = function (b, idx) {
    if (FLAT[b.kind]) return false;
    if (b.kind === 'door') return b.owner !== idx && !b.open;
    return true;
  };

  // Where a building of `kind` would land if player p placed it at `angle`; null if not allowed.
  Sim.prototype.placement = function (p, kind, angle) {
    if (!this.canAfford(p, kind)) return null;
    var R = this.buildRadius(kind), c = this.cfg;
    var d = p.r + R + c.placeGap;
    var x = p.x + Math.cos(angle) * d, y = p.y + Math.sin(angle) * d;
    if (x < R || y < R || x > c.arenaSize - R || y > c.arenaSize - R) return null;
    for (var i = 0; i < this.buildings.length; i++) {
      var b = this.buildings[i];
      // spikes keep their full outer size apart from each other; everything else uses the solid radius
      var dx = b.x - x, dy = b.y - y, rr = (kind === 'spike' && b.kind === 'spike') ? c.spikeSpace * 2 - 1 : b.r + R - 1;
      if (dx * dx + dy * dy < rr * rr) return null;
    }
    if (kind !== 'pad' && !c.placeOnPlayers) {
      for (var k = 0; k < 2; k++) {
        var q = this.players[k];
        if (!q.alive) continue;
        var ex = q.x - x, ey = q.y - y, lim = q.r + R - c.placeOverlapTolerance;
        if (ex * ex + ey * ey < lim * lim) return null;
      }
    }
    return { x: x, y: y, r: R };
  };

  Sim.prototype._place = function (p, kind) {
    var pos = this.placement(p, kind, p.aim);
    if (!pos) { this.events.push({ type: 'denied', who: p.idx }); return false; }
    var st = p[kind];
    if (!p.infinite) { p.res.wood -= st.cost.wood; p.res.stone -= st.cost.stone; p.res.gold -= st.cost.gold; }
    p.count[kind]++;
    p.stats.placed++;
    var realKind = kind === 'pad' ? p.padType : kind;
    this.buildings.push({
      id: this.nextId++, kind: realKind, slot: kind, owner: p.idx, tier: p.tier, x: pos.x, y: pos.y, r: pos.r,
      hp: st.hp, maxHp: st.hp, damage: st.damage || 0, dir: p.aim, born: this.time, hurt: 0,
      open: false, ready: this.time + (realKind === 'trap' ? this.cfg.trapArmDelay : 0), lastBoost: [-9, -9], healT: 0
    });
    this.events.push({ type: 'place', who: p.idx, kind: realKind, x: pos.x, y: pos.y });
    return true;
  };

  // from: {x, y} of whatever is doing the damage, used for shield facing. May be null.
  Sim.prototype._damagePlayer = function (t, amount, source, byIdx, from) {
    if (!t.alive || amount <= 0) return 0;
    var c = this.cfg, blocked = false;
    if ((source === 'melee' || source === 'arrow') && from && t.item === 'secondary' && t.secondaryType === 'shield') {
      var a = Math.atan2(from.y - t.y, from.x - t.x);
      if (Math.abs(angDiff(a, t.aim)) <= c.shieldArcDeg * Math.PI / 360) { amount *= 1 - t.shield.protection; blocked = true; t.stats.blocked++; }
    }
    amount *= t.mod.taken;
    amount = Math.round(amount * 10) / 10;
    t.hp -= amount;
    t.lastHurtBy = source;
    var by = this.players[byIdx];
    by.stats.dealt += amount;
    if (source === 'spike') by.stats.spikeDealt += amount;
    this.events.push({ type: 'hurt', who: t.idx, x: t.x, y: t.y, amount: amount, source: source, blocked: blocked });
    if (t.hp <= 0.0001) {
      t.hp = 0; t.alive = false;
      this.over = true; this.winner = byIdx;
      this.events.push({ type: 'death', who: t.idx, x: t.x, y: t.y, source: source });
    }
    return amount;
  };

  Sim.prototype._damageBuilding = function (i, amount) {
    var b = this.buildings[i];
    b.hp -= amount; b.hurt = 0.15;
    if (b.hp <= 0) {
      this.players[b.owner].count[b.slot]--;
      this.events.push({ type: 'break', x: b.x, y: b.y, kind: b.kind });
      this.buildings.splice(i, 1);
    }
  };

  // st: { range, damage, building, knockback } — a weapon or a shield bash
  Sim.prototype._resolveSwing = function (p, st, dmgMul, bldMul) {
    var c = this.cfg;
    var reach = p.r + st.range + c.meleeReachBonus;
    var half = c.meleeArcDeg * Math.PI / 360;
    var foe = this.players[1 - p.idx];
    if (foe.alive) {
      var dx = foe.x - p.x, dy = foe.y - p.y, d = Math.sqrt(dx * dx + dy * dy) || 0.001;
      if (d - foe.r <= reach && Math.abs(angDiff(Math.atan2(dy, dx), p.aim)) <= half + Math.asin(Math.min(1, foe.r / d))) {
        var kb = st.knockback * c.knockbackScale * p.mod.kbDealt * foe.mod.kbTaken;
        foe.kx += dx / d * kb; foe.ky += dy / d * kb;
        p.stats.hits++;
        this._damagePlayer(foe, st.damage * dmgMul, 'melee', p.idx, p);
      }
    }
    for (var i = this.buildings.length - 1; i >= 0; i--) {
      var b = this.buildings[i];
      var bx = b.x - p.x, by = b.y - p.y, bd = Math.sqrt(bx * bx + by * by) || 0.001;
      if (bd - b.r <= reach && Math.abs(angDiff(Math.atan2(by, bx), p.aim)) <= half + Math.asin(Math.min(1, b.r / bd))) {
        this._damageBuilding(i, (st.building + (c.buildingHitAddsDamage && st.damage ? st.damage : 0)) * bldMul);
      }
    }
  };

  Sim.prototype._stepArrows = function () {
    var c = this.cfg, dt = this.dt;
    for (var i = this.arrows.length - 1; i >= 0; i--) {
      var a = this.arrows[i], steps = 3, dead = false;
      for (var s = 0; s < steps && !dead; s++) {
        a.x += a.vx * dt / steps; a.y += a.vy * dt / steps;
        a.left -= Math.sqrt(a.vx * a.vx + a.vy * a.vy) * dt / steps;
        if (a.left <= 0 || a.x < 0 || a.y < 0 || a.x > c.arenaSize || a.y > c.arenaSize) { dead = true; break; }
        var foe = this.players[1 - a.owner];
        if (foe.alive) {
          var dx = foe.x - a.x, dy = foe.y - a.y, lim = foe.r + c.arrowRadius;
          if (dx * dx + dy * dy <= lim * lim) {
            this._damagePlayer(foe, a.damage, 'arrow', a.owner, { x: a.x - a.vx, y: a.y - a.vy });
            dead = true; break;
          }
        }
        for (var j = this.buildings.length - 1; j >= 0; j--) {
          var b = this.buildings[j];
          if (FLAT[b.kind] || (b.kind === 'door' && (b.owner === a.owner || b.open))) continue;
          var ex = b.x - a.x, ey = b.y - a.y, bl = b.r + c.arrowRadius;
          if (ex * ex + ey * ey <= bl * bl) { this._damageBuilding(j, a.building); dead = true; break; }
        }
      }
      if (dead) this.arrows.splice(i, 1);
    }
  };

  // inputs: [{ mx, my, aim, select, use }, ...] one per player
  Sim.prototype.step = function (inputs) {
    if (this.over) return;
    var c = this.cfg, dt = this.dt, i, p, inp;
    this.events.length = 0;

    for (i = 0; i < 2; i++) {
      p = this.players[i]; inp = inputs[i] || {};
      if (!p.alive) continue;
      p.cd.weapon = Math.max(0, p.cd.weapon - dt);
      p.cd.secondary = Math.max(0, p.cd.secondary - dt);
      p.cd.food = Math.max(0, p.cd.food - dt);
      p.cd.build = Math.max(0, p.cd.build - dt);
      if (p.swingAnim > 0) p.swingAnim = Math.max(0, p.swingAnim - dt);
      if (p.hot && p.hot.left > 0) {
        p.hot.t -= dt;
        if (p.hot.t <= 0) {
          p.hot.t += c.foodOtInterval; p.hot.left--;
          var h0 = p.hp; p.hp = Math.min(c.playerHp, p.hp + p.hot.amount); p.stats.healed += p.hp - h0;
          if (p.hp > h0) this.events.push({ type: 'eat', who: i, x: p.x, y: p.y, amount: p.hp - h0, ot: true });
        }
      }
      if (p.mod.regen > 0 && p.hp < c.playerHp) p.hp = Math.min(c.playerHp, p.hp + p.mod.regen * dt);
      if (p.stun > 0) { p.stun = Math.max(0, p.stun - dt); p.prevUse = false; continue; }

      if (typeof inp.aim === 'number' && isFinite(inp.aim)) p.aim = inp.aim;
      var sel = inp.select;
      if (sel && sel !== p.item && (sel === 'weapon' || sel === 'food' || BUILD_KINDS[sel] || (sel === 'secondary' && p.secondaryType !== 'none'))) p.item = sel;

      // quick use: the bound key itself places the building or eats, toward the cursor, without
      // taking the weapon out of your hand (seen in the player's recording: spikes appear while daggers stay held)
      var quick = inp.quick;
      if (quick && BUILD_KINDS[quick]) {
        if (p.cd.build <= 0 && this._place(p, quick)) p.cd.build = c.buildReload;
      } else if (quick === 'food' && p.cd.food <= 0 && p.hp < c.playerHp && (p.infinite || p.res.food >= p.food.cost)) {
        if (!p.infinite) p.res.food -= p.food.cost;
        var qb = p.hp;
        p.hp = Math.min(c.playerHp, p.hp + p.food.heal);
        p.stats.healed += p.hp - qb;
        p.cd.food = p.food.reload;
        this.events.push({ type: 'eat', who: i, x: p.x, y: p.y, amount: p.hp - qb });
      }
      var use = !!inp.use, pressed = use && !p.prevUse;
      p.prevUse = use;
      if (p.item === 'weapon') {
        if (use && p.cd.weapon <= 0) {
          p.cd.weapon = p.weapon.reload;
          p.swing = { t: c.hitDelay, kind: 'weapon' };
          p.swingAnim = Math.min(0.28, p.weapon.reload);
          p.stats.swings++;
          this.events.push({ type: 'swing', who: i });
        }
      } else if (p.item === 'secondary') {
        if (use && p.cd.secondary <= 0) {
          if (p.secondaryType === 'bow') {
            if (p.infinite || p.res.wood >= p.bow.wood) {
              if (!p.infinite) p.res.wood -= p.bow.wood;
              p.cd.secondary = p.bow.reload;
              var ca = Math.cos(p.aim), sa = Math.sin(p.aim);
              this.arrows.push({ x: p.x + ca * (p.r + 4), y: p.y + sa * (p.r + 4), vx: ca * c.arrowSpeed, vy: sa * c.arrowSpeed,
                owner: i, damage: p.bow.damage * p.mod.arrowDamage, building: p.bow.building, left: c.arrowRange });
              this.events.push({ type: 'shoot', who: i });
            }
          } else if (p.secondaryType === 'shield') {
            p.cd.secondary = p.shield.reload;
            p.swing = { t: c.hitDelay, kind: 'shield' };
            p.swingAnim = 0.2;
          }
        }
      } else if (p.item === 'food') {
        if (use && p.cd.food <= 0 && p.hp < c.playerHp && (p.infinite || p.res.food >= p.food.cost)) {
          if (!p.infinite) p.res.food -= p.food.cost;
          var before = p.hp;
          p.hp = Math.min(c.playerHp, p.hp + p.food.heal);
          p.stats.healed += p.hp - before;
          p.cd.food = p.food.reload;
          if (p.food.healOt) p.hot = { left: p.food.otTicks, amount: p.food.healOt, t: c.foodOtInterval }; // eating again restarts it (GUESS)
          this.events.push({ type: 'eat', who: i, x: p.x, y: p.y, amount: p.hp - before });
          if (c.foodRevertsToWeapon) p.item = 'weapon'; // player report: the game puts your weapon back in hand after you eat
        }
      } else if (pressed && p.cd.build <= 0) {
        if (this._place(p, p.item)) {
          p.cd.build = c.buildReload;
          if (c.returnToWeaponAfterBuild) p.item = 'weapon';
        }
      }
      if (p.swing) {
        p.swing.t -= dt;
        if (p.swing.t <= 0) {
          var kind = p.swing.kind;
          p.swing = null;
          if (kind === 'shield') this._resolveSwing(p, p.shield, 1, 1);
          else this._resolveSwing(p, p.weapon, p.mod.weaponDamage, p.mod.buildingDamage);
          if (this.over) break;
        }
      }
    }
    if (!this.over) this._stepArrows();

    // movement
    for (i = 0; i < 2; i++) {
      p = this.players[i]; inp = inputs[i] || {};
      if (!p.alive) continue;
      var mx = p.stun > 0 ? 0 : +inp.mx || 0, my = p.stun > 0 ? 0 : +inp.my || 0, ml = Math.sqrt(mx * mx + my * my);
      var sp = this.moveSpeed(p), tx = 0, ty = 0;
      if (ml > 0.001) { var s = Math.min(1, ml) / ml; tx = mx * s * sp; ty = my * s * sp; }
      var k = Math.min(1, c.moveAccel * dt);
      p.vx += (tx - p.vx) * k; p.vy += (ty - p.vy) * k;
      var decay = Math.exp(-c.knockbackDecay * dt), bdecay = Math.exp(-c.boostDecay * dt);
      p.kx *= decay; p.ky *= decay; p.bx *= bdecay; p.by *= bdecay;
      p._ox = p.x; p._oy = p.y;
      p.x += (p.vx + p.kx + p.bx) * dt; p.y += (p.vy + p.ky + p.by) * dt;
    }

    // doors open while anyone stands on them
    var n, b;
    for (n = 0; n < this.buildings.length; n++) {
      b = this.buildings[n];
      if (b.hurt > 0) b.hurt -= dt;
      if (b.kind !== 'door') continue;
      var open = false;
      for (i = 0; i < 2; i++) {
        p = this.players[i];
        if (!p.alive) continue;
        var ddx = p.x - b.x, ddy = p.y - b.y, dl = b.r + p.r - 4;
        if (ddx * ddx + ddy * ddy < dl * dl && (b.owner === i || b.open)) open = true;
      }
      b.open = open;
    }

    // collisions
    var a = this.players[0], b2 = this.players[1];
    for (var iter = 0; iter < 4; iter++) {
      if (a.alive && b2.alive) {
        var dx = b2.x - a.x, dy = b2.y - a.y, d = Math.sqrt(dx * dx + dy * dy), min = a.r + b2.r;
        if (d < min) {
          if (d < 0.001) { dx = 1; dy = 0; d = 1; }
          var push = (min - d) / 2;
          a.x -= dx / d * push; a.y -= dy / d * push;
          b2.x += dx / d * push; b2.y += dy / d * push;
        }
      }
      for (i = 0; i < 2; i++) {
        p = this.players[i];
        if (!p.alive) continue;
        for (var j = 0; j < this.buildings.length; j++) {
          var bb = this.buildings[j];
          if (!this.solidFor(bb, i)) continue;
          var ex = p.x - bb.x, ey = p.y - bb.y, lim = p.r + bb.r;
          var e2 = ex * ex + ey * ey;
          if (e2 < lim * lim) {
            var e = Math.sqrt(e2);
            if (e < 0.001) { ex = 1; ey = 0; e = 1; }
            p.x = bb.x + ex / e * lim; p.y = bb.y + ey / e * lim;
          }
        }
        p.x = Math.min(c.arenaSize - p.r, Math.max(p.r, p.x));
        p.y = Math.min(c.arenaSize - p.r, Math.max(p.r, p.y));
      }
    }
    for (i = 0; i < 2; i++) {
      p = this.players[i];
      if (!p.alive) continue;
      p.mvx = (p.x - p._ox) / dt; p.mvy = (p.y - p._oy) / dt;
    }

    this.tick++;
    this.time = this.tick * dt;

    // pads
    for (n = this.buildings.length - 1; n >= 0 && !this.over; n--) {
      b = this.buildings[n];
      if (!FLAT[b.kind]) continue;
      for (i = 0; i < 2 && !this.over; i++) {
        p = this.players[i];
        if (!p.alive) continue;
        var px = p.x - b.x, py = p.y - b.y, on = px * px + py * py <= (b.r + 4) * (b.r + 4);
        if (!on) continue;
        if (b.kind === 'boost') {
          if (!p.mod.boostImmune && this.time - b.lastBoost[i] >= c.boostRetrigger) {
            b.lastBoost[i] = this.time;
            p.bx = Math.cos(b.dir) * c.boostImpulse; p.by = Math.sin(b.dir) * c.boostImpulse;
            this.events.push({ type: 'boost', who: i, x: b.x, y: b.y });
          }
        } else if (b.kind === 'trap') {
          if (i !== b.owner && this.time >= b.ready) {
            b.ready = this.time + c.trapCooldown;
            p.stun = c.trapStun; p.vx = p.vy = 0;
            this.events.push({ type: 'trap', who: i, x: b.x, y: b.y });
            this._damagePlayer(p, b.damage * this.players[b.owner].mod.trapDamage, 'trap', b.owner, null);
          }
        } else if (b.kind === 'heal') {
          if (i === b.owner && this.time >= b.healT && p.hp < c.playerHp) {
            b.healT = this.time + p.pad.reload;
            var hb = p.hp;
            p.hp = Math.min(c.playerHp, p.hp + p.pad.heal);
            p.stats.healed += p.hp - hb;
            this.events.push({ type: 'eat', who: i, x: p.x, y: p.y, amount: p.hp - hb });
          }
        }
      }
    }

    // spike damage, on a shared clock
    if (!this.over && this.tick % this.spikeTickEvery === 0) {
      for (i = 0; i < 2 && !this.over; i++) {
        p = this.players[i];
        if (!p.alive) continue;
        var total = 0;
        for (n = 0; n < this.buildings.length; n++) {
          var sb = this.buildings[n];
          if (sb.kind !== 'spike' || sb.owner === i) continue;
          var sx = p.x - sb.x, sy = p.y - sb.y, sl = p.r + sb.r + c.spikeContactMargin;
          if (sx * sx + sy * sy <= sl * sl) total += sb.damage;
        }
        if (total > 0) this._damagePlayer(p, total, 'spike', 1 - i, null);
      }
    }
  };

  // How much room player `idx` (radius r) would have at (x, y). Flood-fills a local grid; `escaped`
  // is true when the fill reaches the edge of the window, i.e. the player is not enclosed.
  // `extra` is an optional hypothetical solid building {x, y, r}, or an array of them.
  Sim.prototype.freedom = function (x, y, r, extra, idx) {
    var STEP = 6, HALF = 26, N = HALF * 2 + 1, c = this.cfg;
    var near = [], i;
    var span = HALF * STEP + 90;
    for (i = 0; i < this.buildings.length; i++) {
      var b = this.buildings[i];
      if (!this.solidFor(b, idx)) continue;
      if (Math.abs(b.x - x) < span && Math.abs(b.y - y) < span) near.push(b);
    }
    if (extra) { if (Array.isArray(extra)) for (i = 0; i < extra.length; i++) near.push(extra[i]); else near.push(extra); }
    var A = c.arenaSize, slack = 3;
    function free(px, py) {
      if (px < r - slack || py < r - slack || px > A - r + slack || py > A - r + slack) return false;
      for (var k = 0; k < near.length; k++) {
        var q = near[k], dx = q.x - px, dy = q.y - py, lim = q.r + r - slack;
        if (dx * dx + dy * dy < lim * lim) return false;
      }
      return true;
    }
    // A building that overlaps the player slightly would be resolved by collision, so test from
    // where the player would be pushed to, not from a grid cell that may be an isolated sliver.
    for (var it = 0; it < 8; it++) {
      var moved = false;
      for (var m = 0; m < near.length; m++) {
        var nb = near[m], ex = x - nb.x, ey = y - nb.y, need = nb.r + r - slack + 0.5, el = Math.sqrt(ex * ex + ey * ey);
        if (el < need) { if (el < 0.01) { ex = 1; ey = 0; el = 1; } x = nb.x + ex / el * need; y = nb.y + ey / el * need; moved = true; }
      }
      x = Math.max(r, Math.min(A - r, x)); y = Math.max(r, Math.min(A - r, y));
      if (!moved) break;
    }
    var seen = new Uint8Array(N * N), stack = [], cells = 0, escaped = false;
    // Start from the free cell nearest the centre. The centre itself can be blocked when a building
    // overlaps the player slightly; collision would push them to the nearest open spot.
    var found = false;
    for (var ring = 0; ring <= 3 && !found; ring++) {
      var bestD = Infinity, bgx = 0, bgy = 0;
      for (var oy = -ring; oy <= ring; oy++) for (var ox = -ring; ox <= ring; ox++) {
        if (Math.max(Math.abs(ox), Math.abs(oy)) !== ring) continue;
        var dd = ox * ox + oy * oy;
        if (dd < bestD && free(x + ox * STEP, y + oy * STEP)) { bestD = dd; bgx = HALF + ox; bgy = HALF + oy; found = true; }
      }
      if (found) { seen[bgy * N + bgx] = 1; stack.push(bgx, bgy); }
    }
    // nowhere to stand at all: the layout is not one the player can be in, so it is not a trap
    // nowhere at all to stand: fully pinned between solids, which is the tightest trap there is
    if (!found) return { escaped: false, cells: 0, pinned: true };
    while (stack.length) {
      var cy = stack.pop(), cx = stack.pop();
      cells++;
      if (cx === 0 || cy === 0 || cx === N - 1 || cy === N - 1) { escaped = true; break; }
      for (var d = 0; d < 9; d++) {
        if (d === 4) continue;
        var nx = cx + d % 3 - 1, ny = cy + ((d / 3) | 0) - 1;
        var id = ny * N + nx;
        if (seen[id]) continue;
        seen[id] = 1;
        if (free(x + (nx - HALF) * STEP, y + (ny - HALF) * STEP)) stack.push(nx, ny);
      }
    }
    return { escaped: escaped, cells: cells };
  };

  TR.Sim = Sim;
})(typeof globalThis !== 'undefined' ? globalThis : this);
