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

  // loadout: { weapon: 'sword', tier: 'sapphire', infinite: false, noBuild: false }
  function Sim(opts) {
    opts = opts || {};
    this.cfg = Object.assign({}, TR.CONFIG, opts.config || {});
    this.dt = 1 / this.cfg.tickRate;
    this.tick = 0;
    this.time = 0;
    this.buildings = [];
    this.events = [];
    this.nextId = 1;
    this.winner = -1;
    this.over = false;
    this.spikeTickEvery = Math.max(1, Math.round(this.cfg.spikeTick * this.cfg.tickRate));
    var A = this.cfg.arenaSize;
    var loadouts = opts.loadouts || [{}, {}];
    this.players = [
      this._makePlayer(0, loadouts[0], A * 0.5 - 260, A * 0.5, 0),
      this._makePlayer(1, loadouts[1], A * 0.5 + 260, A * 0.5, Math.PI)
    ];
  }

  Sim.prototype._makePlayer = function (idx, lo, x, y, aim) {
    lo = lo || {};
    var tier = lo.tier || 'sapphire';
    var wtype = lo.weapon || 'sword';
    var res = this.cfg.startResources;
    return {
      idx: idx, x: x, y: y, r: this.cfg.playerRadius,
      vx: 0, vy: 0, kx: 0, ky: 0, mvx: 0, mvy: 0,
      hp: this.cfg.playerHp, alive: true, aim: aim,
      item: 'weapon', prevUse: false,
      cd: { weapon: 0, food: 0, build: 0 },
      swing: null, swingAnim: 0,
      weaponType: wtype, tier: tier,
      weapon: pickTier(TR.STATS.weapons[wtype], tier),
      spike: pickTier(TR.STATS.spikes, tier),
      wall: pickTier(TR.STATS.walls, tier),
      food: TR.STATS.foods[TR.FOOD_BY_TIER[tier] || 'cake'],
      res: { wood: res.wood, stone: res.stone, gold: res.gold, food: res.food },
      infinite: !!lo.infinite,
      count: { spike: 0, wall: 0 },
      stats: { dealt: 0, spikeDealt: 0, healed: 0, placed: 0, swings: 0, hits: 0 },
      lastHurtBy: ''
    };
  };

  Sim.prototype.itemSpeed = function (p) {
    if (p.item === 'weapon') return p.weapon.speed;
    if (p.item === 'food') return p.food.speed;
    if (p.item === 'spike') return p.spike.speed;
    return p.wall.speed;
  };

  Sim.prototype.moveSpeed = function (p) {
    return this.cfg.baseSpeed * this.cfg.speedScale * this.itemSpeed(p) / 100;
  };

  Sim.prototype.buildRadius = function (kind) {
    return kind === 'spike' ? this.cfg.spikeRadius : this.cfg.wallRadius;
  };

  Sim.prototype.canAfford = function (p, kind) {
    var st = p[kind];
    if (p.count[kind] >= st.max) return false;
    if (p.infinite) return true;
    return p.res.wood >= st.cost.wood && p.res.stone >= st.cost.stone && p.res.gold >= st.cost.gold;
  };

  // Where a building of `kind` would land if player p placed it at `angle`; null if not allowed.
  Sim.prototype.placement = function (p, kind, angle, ignoreAfford) {
    if (!ignoreAfford && !this.canAfford(p, kind)) return null;
    var R = this.buildRadius(kind), c = this.cfg;
    var d = p.r + R + c.placeGap;
    var x = p.x + Math.cos(angle) * d, y = p.y + Math.sin(angle) * d;
    if (x < R || y < R || x > c.arenaSize - R || y > c.arenaSize - R) return null;
    for (var i = 0; i < this.buildings.length; i++) {
      var b = this.buildings[i];
      var dx = b.x - x, dy = b.y - y, rr = b.r + R - 1;
      if (dx * dx + dy * dy < rr * rr) return null;
    }
    for (var k = 0; k < 2; k++) {
      var q = this.players[k];
      if (!q.alive) continue;
      var ex = q.x - x, ey = q.y - y, lim = q.r + R - c.placeOverlapTolerance;
      if (ex * ex + ey * ey < lim * lim) return null;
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
    this.buildings.push({ id: this.nextId++, kind: kind, owner: p.idx, x: pos.x, y: pos.y, r: pos.r, hp: st.hp, maxHp: st.hp, damage: st.damage || 0, born: this.time, hurt: 0 });
    this.events.push({ type: 'place', who: p.idx, kind: kind, x: pos.x, y: pos.y });
    return true;
  };

  Sim.prototype._damagePlayer = function (t, amount, source, byIdx) {
    if (!t.alive || amount <= 0) return;
    t.hp -= amount;
    t.lastHurtBy = source;
    var by = this.players[byIdx];
    by.stats.dealt += amount;
    if (source === 'spike') by.stats.spikeDealt += amount;
    this.events.push({ type: 'hurt', who: t.idx, x: t.x, y: t.y, amount: amount, source: source });
    if (t.hp <= 0) {
      t.hp = 0; t.alive = false;
      this.over = true; this.winner = byIdx;
      this.events.push({ type: 'death', who: t.idx, x: t.x, y: t.y, source: source });
    }
  };

  Sim.prototype._resolveSwing = function (p) {
    var c = this.cfg, w = p.weapon;
    var reach = p.r + w.range + c.meleeReachBonus;
    var half = c.meleeArcDeg * Math.PI / 360;
    var foe = this.players[1 - p.idx];
    if (foe.alive) {
      var dx = foe.x - p.x, dy = foe.y - p.y, d = Math.sqrt(dx * dx + dy * dy) || 0.001;
      if (d - foe.r <= reach && Math.abs(angDiff(Math.atan2(dy, dx), p.aim)) <= half + Math.asin(Math.min(1, foe.r / d))) {
        var kb = w.knockback * c.knockbackScale;
        foe.kx += dx / d * kb; foe.ky += dy / d * kb;
        p.stats.hits++;
        this._damagePlayer(foe, w.damage, 'melee', p.idx);
      }
    }
    for (var i = this.buildings.length - 1; i >= 0; i--) {
      var b = this.buildings[i];
      var bx = b.x - p.x, by = b.y - p.y, bd = Math.sqrt(bx * bx + by * by) || 0.001;
      if (bd - b.r <= reach && Math.abs(angDiff(Math.atan2(by, bx), p.aim)) <= half + Math.asin(Math.min(1, b.r / bd))) {
        b.hp -= w.building; b.hurt = 0.15;
        if (b.hp <= 0) this._removeBuilding(i);
      }
    }
  };

  Sim.prototype._removeBuilding = function (i) {
    var b = this.buildings[i];
    this.players[b.owner].count[b.kind]--;
    this.events.push({ type: 'break', x: b.x, y: b.y, kind: b.kind });
    this.buildings.splice(i, 1);
  };

  // inputs: [{ mx, my, aim, select, use }, ...] one per player
  Sim.prototype.step = function (inputs) {
    if (this.over) return;
    var c = this.cfg, dt = this.dt, i, p, inp;
    this.events.length = 0;

    for (i = 0; i < 2; i++) {
      p = this.players[i]; inp = inputs[i] || {};
      if (!p.alive) continue;
      if (typeof inp.aim === 'number' && isFinite(inp.aim)) p.aim = inp.aim;
      if (inp.select && inp.select !== p.item && (inp.select === 'weapon' || inp.select === 'food' || inp.select === 'spike' || inp.select === 'wall')) p.item = inp.select;
      p.cd.weapon = Math.max(0, p.cd.weapon - dt);
      p.cd.food = Math.max(0, p.cd.food - dt);
      p.cd.build = Math.max(0, p.cd.build - dt);
      if (p.swingAnim > 0) p.swingAnim = Math.max(0, p.swingAnim - dt);

      var use = !!inp.use, pressed = use && !p.prevUse;
      p.prevUse = use;
      if (p.item === 'weapon') {
        if (use && p.cd.weapon <= 0) {
          p.cd.weapon = p.weapon.reload;
          p.swing = { t: c.hitDelay };
          p.swingAnim = Math.min(0.28, p.weapon.reload);
          p.stats.swings++;
          this.events.push({ type: 'swing', who: i });
        }
      } else if (p.item === 'food') {
        if (use && p.cd.food <= 0 && p.hp < c.playerHp && (p.infinite || p.res.food >= p.food.cost)) {
          if (!p.infinite) p.res.food -= p.food.cost;
          var before = p.hp;
          p.hp = Math.min(c.playerHp, p.hp + p.food.heal);
          p.stats.healed += p.hp - before;
          p.cd.food = p.food.reload;
          this.events.push({ type: 'eat', who: i, x: p.x, y: p.y, amount: p.hp - before });
        }
      } else if (pressed && p.cd.build <= 0) {
        if (this._place(p, p.item)) {
          p.cd.build = c.buildReload;
          if (c.returnToWeaponAfterBuild) p.item = 'weapon';
        }
      }
      if (p.swing) {
        p.swing.t -= dt;
        if (p.swing.t <= 0) { p.swing = null; this._resolveSwing(p); if (this.over) break; }
      }
    }

    // movement
    for (i = 0; i < 2; i++) {
      p = this.players[i]; inp = inputs[i] || {};
      if (!p.alive) continue;
      var mx = +inp.mx || 0, my = +inp.my || 0, ml = Math.sqrt(mx * mx + my * my);
      var sp = this.moveSpeed(p), tx = 0, ty = 0;
      if (ml > 0.001) { var s = Math.min(1, ml) / ml; tx = mx * s * sp; ty = my * s * sp; }
      var k = Math.min(1, c.moveAccel * dt);
      p.vx += (tx - p.vx) * k; p.vy += (ty - p.vy) * k;
      var decay = Math.exp(-c.knockbackDecay * dt);
      p.kx *= decay; p.ky *= decay;
      p._ox = p.x; p._oy = p.y;
      p.x += (p.vx + p.kx) * dt; p.y += (p.vy + p.ky) * dt;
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
    for (i = 0; i < this.buildings.length; i++) if (this.buildings[i].hurt > 0) this.buildings[i].hurt -= dt;

    // spike damage, on a shared clock
    this.tick++;
    this.time = this.tick * dt;
    if (this.tick % this.spikeTickEvery === 0) {
      for (i = 0; i < 2 && !this.over; i++) {
        p = this.players[i];
        if (!p.alive) continue;
        var total = 0;
        for (var n = 0; n < this.buildings.length; n++) {
          var sb = this.buildings[n];
          if (sb.kind !== 'spike' || sb.owner === i) continue;
          var sx = p.x - sb.x, sy = p.y - sb.y, sl = p.r + sb.r + c.spikeContactMargin;
          if (sx * sx + sy * sy <= sl * sl) total += sb.damage;
        }
        if (total > 0) this._damagePlayer(p, total, 'spike', 1 - i);
      }
    }
  };

  // How much room a circle of radius r at (x, y) has. Flood-fills a local grid; `escaped` is true
  // when the fill reaches the edge of the window, i.e. the circle is not enclosed.
  // `extra` is an optional hypothetical building {x, y, r}.
  Sim.prototype.freedom = function (x, y, r, extra) {
    var STEP = 12, HALF = 13, N = HALF * 2 + 1, c = this.cfg;
    var near = [], i;
    var span = HALF * STEP + 90;
    for (i = 0; i < this.buildings.length; i++) {
      var b = this.buildings[i];
      if (Math.abs(b.x - x) < span && Math.abs(b.y - y) < span) near.push(b);
    }
    if (extra) near.push(extra);
    var A = c.arenaSize, slack = 3;
    function free(px, py) {
      if (px < r - slack || py < r - slack || px > A - r + slack || py > A - r + slack) return false;
      for (var k = 0; k < near.length; k++) {
        var q = near[k], dx = q.x - px, dy = q.y - py, lim = q.r + r - slack;
        if (dx * dx + dy * dy < lim * lim) return false;
      }
      return true;
    }
    var seen = new Uint8Array(N * N), stack = [], cells = 0, escaped = false;
    // seed from the centre cell, or its neighbours if the centre itself is wedged
    var seeds = [[HALF, HALF], [HALF + 1, HALF], [HALF - 1, HALF], [HALF, HALF + 1], [HALF, HALF - 1]];
    for (i = 0; i < seeds.length; i++) {
      var gx = seeds[i][0], gy = seeds[i][1];
      if (free(x + (gx - HALF) * STEP, y + (gy - HALF) * STEP)) { seen[gy * N + gx] = 1; stack.push(gx, gy); break; }
    }
    while (stack.length) {
      var cy = stack.pop(), cx = stack.pop();
      cells++;
      if (cx === 0 || cy === 0 || cx === N - 1 || cy === N - 1) { escaped = true; break; }
      for (var d = 0; d < 4; d++) {
        var nx = cx + (d === 0 ? 1 : d === 1 ? -1 : 0), ny = cy + (d === 2 ? 1 : d === 3 ? -1 : 0);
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
