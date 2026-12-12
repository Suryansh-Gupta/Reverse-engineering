// Training bot. It plays through the same inputs a human has: move, aim, select item, use.
(function (root) {
  'use strict';
  var TR = root.TR = root.TR || {};
  var angDiff = TR.angDiff;

  // reaction: seconds the bot's view of you lags behind. aimErr: radians of aim wobble.
  // hesitate: extra seconds before swinging once in range. actionDelay: seconds between build steps.
  // plan: trap-planner checks per second (0 = never looks for traps). angles: placements tried per check.
  // bait: lays spike pairs in your path. flank: repositions to close a trap. kite: backs off between swings.
  // double: looks for two-spike closes and positions for them.
  // pin: seconds between offensive spikes placed against you in melee range (0 = never).
  // predict: how much it leads your movement (0..1). dodge: steers around your spikes this far out.
  TR.DIFFICULTY = {
    easy:    { label: 'Easy', double: false, pin: 0,    reaction: 0.36, aimErr: 0.40, hesitate: [0.25, 0.65], actionDelay: 0.30, plan: 0,  angles: 0,  bait: 0,   flank: false, kite: 0,   predict: 0,   healAt: 28, healTo: 60,  healDelay: 0.7,  strafe: 0,   dodge: 0,  breakout: false },
    medium:  { label: 'Medium', double: false, pin: 0,  reaction: 0.24, aimErr: 0.20, hesitate: [0.10, 0.35], actionDelay: 0.20, plan: 2,  angles: 16, bait: 0.25, flank: false, kite: 0.2, predict: 0.3, healAt: 40, healTo: 75,  healDelay: 0.4,  strafe: 0.4, dodge: 6,  breakout: true },
    hard:    { label: 'Hard', double: true, pin: 1.5,    reaction: 0.15, aimErr: 0.10, hesitate: [0.03, 0.16], actionDelay: 0.12, plan: 6,  angles: 28, bait: 0.6,  flank: true,  kite: 0.5, predict: 0.7, healAt: 50, healTo: 88,  healDelay: 0.22, strafe: 0.7, dodge: 12, breakout: true },
    expert:  { label: 'Expert', double: true, pin: 0.8,  reaction: 0.09, aimErr: 0.04, hesitate: [0, 0.06],    actionDelay: 0.07, plan: 12, angles: 40, bait: 0.85, flank: true,  kite: 0.8, predict: 0.9, healAt: 56, healTo: 96,  healDelay: 0.1,  strafe: 0.9, dodge: 16, breakout: true },
    extreme: { label: 'Extreme', double: true, pin: 0.4, reaction: 0.03, aimErr: 0,    hesitate: [0, 0],       actionDelay: 0.034, plan: 30, angles: 60, bait: 1,    flank: true,  kite: 1,   predict: 1,   healAt: 60, healTo: 100, healDelay: 0.03, strafe: 1,   dodge: 20, breakout: true }
  };
  TR.LEVELS = ['easy', 'medium', 'hard', 'expert', 'extreme'];

  // mode: 'duel' (everything), 'melee' (no building), 'spikes' (traps only, never swings at you),
  //       'chaser' (walks at you, does nothing else), 'still' (stands there)
  function Bot(sim, idx, opts) {
    opts = opts || {};
    this.sim = sim;
    this.i = idx;
    this.level = opts.level || 'medium';
    this.d = TR.DIFFICULTY[this.level];
    this.mode = opts.mode || 'duel';
    this.rand = TR.rng((opts.seed || 1) * 7919 + idx * 31 + 5);
    this.hist = [];
    this.aimBias = 0; this.aimBiasT = 0;
    this.strafeDir = 1; this.strafeT = 0;
    this.hesT = -1;
    this.healing = false; this.healWait = 0;
    this.queue = [];        // pending build actions: { angle, t }
    this.planT = 0; this.baitT = 1.5; this.selfT = 0; this.padT = 2; this.pinT = 1;
    this.trappedSelf = false; this.foeTrapped = false;
    this.flankTarget = null; this.sandwich = null; this.combo = null;
    this.technique = '';    // last technique started, for the HUD and the post-fight summary
    this.log = [];
  }

  Bot.prototype._note = function (name) {
    this.technique = name;
    this.log.push({ t: this.sim.time, name: name });
  };

  Bot.prototype._gauss = function () {
    var u = Math.max(1e-9, this.rand()), v = this.rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };

  Bot.prototype.act = function () {
    var sim = this.sim, c = sim.cfg, dt = sim.dt, d = this.d;
    var me = sim.players[this.i], foe = sim.players[1 - this.i];
    var out = { mx: 0, my: 0, aim: me.aim, select: null, use: false };
    if (!me.alive || !foe.alive) return out;
    if (this.mode === 'still') return out;

    // --- perception: a delayed snapshot of the opponent ---
    this.hist.push({ x: foe.x, y: foe.y, vx: foe.mvx, vy: foe.mvy, hp: foe.hp, item: foe.item });
    var lag = Math.max(0, Math.round(d.reaction / dt));
    while (this.hist.length > lag + 1) this.hist.shift();
    var o = this.hist[0];
    var lead = d.predict * (d.reaction + c.hitDelay);
    var ex = o.x + o.vx * lead, ey = o.y + o.vy * lead;
    var dx = ex - me.x, dy = ey - me.y, dist = Math.sqrt(dx * dx + dy * dy) || 0.001;
    var toFoe = Math.atan2(dy, dx);

    this.aimBiasT -= dt;
    if (this.aimBiasT <= 0) { this.aimBias = this._gauss() * d.aimErr; this.aimBiasT = 0.18 + this.rand() * 0.3; }
    this.strafeT -= dt;
    if (this.strafeT <= 0) { this.strafeDir = this.rand() < 0.5 ? -1 : 1; this.strafeT = 0.5 + this.rand() * 1.1; }

    if (this.mode === 'chaser') {
      if (dist > me.r + foe.r + 6) { out.mx = dx / dist * 0.85; out.my = dy / dist * 0.85; }
      out.aim = toFoe;
      return this._steer(out, me, 0);
    }

    var canBuild = this.mode !== 'melee' && sim.canAfford(me, 'spike');
    var canSwing = this.mode !== 'spikes';
    var canBuildPad = this.mode !== 'melee' && sim.canAfford(me, 'pad');
    this.padT -= dt;

    // --- am I enclosed? ---
    this.selfT -= dt;
    if (this.selfT <= 0) {
      this.selfT = 0.2;
      var wasTrapped = this.trappedSelf;
      this.trappedSelf = !sim.freedom(me.x, me.y, me.r, null, this.i).escaped;
      if (wasTrapped && !this.trappedSelf) { this.stuckT = 0; this.lastPos = null; } // out: stop chopping and go
    }
    // wedged: wants to get somewhere but has barely moved, and is not in a fight. Cut a way out.
    this.stuckT = (this.stuckT || 0) - dt; this.stuckCheck = (this.stuckCheck || 0) - dt;
    if (this.stuckCheck <= 0) {
      this.stuckCheck = 0.8;
      var far = dist > me.r + me.weapon.range + c.meleeReachBonus + foe.r + 30;
      if (this.lastPos && far && Math.hypot(me.x - this.lastPos.x, me.y - this.lastPos.y) < 14) this.stuckT = 2;
      this.lastPos = { x: me.x, y: me.y };
    }
    if (this.trappedSelf || this.stuckT > 0) {
      this._note2('breakout');
      var best = null, bestScore = Infinity, reach = me.r + me.weapon.range + c.meleeReachBonus;
      for (var bi = 0; bi < sim.buildings.length; bi++) {
        var b = sim.buildings[bi], bd = Math.hypot(b.x - me.x, b.y - me.y);
        if (bd - b.r > reach || !sim.solidFor(b, this.i)) continue;
        if (b.owner < 0) continue; // rocks and trees cannot be broken
        // merely wedged, not enclosed: only cut what is actually in the way
        if (!this.trappedSelf && (bd > me.r + b.r + 26 || Math.abs(angDiff(Math.atan2(b.y - me.y, b.x - me.x), toFoe)) > 1.0)) continue;
        var score = b.hp / Math.max(1, me.weapon.building) + Math.abs(angDiff(Math.atan2(b.y - me.y, b.x - me.x), toFoe)) * 40;
        if (score < bestScore) { bestScore = score; best = b; }
      }
      if (best) {
        out.aim = Math.atan2(best.y - me.y, best.x - me.x);
        if (me.cd.weapon > me.food.reload + 0.05 && me.hp < 70 && this.level !== 'medium') { out.select = 'food'; out.use = true; }
        else { out.select = 'weapon'; out.use = true; }
        return out;
      }
      if (this.stuckT > 0 && !this.trappedSelf) { out.mx = dx / dist; out.my = dy / dist; out.aim = toFoe; out.select = 'weapon'; this.queue.length = 0; return out; }
    }

    // --- queued build steps (bait pairs, trap closers) ---
    if (this.queue.length) {
      var q = this.queue[0];
      q.t -= dt;
      out.aim = q.angle;
      out.select = q.select || 'spike';
      if (q.t <= 0) {
        if (!sim.canAfford(me, out.select)) { this.queue.shift(); return out; }
        if (me.item === out.select && me.cd.build <= 0) {
          if (!q.pressed) { q.pressed = true; out.use = true; }
          else this.queue.shift();
        }
      }
      // keep moving while building
      if (q.move) { out.mx = q.move.x; out.my = q.move.y; }
      return this._steer(out, me, d.dodge);
    }

    // --- trap planner: is there a spike I can place right now that encloses the opponent? ---
    this.planT -= dt; this.pinT -= dt;
    this.closeT = (this.closeT || 0) - dt;
    if (this.combo || this.closeT > 0) this.planT = 0; // mid-combo: look for the closing spike every tick
    // plan against where they will be when the spike actually lands, not where they were seen
    var tExec = d.actionDelay + 2 * dt, pl = d.predict * (d.reaction + tExec);
    var pex = o.x + o.vx * pl, pey = o.y + o.vy * pl;
    if (canBuild && d.plan > 0 && this.planT <= 0) {
      this.planT = 1 / d.plan;
      var R = c.spikeRadius;
      if (dist < me.r + R + c.placeGap + R + foe.r + 60) {
        var base = sim.freedom(pex, pey, foe.r, null, 1 - this.i);
        this.foeTrapped = !base.escaped;
        if (base.escaped) {
          var bestA = null, bestCells = Infinity, pinA = null, pinScore = Infinity, cands = [];
          var touch = foe.r + R + c.spikeContactMargin - 2, ovx = o.vx, ovy = o.vy;
          for (var k = 0; k < d.angles; k++) {
            var a = toFoe + (k / d.angles) * Math.PI * 2;
            var pos = sim.placement(me, 'spike', a);
            if (!pos) continue;
            var pd = Math.hypot(pos.x - pex, pos.y - pey);
            if (!c.placeOnPlayers && pd < foe.r + R - c.placeOverlapTolerance) continue;
            if (pd <= foe.r + R + 34) cands.push({ a: a, pos: pos });
            var f = sim.freedom(pex, pey, foe.r, pos, 1 - this.i);
            if (!f.escaped && f.cells < bestCells) { bestCells = f.cells; bestA = a; }
            if (f.escaped && pd <= touch) {
              // a spike that touches them now; better if it also sits in the way they are moving
              var ahead = (pos.x - pex) * ovx + (pos.y - pey) * ovy > 0 ? 0.6 : 1;
              var sc = f.cells * ahead;
              if (sc < pinScore) { pinScore = sc; pinA = a; }
            }
          }
          if (bestA !== null) {
            this._note('trap closed');
            this.queue.push({ angle: bestA, t: d.actionDelay });
            this.flankTarget = null;
            out.aim = bestA; out.select = 'spike';
            return out;
          }
          // two-spike close: a pair I can place from where I stand that, with what is already
          // behind them (a spike, a wall, the arena edge), leaves no way out
          if (d.double && me.count.spike <= me.spike.max - 2 && cands.length > 1) {
            var bp = null, bpCells = Infinity, minSep = 2 * c.spikeSpace - 1;
            for (var i1 = 0; i1 < cands.length; i1++) for (var i2 = i1 + 1; i2 < cands.length; i2++) {
              var c1 = cands[i1], c2 = cands[i2];
              if (Math.hypot(c1.pos.x - c2.pos.x, c1.pos.y - c2.pos.y) < minSep) continue;
              var f2 = sim.freedom(pex, pey, foe.r, [c1.pos, c2.pos], 1 - this.i);
              if (!f2.escaped && f2.cells < bpCells) { bpCells = f2.cells; bp = [c1.a, c2.a]; }
            }
            if (bp) {
              this._note('two-spike close');
              this.queue.push({ angle: bp[0], t: d.actionDelay });
              this.closeT = 0.45; // the second spike is re-planned from live positions
              this.flankTarget = null;
              out.aim = bp[0]; out.select = 'spike';
              return out;
            }
          }
          if (pinA !== null && d.pin > 0 && this.pinT <= 0 && me.count.spike <= me.spike.max - 5) { // keep spikes back for closes
            this.pinT = d.pin * (0.8 + this.rand() * 0.5);
            this._note('spike against you');
            this.queue.push({ angle: pinA, t: d.actionDelay, move: { x: -dy / dist * this.strafeDir, y: dx / dist * this.strafeDir } });
            out.aim = pinA; out.select = 'spike';
            return out;
          }
        }
      } else this.foeTrapped = false;
    }

    // --- bait triple, part 2: loop back beside the opponent so the closing spike is in reach ---
    if (this.combo) {
      this.combo.t -= dt;
      if (this.combo.t <= 0 || this.foeTrapped) this.combo = null;
      else {
        var ctx2 = this.combo.T.x - me.x, cty = this.combo.T.y - me.y, ctl = Math.hypot(ctx2, cty);
        if (ctl > 6) { out.mx = ctx2 / ctl; out.my = cty / ctl; }
        out.select = ctl < 30 ? 'spike' : 'weapon';
        out.aim = toFoe;
        return out;
      }
    }

    // --- bait triple, part 1: opponent is chasing close behind. Wall off my own path with two spikes,
    //     step aside, and let their momentum carry them into it ---
    var chase = -(o.vx * dx + o.vy * dy) / dist;
    if (canBuild && d.double && this.baitT <= 0 && me.count.spike <= me.spike.max - 3 &&
        dist > 78 && dist < 150 && chase > sim.moveSpeed(foe) * 0.55) {
      var away = toFoe + Math.PI, ring = me.r + c.spikeRadius + c.placeGap;
      var hA = Math.asin(Math.min(1, (c.spikeSpace + 0.6) / ring));
      if (sim.placement(me, 'spike', away - hA) && sim.placement(me, 'spike', away + hA)) {
        var axx = Math.cos(away), ayy = Math.sin(away), nest = ring * Math.cos(hA) - Math.sqrt(Math.pow(foe.r + c.spikeRadius, 2) - Math.pow(c.spikeRadius, 2));
        var s3 = nest - (foe.r + c.spikeRadius);           // where the closing spike goes, along my escape axis
        var best3 = null;
        for (var sd = -1; sd <= 1; sd += 2) {              // stand diagonally behind the nest, on whichever side is open
          var tx3 = me.x + axx * (s3 + ring * 0.5) - ayy * sd * ring * 0.866, ty3 = me.y + ayy * (s3 + ring * 0.5) + axx * sd * ring * 0.866;
          if (tx3 > me.r && ty3 > me.r && tx3 < c.arenaSize - me.r && ty3 < c.arenaSize - me.r && (sd === this.strafeDir || !best3)) best3 = { x: tx3, y: ty3 };
        }
        if (best3) {
          this.baitT = 1.6 + this.rand() * 1.2;
          this._note('bait triple');
          this.queue.push({ angle: away - hA, t: d.actionDelay });
          this.queue.push({ angle: away + hA, t: 0 });
          this.combo = { T: best3, t: 1.1 };
          out.aim = away - hA; out.select = 'spike';
          return out;
        }
      }
    }

    // --- heal ---
    {
      var canEat = me.infinite || me.res.food >= me.food.cost;
      if (!this.healing && me.hp <= d.healAt && canEat) {
        this.healWait += dt;
        if (this.healWait >= d.healDelay) {
          this.healing = true; this.healWait = 0;
          if (canBuildPad && me.padType === 'heal' && d.plan > 0) { this._note('heal pad'); this.queue.push({ select: 'pad', angle: toFoe + Math.PI, t: d.actionDelay, move: { x: -dx / dist, y: -dy / dist } }); }
        }
      }
      if (this.healing && (me.hp >= d.healTo || !canEat)) this.healing = false;
      if (this.healing) {
        out.select = 'food'; out.use = true; out.aim = toFoe;
        // back away, with some sideways drift so the retreat is not a straight line
        var away = -1, side = this.strafeDir * 0.5 * d.strafe;
        out.mx = dx / dist * away - dy / dist * side;
        out.my = dy / dist * away + dx / dist * side;
        return this._steer(out, me, d.dodge);
      }
    }

    // --- boost triple: a boost pad under them, pointed at my spikes or the arena edge. It throws them
    //     into the solid, I ride the same pad in behind them and close with spikes on arrival ---
    if (canBuildPad && canBuild && d.double && me.padType === 'boost' && this.padT <= 0 && !foe.mod.boostImmune &&
        me.count.spike <= me.spike.max - 2) {
      var padReach = me.r + c.padRadius + c.placeGap;
      if (Math.abs(dist - padReach) < c.padRadius - 6) {
        var carry = c.boostImpulse / c.boostDecay, bestT = null, bestOff = 0.3, A3 = c.arenaSize;
        for (var zi = 0; zi < sim.buildings.length; zi++) {
          var zb = sim.buildings[zi];
          if (zb.owner !== this.i || zb.kind !== 'spike') continue;
          var zd = Math.hypot(zb.x - ex, zb.y - ey);
          if (zd < 90 || zd > carry + 40) continue;
          var off = Math.abs(angDiff(Math.atan2(zb.y - ey, zb.x - ex), toFoe));
          if (off < bestOff) { bestOff = off; bestT = Math.atan2(zb.y - ey, zb.x - ex); }
        }
        if (bestT === null) {
          // no spike lined up: the palisade behind them works as the back of the trap
          var hx = ex + Math.cos(toFoe) * carry, hy = ey + Math.sin(toFoe) * carry;
          if (hx < 20 || hy < 20 || hx > A3 - 20 || hy > A3 - 20) bestT = toFoe;
        }
        if (bestT !== null && sim.placement(me, 'pad', toFoe)) {
          this.padT = 2 + this.rand() * 1.5;
          this._note('boost triple');
          this.queue.push({ select: 'pad', angle: toFoe, t: d.actionDelay, move: { x: dx / dist, y: dy / dist } });
          this.closeT = 1.3;
          out.aim = toFoe; out.select = 'pad';
          return out;
        }
      }
    }

    // --- pads: boost after a retreating opponent, or drop a bear trap in a chaser's path ---
    var closingP = -(o.vx * dx + o.vy * dy) / dist;
    if (canBuildPad && d.plan > 0 && this.padT <= 0) {
      if (me.padType === 'boost' && d.flank && canSwing && dist > 190 && dist < 520 && (o.item === 'food' || closingP < -sim.moveSpeed(foe) * 0.5)) {
        this.padT = 2.5 + this.rand() * 2;
        this._note('boost pad chase');
        this.closeT = 1.3; // arriving fast: look for a close every tick
        this.queue.push({ select: 'pad', angle: toFoe, t: d.actionDelay, move: { x: dx / dist, y: dy / dist } });
      } else if (me.padType === 'trap' && dist > 140 && dist < 260 && closingP > sim.moveSpeed(foe) * 0.45) {
        this.padT = 3 + this.rand() * 3;
        this._note('bear trap in path');
        this.queue.push({ select: 'pad', angle: toFoe, t: d.actionDelay, move: { x: -dx / dist, y: -dy / dist } });
      }
    }

    // --- bait: opponent is running at me, lay a spike pair in their path ---
    this.baitT -= dt;
    var closing = -(o.vx * dx + o.vy * dy) / dist; // opponent's speed toward me
    if (canBuild && d.bait > 0 && this.baitT <= 0 && me.count.spike <= me.spike.max - 3 &&
        dist > 110 && dist < 240 && closing > sim.moveSpeed(foe) * 0.45) {
      this.baitT = 1.2 + (1 - d.bait) * 4 + this.rand() * 1.5;
      if (this.rand() < d.bait + 0.15) {
        var halfA = Math.asin(Math.min(1, (c.spikeSpace + 0.6) / (me.r + c.spikeRadius + c.placeGap)));
        var sideMove = { x: -dy / dist * this.strafeDir, y: dx / dist * this.strafeDir };
        this._note('spike pair in path');
        this.queue.push({ angle: toFoe - halfA + this.aimBias, t: d.actionDelay, move: null });
        this.queue.push({ angle: toFoe + halfA + this.aimBias, t: d.actionDelay, move: d.flank ? sideMove : null });
        out.aim = toFoe - halfA; out.select = 'spike';
        return out;
      }
    }

    // --- flank: opponent is pressed against my spikes, get to where the closing spike can go ---
    this.flankTarget = null;
    if (canBuild && d.flank && !this.foeTrapped) {
      var nx = 0, ny = 0, touching = 0, R2 = c.spikeRadius;
      for (var si = 0; si < sim.buildings.length; si++) {
        var s = sim.buildings[si];
        if (s.owner !== this.i) continue;
        var sd = Math.hypot(ex - s.x, ey - s.y);
        if (sd < foe.r + s.r + 26) { nx += (ex - s.x) / sd; ny += (ey - s.y) / sd; touching++; }
      }
      // arena walls count as part of a trap too
      var A = c.arenaSize, wallNear = foe.r + 24;
      if (ex < wallNear) { nx += 1; touching++; } if (ex > A - wallNear) { nx -= 1; touching++; }
      if (ey < wallNear) { ny += 1; touching++; } if (ey > A - wallNear) { ny -= 1; touching++; }
      var nl = Math.hypot(nx, ny);
      if (touching > 0 && nl > 0.2 && dist < 330) {
        nx /= nl; ny /= nl;
        var cx = ex + nx * (foe.r + R2 + 2), cy = ey + ny * (foe.r + R2 + 2); // where the closer should go
        var ring = me.r + R2 + c.placeGap;
        var rx = me.x - cx, ry = me.y - cy, rl = Math.hypot(rx, ry) || 1;
        this.flankTarget = { x: cx + rx / rl * ring, y: cy + ry / rl * ring };
      }
    }

    // --- sandwich: keep the opponent between me and something solid, so a two-spike close is on ---
    if (canBuild && d.double && !this.flankTarget && !this.foeTrapped && dist < 300) {
      var ax = 0, ay = 0, bestD = 150, A2 = c.arenaSize;
      for (var qi = 0; qi < sim.buildings.length; qi++) {
        var qb = sim.buildings[qi];
        if (!sim.solidFor(qb, 1 - this.i)) continue;
        var qd = Math.hypot(qb.x - ex, qb.y - ey) - qb.r;
        if (qd < bestD) { bestD = qd; ax = qb.x; ay = qb.y; }
      }
      if (ex < bestD) { bestD = ex; ax = -40; ay = ey; } if (A2 - ex < bestD) { bestD = A2 - ex; ax = A2 + 40; ay = ey; }
      if (ey < bestD) { bestD = ey; ax = ex; ay = -40; } if (A2 - ey < bestD) { bestD = A2 - ey; ax = ex; ay = A2 + 40; }
      if (bestD < 150) {
        var ux = ex - ax, uy = ey - ay, ul = Math.hypot(ux, uy) || 1;
        this.sandwich = { x: ex + ux / ul * (foe.r + me.r + 6), y: ey + uy / ul * (foe.r + me.r + 6) };
      } else this.sandwich = null;
    } else this.sandwich = null;

    // --- movement and melee ---
    var w = me.weapon;
    var hitDist = me.r + w.range + c.meleeReachBonus + foe.r;       // centre distance at which my swing lands
    var foeHit = foe.r + foe.weapon.range + c.meleeReachBonus + me.r;
    var sp = sim.moveSpeed(me);
    var mvx = 0, mvy = 0;
    var fx = dx / dist, fy = dy / dist, px = -fy * this.strafeDir, py = fx * this.strafeDir;

    if (this.flankTarget) {
      var tx = this.flankTarget.x - me.x, ty = this.flankTarget.y - me.y, tl = Math.hypot(tx, ty);
      if (tl > 4) { mvx = tx / tl; mvy = ty / tl; }
      if (this.technique !== 'flanking to close') this._note('flanking to close');
    } else if (this.sandwich && Math.hypot(this.sandwich.x - me.x, this.sandwich.y - me.y) > 14) {
      var wx = this.sandwich.x - me.x, wy = this.sandwich.y - me.y, wl = Math.hypot(wx, wy);
      mvx = wx / wl; mvy = wy / wl;
    } else if (!canSwing) {
      // traps-only drill: hover just outside reach and circle, so the opponent has to commit
      var want = foeHit + 40;
      var radial = dist > want + 20 ? 1 : dist < want - 20 ? -1 : 0;
      mvx = fx * radial + px * 0.8; mvy = fy * radial + py * 0.8;
    } else {
      var ready = me.cd.weapon;
      var gap = dist - (hitDist - 6);
      var timeToClose = Math.max(0, gap) / sp;
      if (d.kite > 0 && w.reload >= 0.45 && ready > timeToClose + 0.12 && this.rand() < 0.5 + d.kite * 0.5) {
        // weapon not ready: stay outside their reach and circle
        var standoff = Math.max(hitDist, foeHit) + 22 * d.kite;
        var rad = dist < standoff ? -1 : dist > standoff + 30 ? 0.6 : 0;
        mvx = fx * rad + px * d.strafe; mvy = fy * rad + py * d.strafe;
      } else {
        var s2 = gap > 0 ? 1 : 0.15;
        mvx = fx * s2 + px * d.strafe * 0.45; mvy = fy * s2 + py * d.strafe * 0.45;
      }
    }
    out.mx = mvx; out.my = mvy;

    out.aim = toFoe + this.aimBias;
    out.select = 'weapon';
    if (canSwing && me.secondaryType === 'bow' && d.plan > 0 && dist > 250 && !this.flankTarget) {
      // lead the shot by the arrow's travel time
      var tt = dist / c.arrowSpeed * d.predict;
      out.aim = Math.atan2(o.y + o.vy * tt - me.y, o.x + o.vx * tt - me.x) + this.aimBias;
      out.select = 'secondary';
      if (me.item === 'secondary' && me.cd.secondary <= 0) { out.use = true; if (this.technique !== 'bow at range') this._note('bow at range'); }
      return this._steer(out, me, d.dodge);
    }
    if (canSwing && me.secondaryType === 'shield' && d.kite >= 0.5 && w.reload >= 0.45 && me.cd.weapon > 0.22 && dist < foeHit + 36 && !this.flankTarget) {
      // weapon is reloading and they can reach me: face them with the shield up
      out.select = 'secondary'; out.aim = toFoe;
      if (this.technique !== 'shield between swings') this._note('shield between swings');
      return this._steer(out, me, d.dodge);
    }
    if (canSwing) {
      var inRange = dist <= hitDist - 4;
      if (inRange && me.cd.weapon <= 0) {
        if (this.hesT < 0) this.hesT = d.hesitate[0] + this.rand() * (d.hesitate[1] - d.hesitate[0]);
        this.hesT -= dt;
        if (this.hesT <= 0) { out.use = true; this.hesT = -1; }
      } else if (!inRange) this.hesT = -1;
    } else if (this.foeTrapped) {
      out.use = false;
    }
    return this._steer(out, me, d.dodge);
  };

  Bot.prototype._note2 = function (name) { if (this.technique !== name) this._note(name); };

  // Nudge movement away from the opponent's spikes so the bot does not walk into them.
  Bot.prototype._steer = function (out, me, margin) {
    if (!margin || this.stuckT > 0) return out;
    var sim = this.sim, c = sim.cfg, ax = 0, ay = 0;
    for (var i = 0; i < sim.buildings.length; i++) {
      var b = sim.buildings[i];
      if ((b.kind !== 'spike' && b.kind !== 'trap') || b.owner === this.i) continue;
      if (sim.time - b.born < this.d.reaction) continue; // has not registered it yet
      var dx = me.x - b.x, dy = me.y - b.y, d = Math.hypot(dx, dy) || 1;
      var clear = b.kind === 'trap' ? d - b.r : d - (me.r + b.r + c.spikeContactMargin);
      if (clear < margin * 2.5) {
        var wgt = Math.max(0, 1 - clear / (margin * 2.5)) * 1.6;
        ax += dx / d * wgt; ay += dy / d * wgt;
      }
    }
    out.mx += ax; out.my += ay;
    return out;
  };

  TR.Bot = Bot;
})(typeof globalThis !== 'undefined' ? globalThis : this);
