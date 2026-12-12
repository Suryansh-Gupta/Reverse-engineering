// All drawing. Original art: flat shapes with a dark outline and a soft ground shadow.
(function (root) {
  'use strict';
  var TR = root.TR = root.TR || {};
  var TAU = Math.PI * 2;

  var INK = '#2b2233';
  var TIER = { wooden: '#a9794a', stone: '#9aa3ad', golden: '#e8b93c', ruby: '#d8455a', amethyst: '#9a5bd6', sapphire: '#3f7fe0' };
  var TEAM = [{ body: '#f2c48a', dark: '#c9945a', ring: '#27b3a6' }, { body: '#e9a59a', dark: '#b96c62', ring: '#e2573d' }];
  var STEEL = '#cfd5dd', WOOD = '#9a6b3f', WOOD_D = '#6f4a29';

  function outline(g, w) { g.lineWidth = w || 3; g.strokeStyle = INK; g.lineJoin = 'round'; g.stroke(); }
  function circle(g, x, y, r) { g.beginPath(); g.arc(x, y, r, 0, TAU); }
  function shadow(g, x, y, r) { g.fillStyle = 'rgba(20, 30, 20, 0.22)'; g.beginPath(); g.ellipse(x + 3, y + 6, r, r * 0.92, 0, 0, TAU); g.fill(); }
  function poly(g, pts) { g.beginPath(); for (var i = 0; i < pts.length; i += 2) g.lineTo(pts[i], pts[i + 1]); g.closePath(); }

  // ---------- ground ----------
  var groundCache = null;
  function ground(g, size) {
    if (!groundCache || groundCache.size !== size) {
      var cv = document.createElement('canvas');
      cv.width = cv.height = size;
      var c = cv.getContext('2d'), rnd = TR.rng(77);
      c.fillStyle = '#7fb069'; c.fillRect(0, 0, size, size);
      for (var i = 0; i < 260; i++) {       // soft mottling
        c.fillStyle = rnd() < 0.5 ? 'rgba(104, 158, 86, 0.35)' : 'rgba(150, 196, 120, 0.3)';
        c.beginPath(); c.ellipse(rnd() * size, rnd() * size, 30 + rnd() * 70, 18 + rnd() * 40, rnd() * 3, 0, TAU); c.fill();
      }
      c.strokeStyle = 'rgba(60, 110, 60, 0.5)'; c.lineWidth = 2; c.lineCap = 'round';
      for (var k = 0; k < 420; k++) {       // grass tufts
        var x = rnd() * size, y = rnd() * size;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x - 3, y - 8); c.moveTo(x + 4, y); c.lineTo(x + 6, y - 9); c.stroke();
      }
      // tournament markings
      c.strokeStyle = 'rgba(255, 255, 255, 0.55)'; c.lineWidth = 6;
      c.beginPath(); c.arc(size / 2, size / 2, 150, 0, TAU); c.stroke();
      c.beginPath(); c.moveTo(size / 2, size / 2 - 150); c.lineTo(size / 2, size / 2 + 150); c.stroke();
      c.strokeRect(40, 40, size - 80, size - 80);
      groundCache = { size: size, cv: cv };
    }
    g.fillStyle = '#4c7a46'; g.fillRect(-900, -900, size + 1800, size + 1800);
    g.drawImage(groundCache.cv, 0, 0);
    // palisade
    var n = Math.round(size / 50);
    for (var s = 0; s < 4; s++) {
      for (var j = 0; j <= n; j++) {
        var t = j / n * size, px = s === 0 ? t : s === 1 ? size : s === 2 ? t : 0, py = s === 0 ? 0 : s === 1 ? t : s === 2 ? size : t;
        circle(g, px, py, 17); g.fillStyle = j % 2 ? WOOD : '#a87748'; g.fill(); outline(g, 3);
        circle(g, px, py, 7); g.fillStyle = WOOD_D; g.fill();
      }
    }
  }

  // ---------- buildings ----------
  function spike(g, x, y, r, tier, team, rot) {
    var n = 8, pts = [];
    r *= 1.55; // MEASURED in the live game: points reach 1.55 player radii; the solid body is ~1.05
    for (var i = 0; i < n * 2; i++) { var a = i * Math.PI / n + (rot || 0), rr = i % 2 ? r * 0.8 : r; pts.push(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    poly(g, pts); g.fillStyle = STEEL; g.fill(); outline(g);
    circle(g, x, y, r * 0.66); g.fillStyle = TIER[tier] || TIER.stone; g.fill(); outline(g);
    if (team >= 0) { circle(g, x, y, r * 0.24); g.fillStyle = TEAM[team].ring; g.fill(); outline(g, 2); }
  }
  function wall(g, x, y, r, tier, team) {
    var pts = [];
    for (var i = 0; i < 8; i++) { var a = i * Math.PI / 4 + 0.39; pts.push(x + Math.cos(a) * r, y + Math.sin(a) * r); }
    poly(g, pts); g.fillStyle = TIER[tier] || TIER.stone; g.fill(); outline(g);
    circle(g, x, y, r * 0.55); g.fillStyle = 'rgba(255,255,255,0.22)'; g.fill();
    if (team >= 0) { circle(g, x, y, r * 0.22); g.fillStyle = TEAM[team].ring; g.fill(); outline(g, 2); }
  }
  function door(g, x, y, r, tier, team, open) {
    g.save(); g.globalAlpha *= open ? 0.4 : 1;
    var s = r * 0.86;
    g.beginPath(); g.roundRect(x - s, y - s, s * 2, s * 2, 9); g.fillStyle = WOOD; g.fill(); outline(g);
    g.beginPath(); g.moveTo(x - s * 0.33, y - s); g.lineTo(x - s * 0.33, y + s); g.moveTo(x + s * 0.33, y - s); g.lineTo(x + s * 0.33, y + s);
    g.lineWidth = 2; g.strokeStyle = WOOD_D; g.stroke();
    g.beginPath(); g.roundRect(x - s, y - 7, s * 2, 14, 3); g.fillStyle = TIER[tier] || TIER.stone; g.fill(); outline(g, 2);
    if (team >= 0) { circle(g, x, y, 7); g.fillStyle = TEAM[team].ring; g.fill(); outline(g, 2); }
    g.restore();
  }
  function pad(g, x, y, r, kind, team, dir, ready, t) {
    circle(g, x, y, r);
    g.fillStyle = kind === 'boost' ? '#f3e7b0' : kind === 'trap' ? '#8b8f99' : '#bfe8c6'; g.fill(); outline(g);
    if (team >= 0) { circle(g, x, y, r - 5); g.lineWidth = 3; g.strokeStyle = TEAM[team].ring; g.stroke(); }
    g.save(); g.translate(x, y);
    if (kind === 'boost') {
      g.rotate(dir || 0);
      var slide = ((t || 0) * 60) % 14;
      g.strokeStyle = '#e0892b'; g.lineWidth = 5; g.lineCap = 'round'; g.lineJoin = 'round';
      for (var i = -1; i <= 1; i++) { var ox = i * 14 + slide - 7; g.beginPath(); g.moveTo(ox - 6, -11); g.lineTo(ox + 5, 0); g.lineTo(ox - 6, 11); g.stroke(); }
    } else if (kind === 'trap') {
      g.fillStyle = ready ? '#d8dbe2' : '#6b6f78';
      for (var k = 0; k < 10; k++) { g.rotate(TAU / 10); g.beginPath(); g.moveTo(r * 0.42, -5); g.lineTo(r * 0.78, 0); g.lineTo(r * 0.42, 5); g.closePath(); g.fill(); g.lineWidth = 1.5; g.strokeStyle = INK; g.stroke(); }
      circle(g, 0, 0, r * 0.3); g.fillStyle = ready ? '#c94b4b' : '#55585f'; g.fill(); outline(g, 2);
    } else {
      g.fillStyle = '#3fae5a'; g.beginPath(); g.roundRect(-5, -15, 10, 30, 3); g.fill(); g.beginPath(); g.roundRect(-15, -5, 30, 10, 3); g.fill();
    }
    g.restore();
  }
  function rock(g, x, y, r, seed) {
    g.beginPath();
    for (var i = 0; i < 9; i++) { var a = i / 9 * 6.2832, rr = r * (0.9 + 0.14 * Math.sin(seed * 3.1 + i * 2.3)); if (i) g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else g.moveTo(x + rr, y); }
    g.closePath(); g.fillStyle = '#9b958c'; g.fill(); g.lineWidth = 4; g.strokeStyle = INK; g.stroke();
    g.beginPath(); g.ellipse(x - r * 0.2, y - r * 0.25, r * 0.42, r * 0.28, -0.5, 0, 6.2832); g.fillStyle = '#b9b3a8'; g.fill();
  }
  function tree(g, x, y, r, seed) {
    // broad leafy canopy, drawn wider than the trunk you collide with
    var R = r * 1.75, n = 5, rot = seed * 0.9; // five-point canopy about 2.5 player radii across the middle
    for (var pass = 0; pass < 2; pass++) {
      var rr = pass ? R * 0.62 : R;
      g.beginPath();
      for (var i = 0; i <= n * 2; i++) { var a = i * Math.PI / n + rot + pass * 0.45, q = i % 2 ? rr * 0.58 : rr; if (i) g.lineTo(x + Math.cos(a) * q, y + Math.sin(a) * q); else g.moveTo(x + Math.cos(a) * q, y + Math.sin(a) * q); }
      g.closePath(); g.lineJoin = 'round'; g.fillStyle = pass ? '#8fd45a' : '#6fbf45'; g.fill(); g.lineWidth = pass ? 3 : 5; g.strokeStyle = INK; g.stroke();
    }
  }
  function bush(g, x, y, r, seed) {
    for (var i = 0; i < 6; i++) {
      var a = i / 6 * 6.2832 + seed, cx = x + Math.cos(a) * r * 0.42, cy = y + Math.sin(a) * r * 0.42;
      g.beginPath(); g.arc(cx, cy, r * 0.56, 0, 6.2832); g.fillStyle = '#3f8f4a'; g.fill(); g.lineWidth = 4; g.strokeStyle = INK; g.stroke();
    }
    g.beginPath(); g.arc(x, y, r * 0.66, 0, 6.2832); g.fillStyle = '#3f8f4a'; g.fill();
    for (var k = 0; k < 4; k++) { var b2 = k * 1.7 + seed; g.beginPath(); g.arc(x + Math.cos(b2) * r * 0.4, y + Math.sin(b2) * r * 0.4, 5, 0, 6.2832); g.fillStyle = '#d8455a'; g.fill(); g.lineWidth = 2; g.stroke(); }
  }
  function building(g, b, time) {
    if (b.kind === 'rock') return rock(g, b.x, b.y, b.r, b.id);
    if (b.kind === 'bush') return bush(g, b.x, b.y, b.r, b.id);
    if (b.kind === 'tree') return tree(g, b.x, b.y, b.r, b.id);
    if (b.kind === 'spike') spike(g, b.x, b.y, b.r, b.tier, b.owner, b.id * 0.7);
    else if (b.kind === 'wall') wall(g, b.x, b.y, b.r, b.tier, b.owner);
    else if (b.kind === 'door') door(g, b.x, b.y, b.r, b.tier, b.owner, b.open);
    else pad(g, b.x, b.y, b.r, b.kind, b.owner, b.dir, time >= b.ready, time);
  }

  // ---------- held items (drawn pointing along +x from the body edge at radius r) ----------
  function weapon(g, type, tier, r, len) {
    var col = TIER[tier] || STEEL;
    g.lineJoin = 'round';
    if (type === 'sword' || type === 'katana') {
      var L = len + (type === 'katana' ? 10 : 0), w = type === 'katana' ? 4 : 7;
      poly(g, [r - 4, -w, r + L - 12, -w + 1, r + L, 0, r + L - 12, w - 1, r - 4, w]); g.fillStyle = STEEL; g.fill(); outline(g, 2.5);
      g.beginPath(); g.roundRect(r - 8, -13, 7, 26, 2); g.fillStyle = col; g.fill(); outline(g, 2.5);
    } else if (type === 'daggers') {
      for (var s = -1; s <= 1; s += 2) {
        poly(g, [r - 4, s * 13, r + len - 6, s * 17, r - 4, s * 22]); g.fillStyle = STEEL; g.fill(); outline(g, 2.5);
        g.beginPath(); g.roundRect(r - 9, s * 17.5 - 6, 6, 12, 2); g.fillStyle = col; g.fill(); outline(g, 2);
      }
    } else if (type === 'spear') {
      g.beginPath(); g.roundRect(r - 14, -3, len - 2, 6, 2); g.fillStyle = WOOD; g.fill(); outline(g, 2.5);
      poly(g, [r + len - 18, -9, r + len + 6, 0, r + len - 18, 9]); g.fillStyle = col; g.fill(); outline(g, 2.5);
    } else if (type === 'hammer') {
      g.beginPath(); g.roundRect(r - 10, -3.5, len - 8, 7, 2); g.fillStyle = WOOD; g.fill(); outline(g, 2.5);
      g.beginPath(); g.roundRect(r + len - 28, -17, 22, 34, 4); g.fillStyle = col; g.fill(); outline(g, 2.5);
    } else if (type === 'axe') {
      g.beginPath(); g.roundRect(r - 10, -3.5, len - 4, 7, 2); g.fillStyle = WOOD; g.fill(); outline(g, 2.5);
      g.beginPath(); g.moveTo(r + len - 26, -4); g.quadraticCurveTo(r + len - 12, -26, r + len + 2, -16); g.quadraticCurveTo(r + len - 6, 0, r + len + 2, 16);
      g.quadraticCurveTo(r + len - 12, 26, r + len - 26, 4); g.closePath(); g.fillStyle = col; g.fill(); outline(g, 2.5);
    }
  }
  function shield(g, tier, r) {
    g.beginPath(); g.arc(0, 0, r + 15, -1.05, 1.05); g.arc(0, 0, r + 4, 1.05, -1.05, true); g.closePath();
    g.fillStyle = TIER[tier] || STEEL; g.fill(); outline(g);
    g.beginPath(); g.arc(0, 0, r + 9.5, -0.5, 0.5); g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,0.6)'; g.stroke();
  }
  function bow(g, tier, r) {
    g.beginPath(); g.arc(r - 8, 0, 26, -1.25, 1.25); g.lineWidth = 6; g.strokeStyle = INK; g.stroke();
    g.beginPath(); g.arc(r - 8, 0, 26, -1.25, 1.25); g.lineWidth = 3; g.strokeStyle = TIER[tier] || WOOD; g.stroke();
    var ex = r - 8 + Math.cos(1.25) * 26, ey = Math.sin(1.25) * 26;
    g.beginPath(); g.moveTo(ex, -ey); g.lineTo(r - 6, 0); g.lineTo(ex, ey); g.lineWidth = 1.5; g.strokeStyle = '#f4f1e6'; g.stroke();
  }
  function foodIcon(g, x, y, s) {
    // mushroom soup seen from above: wooden bowl, creamy broth, mushroom slices, herbs (own drawing)
    circle(g, x, y, s * 1.05); g.fillStyle = '#8a5a3c'; g.fill(); outline(g, 2.5);
    circle(g, x, y, s * 0.8); g.fillStyle = '#ead9b0'; g.fill(); outline(g, 2);
    var M = [[-0.32, -0.18, 0.4], [0.3, 0.05, -0.7], [-0.05, 0.38, 2.2]];
    for (var i = 0; i < M.length; i++) {
      g.save(); g.translate(x + M[i][0] * s, y + M[i][1] * s); g.rotate(M[i][2]);
      g.beginPath(); g.arc(0, 0, s * 0.24, Math.PI, 0); g.closePath(); g.fillStyle = '#b07a52'; g.fill(); g.lineWidth = 1.5; g.strokeStyle = INK; g.stroke();
      g.beginPath(); g.rect(-s * 0.07, 0, s * 0.14, s * 0.2); g.fillStyle = '#f6efe0'; g.fill(); g.stroke();
      g.restore();
    }
    circle(g, x + s * 0.35, y - s * 0.4, s * 0.08); g.fillStyle = '#5fa84a'; g.fill();
    circle(g, x - s * 0.45, y + s * 0.25, s * 0.08); g.fillStyle = '#5fa84a'; g.fill();
  }

  // ---------- hats and accessories (top-down, centred on the head, facing +x) ----------
  function hat(g, id, r) {
    var i;
    switch (id) {
      case 'marlou':
        g.beginPath(); g.ellipse(r * 0.45, 0, r * 0.55, r * 0.62, 0, -1.3, 1.3); g.closePath(); g.fillStyle = '#2f4f8f'; g.fill(); outline(g, 2.5);
        circle(g, -2, 0, r * 0.74); g.fillStyle = '#3d64b3'; g.fill(); outline(g, 2.5);
        circle(g, -2, 0, r * 0.14); g.fillStyle = '#2f4f8f'; g.fill(); break;
      case 'clown':
        circle(g, 0, 0, r * 0.8); g.fillStyle = '#f4f1e6'; g.fill(); outline(g, 2.5);
        g.save(); circle(g, 0, 0, r * 0.8); g.clip();
        g.fillStyle = '#e0475c'; for (i = -2; i <= 2; i += 2) g.fillRect(i * r * 0.2 - r * 0.1, -r, r * 0.2, r * 2);
        g.restore();
        circle(g, 0, 0, r * 0.26); g.fillStyle = '#f2c230'; g.fill(); outline(g, 2.5); break;
      case 'knight':
        circle(g, 0, 0, r * 0.93); g.fillStyle = '#b9c0ca'; g.fill(); outline(g, 2.5);
        g.beginPath(); g.roundRect(r * 0.25, -r * 0.5, r * 0.28, r, 3); g.fillStyle = INK; g.fill();
        g.beginPath(); g.moveTo(-r * 0.9, 0); g.lineTo(r * 0.2, 0); g.lineWidth = 4; g.strokeStyle = '#8b93a0'; g.stroke();
        circle(g, -r * 0.2, 0, r * 0.16); g.fillStyle = '#d8455a'; g.fill(); outline(g, 2); break;
      case 'bandage':
        g.save(); circle(g, 0, 0, r - 1.5); g.clip();
        g.fillStyle = '#f4f1e6'; g.fillRect(-r * 0.3, -r, r * 0.6, r * 2);
        g.strokeStyle = INK; g.lineWidth = 2; g.strokeRect(-r * 0.3, -r - 2, r * 0.6, r * 2 + 4);
        g.restore();
        g.fillStyle = '#d8455a'; g.fillRect(-3, -9, 6, 18); g.fillRect(-9, -3, 18, 6); break;
      case 'circuit':
        circle(g, 0, 0, r * 0.78); g.fillStyle = '#2d3140'; g.fill(); outline(g, 2.5);
        poly(g, [4, -r * 0.55, -8, 2, 0, 2, -5, r * 0.55, 9, -3, 1, -3]); g.fillStyle = '#f2d230'; g.fill(); outline(g, 2); break;
      case 'spring':
        for (i = 3; i >= 1; i--) { circle(g, 0, 0, r * 0.26 * i); g.fillStyle = i % 2 ? '#57b86a' : '#8fd69a'; g.fill(); outline(g, 2.5); }
        break;
      case 'anvil':
        poly(g, [-r * 0.7, -r * 0.42, r * 0.35, -r * 0.42, r * 0.85, 0, r * 0.35, r * 0.42, -r * 0.7, r * 0.42, -r * 0.5, 0]);
        g.fillStyle = '#4a4e5a'; g.fill(); outline(g, 2.5);
        g.beginPath(); g.roundRect(-r * 0.3, -r * 0.2, r * 0.5, r * 0.4, 3); g.fillStyle = '#6a6f7d'; g.fill(); break;
      case 'trapper':
        circle(g, 0, -r * 0.78, r * 0.3); g.fillStyle = '#7a5230'; g.fill(); outline(g, 2.5);
        circle(g, 0, r * 0.78, r * 0.3); g.fill(); outline(g, 2.5);
        circle(g, 0, 0, r * 0.8); g.fillStyle = '#9a6b3f'; g.fill(); outline(g, 2.5);
        circle(g, 0, 0, r * 0.45); g.fillStyle = '#c69a6a'; g.fill(); break;
      case 'arrow':
        circle(g, 0, 0, r * 0.76); g.fillStyle = '#3f8f58'; g.fill(); outline(g, 2.5);
        poly(g, [r * 0.3, -r * 0.5, r * 1.05, 0, r * 0.3, r * 0.5]); g.fillStyle = '#357a4b'; g.fill(); outline(g, 2.5);
        g.beginPath(); g.ellipse(-r * 0.35, -r * 0.4, r * 0.42, r * 0.13, 0.7, 0, TAU); g.fillStyle = '#e0475c'; g.fill(); outline(g, 2); break;
      case 'pot':
        circle(g, 0, 0, r * 0.86); g.fillStyle = '#c4703f'; g.fill(); outline(g, 2.5);
        circle(g, 0, 0, r * 0.5); g.fillStyle = '#7a3f1f'; g.fill(); outline(g, 2.5);
        g.beginPath(); g.moveTo(r * 0.5, -3); g.lineTo(r * 0.68, 4); g.lineTo(r * 0.86, -2); g.lineWidth = 2; g.strokeStyle = INK; g.stroke(); break;
    }
  }
  function accessory(g, id, r) {
    if (id === 'none' || !id) return;
    var col = { dragonic: '#d8455a', dark: '#5b3d8f', demon: '#8f1f2f', baby: '#f4f1e6', angel: '#fff7d6' }[id];
    var big = id === 'baby' ? 0.7 : id === 'angel' ? 1.15 : 1;
    for (var s = -1; s <= 1; s += 2) {
      g.beginPath();
      g.moveTo(-r * 0.3, s * r * 0.5);
      if (id === 'demon' || id === 'dragonic') {
        g.lineTo(-r * 0.2 * big, s * r * 1.75 * big); g.lineTo(-r * 0.75 * big, s * r * 1.3 * big); g.lineTo(-r * 1.05 * big, s * r * 1.55 * big);
        g.lineTo(-r * 1.2 * big, s * r * 0.95 * big); g.lineTo(-r * 1.55 * big, s * r * 0.9 * big); g.lineTo(-r * 0.9, s * r * 0.2);
      } else {
        g.quadraticCurveTo(-r * 0.1 * big, s * r * 1.9 * big, -r * 0.95 * big, s * r * 1.45 * big);
        g.quadraticCurveTo(-r * 1.7 * big, s * r * 1.0 * big, -r * 0.9, s * r * 0.2);
      }
      g.closePath(); g.fillStyle = col; g.fill(); outline(g, 2.5);
      if (id === 'angel') { g.beginPath(); g.moveTo(-r * 0.5, s * r * 0.7); g.lineTo(-r * 0.9, s * r * 1.25); g.lineWidth = 2; g.strokeStyle = '#e8c860'; g.stroke(); }
      if (id === 'dragonic') { g.beginPath(); g.moveTo(-r * 0.4, s * r * 0.6); g.lineTo(-r * 0.75, s * r * 1.3); g.lineWidth = 2; g.strokeStyle = '#8f1f2f'; g.stroke(); }
    }
  }

  // p: sim player. opts: { label, time }
  function player(g, p, opts) {
    var team = TEAM[p.idx], r = p.r;
    shadow(g, p.x, p.y, r + 2);
    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.aim);
    accessory(g, p.acc, r);
    var swingT = p.swingAnim > 0 ? 1 - p.swingAnim / 0.28 : -1;
    // swing trail
    if (swingT >= 0 && p.item === 'weapon') {
      var reach = r + p.weapon.range + 8;
      g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, reach, -0.95, -0.95 + 1.9 * Math.min(1, swingT * 1.6)); g.closePath();
      g.fillStyle = 'rgba(255,255,255,' + (0.28 * (1 - swingT)).toFixed(3) + ')'; g.fill();
    }
    // hands and held item
    g.save();
    if (p.item === 'weapon') {
      if (swingT >= 0) g.rotate(-0.95 + 1.9 * Math.min(1, swingT * 1.6));
      weapon(g, p.weaponType, p.tier, r, p.weapon.range + 6);
    } else if (p.item === 'secondary') {
      if (p.secondaryType === 'shield') { if (swingT >= 0) g.translate(10 * Math.sin(swingT * Math.PI), 0); shield(g, p.tier, r); }
      else bow(g, p.tier, r);
    } else if (p.item === 'food') foodIcon(g, r + 12, 0, 9);
    else if (p.item === 'spike') spike(g, r + 14, 0, 13, p.tier, -1, 0);
    else if (p.item === 'wall') wall(g, r + 14, 0, 12, p.tier, -1);
    else if (p.item === 'door') door(g, r + 14, 0, 13, p.tier, -1, false);
    else if (p.item === 'pad') pad(g, r + 14, 0, 12, p.padType, -1, 0, true, 0);
    circle(g, r * 0.74, -r * 0.62, 9.5); g.fillStyle = team.dark; g.fill(); outline(g, 2.5);
    circle(g, r * 0.74, r * 0.62, 9.5); g.fill(); outline(g, 2.5);
    g.restore();
    // body
    circle(g, 0, 0, r); g.fillStyle = team.body; g.fill();
    g.lineWidth = 4; g.strokeStyle = team.ring; g.stroke();
    circle(g, 0, 0, r + 1.5); outline(g, 2);
    // eyes
    g.fillStyle = INK; circle(g, r * 0.52, -r * 0.3, 3.6); g.fill(); circle(g, r * 0.52, r * 0.3, 3.6); g.fill();
    hat(g, p.hat, r);
    g.restore();
    if (p.stun > 0) {
      g.fillStyle = '#f2d230'; g.strokeStyle = INK; g.lineWidth = 2;
      for (var i = 0; i < 3; i++) { var a = (opts.time || 0) * 6 + i * 2.09; circle(g, p.x + Math.cos(a) * 22, p.y - r - 8 + Math.sin(a) * 6, 5); g.fill(); g.stroke(); }
    }
  }

  function arrow(g, a) {
    var l = Math.hypot(a.vx, a.vy) || 1, ux = a.vx / l, uy = a.vy / l;
    g.beginPath(); g.moveTo(a.x - ux * 24, a.y - uy * 24); g.lineTo(a.x, a.y); g.lineWidth = 5; g.strokeStyle = INK; g.lineCap = 'round'; g.stroke();
    g.lineWidth = 2.5; g.strokeStyle = '#f4f1e6'; g.stroke();
  }

  // Small square icon for the hotbar and the shop.
  function icon(cv, kind, o) {
    var g = cv.getContext('2d'), s = cv.width;
    g.clearRect(0, 0, s, s);
    g.save(); g.translate(s / 2, s / 2); g.scale(s / 64, s / 64);
    o = o || {};
    if (kind === 'weapon') { g.rotate(-0.75); g.translate(-46, 0); weapon(g, o.type, o.tier, 14, 62); }
    else if (kind === 'shield') { g.rotate(-0.4); g.translate(-30, 4); g.scale(1.15, 1.15); shield(g, o.tier, 18); }
    else if (kind === 'bow') { g.translate(-22, 0); g.scale(0.95, 0.95); bow(g, o.tier, 18); }
    else if (kind === 'none') { g.beginPath(); g.moveTo(-12, -12); g.lineTo(12, 12); g.moveTo(12, -12); g.lineTo(-12, 12); g.lineWidth = 5; g.strokeStyle = 'rgba(120,120,130,0.6)'; g.stroke(); }
    else if (kind === 'food') foodIcon(g, 0, 0, 24);
    else if (kind === 'spike') spike(g, 0, 0, 17, o.tier, -1, 0.3);
    else if (kind === 'wall') wall(g, 0, 0, 23, o.tier, -1);
    else if (kind === 'door') door(g, 0, 0, 25, o.tier, -1, false);
    else if (kind === 'pad') pad(g, 0, 0, 24, o.type, -1, -0.5, true, 0);
    else if (kind === 'hat' || kind === 'acc') {
      g.rotate(-Math.PI / 2); g.scale(0.72, 0.72);
      if (kind === 'acc') accessory(g, o.id, 30);
      circle(g, 0, 0, 30); g.fillStyle = TEAM[0].body; g.fill(); outline(g, 2.5);
      if (kind === 'hat') hat(g, o.id, 30);
    }
    g.restore();
  }

  TR.Art = { ground: ground, building: building, player: player, arrow: arrow, icon: icon, TEAM: TEAM, TIER: TIER, INK: INK };
})(typeof globalThis !== 'undefined' ? globalThis : this);
