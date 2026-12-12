// Browser client: input, rendering, HUD. All game rules live in sim.js.
(function () {
  'use strict';
  var TR = window.TR;
  var $ = function (id) { return document.getElementById(id); };
  var canvas = $('view'), ctx = canvas.getContext('2d');

  var MODES = {
    duel: 'Duel: full fight',
    melee: 'Drill: melee only',
    spikes: 'Drill: bot uses traps only',
    chaser: 'Drill: chaser dummy (practise triples)',
    still: 'Drill: standing dummy'
  };

  var settings = { mode: 'duel', level: 'medium', weapon: 'sword', tier: 'sapphire', botWeapon: 'same', infinite: true };
  try {
    var saved = JSON.parse(localStorage.getItem('arena-trainer-settings-v2') || 'null');
    if (saved) for (var k in settings) if (saved[k] !== undefined) settings[k] = saved[k];
  } catch (e) { /* storage unavailable: defaults are fine */ }
  function save() { try { localStorage.setItem('arena-trainer-settings-v2', JSON.stringify(settings)); } catch (e) { /* ignore */ } }

  function fillSelect(el, entries, value) {
    el.innerHTML = '';
    entries.forEach(function (e) {
      var o = document.createElement('option');
      o.value = e[0]; o.textContent = e[1];
      el.appendChild(o);
    });
    el.value = value;
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  fillSelect($('mode'), Object.keys(MODES).map(function (m) { return [m, MODES[m]]; }), settings.mode);
  fillSelect($('level'), TR.LEVELS.map(function (l) { return [l, TR.DIFFICULTY[l].label]; }), settings.level);
  fillSelect($('weapon'), TR.WEAPON_TYPES.map(function (w) { return [w, cap(w)]; }), settings.weapon);
  fillSelect($('botWeapon'), [['same', 'Same as mine']].concat(TR.WEAPON_TYPES.map(function (w) { return [w, cap(w)]; })), settings.botWeapon);
  fillSelect($('tier'), TR.TIERS.map(function (t) { return [t, cap(t)]; }), settings.tier);
  $('infinite').checked = settings.infinite;

  var sim, bot, score = [0, 0], restartAt = 0, floaters = [], shake = 0, seed = 1, summary = null;
  var startAt = 0;
  var keys = {}, mouse = { x: 0, y: 0, down: false }, pendingSelect = null, paused = false;

  function newRound() {
    var lo0 = { weapon: settings.weapon, tier: settings.tier, infinite: settings.infinite };
    var lo1 = { weapon: settings.botWeapon === 'same' ? settings.weapon : settings.botWeapon, tier: settings.tier, infinite: settings.infinite };
    sim = new TR.Sim({ loadouts: [lo0, lo1] });
    bot = new TR.Bot(sim, 1, { level: settings.level, mode: settings.mode, seed: seed++ });
    floaters = []; restartAt = 0; summary = null; startAt = performance.now() + 1500;
    $('banner').className = 'banner';
    updateHud(true);
  }

  ['mode', 'level', 'weapon', 'botWeapon', 'tier'].forEach(function (id) {
    $(id).addEventListener('change', function () { settings[id] = $(id).value; save(); score = [0, 0]; newRound(); $(id).blur(); });
  });
  $('infinite').addEventListener('change', function () { settings.infinite = $('infinite').checked; save(); newRound(); $('infinite').blur(); });
  $('restart').addEventListener('click', function () { newRound(); $('restart').blur(); });
  $('helpBtn').addEventListener('click', function () { $('help').classList.toggle('open'); $('helpBtn').blur(); });
  $('panelBtn').addEventListener('click', function () { $('panel').classList.toggle('collapsed'); $('panelBtn').blur(); });

  var SELECT_KEYS = { Digit1: 'weapon', Digit2: 'food', KeyQ: 'food', Digit3: 'spike', KeyE: 'spike', Space: 'spike', Digit4: 'wall', KeyR: 'wall' };
  window.addEventListener('keydown', function (e) {
    if (e.target && /SELECT|INPUT|BUTTON/.test(e.target.tagName)) return;
    keys[e.code] = true;
    if (SELECT_KEYS[e.code]) { pendingSelect = SELECT_KEYS[e.code]; e.preventDefault(); }
    if (e.code === 'KeyP') paused = !paused;
    if (e.code === 'Enter' && sim.over) newRound();
    if (/^Arrow/.test(e.code)) e.preventDefault();
  });
  window.addEventListener('keyup', function (e) { keys[e.code] = false; });
  window.addEventListener('blur', function () { keys = {}; mouse.down = false; });
  canvas.addEventListener('mousemove', function (e) { mouse.x = e.clientX; mouse.y = e.clientY; });
  canvas.addEventListener('mousedown', function (e) { if (e.button === 0) { mouse.down = true; mouse.x = e.clientX; mouse.y = e.clientY; } e.preventDefault(); });
  window.addEventListener('mouseup', function (e) { if (e.button === 0) mouse.down = false; });
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  document.querySelectorAll('.slot').forEach(function (el) {
    el.addEventListener('click', function () { pendingSelect = el.dataset.item; });
  });

  var W = 0, H = 0, DPR = 1, zoom = 1;
  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    zoom = Math.max(0.45, Math.min(1.25, Math.min(W / 1150, H / 720)));
  }
  window.addEventListener('resize', resize);
  resize();

  var palette = {};
  function readPalette() {
    var cs = getComputedStyle(document.documentElement);
    ['floor', 'grid', 'edge', 'me', 'me-dark', 'foe', 'foe-dark', 'spike-me', 'spike-foe', 'wall-me', 'wall-foe', 'ink', 'ok', 'bad', 'heal', 'steel'].forEach(function (n) {
      palette[n] = cs.getPropertyValue('--' + n).trim();
    });
  }
  readPalette();
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', readPalette);
  }
  new MutationObserver(readPalette).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  function humanInput() {
    var mx = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
    var my = (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0);
    var inp = { mx: mx, my: my, aim: Math.atan2(mouse.y - H / 2, mouse.x - W / 2), select: pendingSelect, use: mouse.down };
    pendingSelect = null;
    return inp;
  }

  function onEvents() {
    for (var i = 0; i < sim.events.length; i++) {
      var e = sim.events[i];
      if (e.type === 'hurt') {
        floaters.push({ x: e.x + (Math.random() - 0.5) * 24, y: e.y - 34, text: '-' + e.amount, color: e.who === 0 ? palette.bad : palette.ink, t: 0.8 });
        if (e.who === 0) shake = Math.min(10, shake + (e.source === 'melee' ? 7 : 2.5));
      } else if (e.type === 'eat' && e.amount > 0) {
        floaters.push({ x: e.x, y: e.y - 34, text: '+' + e.amount, color: palette.heal, t: 0.8 });
      } else if (e.type === 'death') {
        var won = e.who === 1;
        score[won ? 0 : 1]++;
        restartAt = performance.now() + sim.cfg.roundRestartDelay * 1000;
        var cause = e.source === 'spike' ? 'spike damage' : 'a melee hit';
        var p = sim.players[0], q = sim.players[1];
        summary = (won ? 'You won' : 'You lost') + ' in ' + sim.time.toFixed(1) + 's. Final blow: ' + cause + '.';
        var techs = {};
        bot.log.forEach(function (l) { techs[l.name] = (techs[l.name] || 0) + 1; });
        var tl = Object.keys(techs).map(function (n) { return n + ' x' + techs[n]; }).join(', ');
        $('bannerTitle').textContent = won ? 'Round won' : 'Round lost';
        $('bannerText').textContent = summary;
        $('bannerStats').textContent = 'Your hits ' + p.stats.hits + '/' + p.stats.swings + ', spike damage dealt ' + p.stats.spikeDealt +
          '. Bot hits ' + q.stats.hits + '/' + q.stats.swings + ', spike damage dealt ' + q.stats.spikeDealt + (tl ? '. Bot used: ' + tl + '.' : '.');
        $('banner').className = 'banner open ' + (won ? 'won' : 'lost');
      }
    }
  }

  var lastHud = '';
  function updateHud(force) {
    var p = sim.players[0];
    var txt = [p.item, p.res.wood, p.res.stone, p.res.gold, p.res.food, p.count.spike, p.count.wall, score[0], score[1], bot.technique, p.infinite].join('|');
    if (!force && txt === lastHud) return;
    lastHud = txt;
    document.querySelectorAll('.slot').forEach(function (el) { el.classList.toggle('active', el.dataset.item === p.item); });
    $('res').textContent = p.infinite ? 'Resources: unlimited' :
      'Wood ' + p.res.wood + '   Stone ' + p.res.stone + '   Gold ' + p.res.gold + '   Food ' + p.res.food;
    $('cntSpike').textContent = p.count.spike + '/' + p.spike.max;
    $('cntWall').textContent = p.count.wall + '/' + p.wall.max;
    $('score').textContent = 'You ' + score[0] + ' : ' + score[1] + ' Bot';
    $('tech').textContent = bot.technique ? 'Bot: ' + bot.technique : '';
  }

  // ---------- drawing ----------
  function drawSpike(b, mine) {
    var n = 10, r0 = b.r * 0.62, r1 = b.r;
    ctx.beginPath();
    for (var i = 0; i < n * 2; i++) {
      var a = i * Math.PI / n + b.id * 0.7, r = i % 2 ? r0 : r1;
      ctx.lineTo(b.x + Math.cos(a) * r, b.y + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fillStyle = palette.steel; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = palette.edge; ctx.stroke();
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 0.5, 0, 6.2832);
    ctx.fillStyle = mine ? palette['spike-me'] : palette['spike-foe']; ctx.fill(); ctx.stroke();
  }
  function drawWall(b, mine) {
    ctx.beginPath();
    for (var i = 0; i < 6; i++) { var a = i * Math.PI / 3 + 0.52; ctx.lineTo(b.x + Math.cos(a) * b.r, b.y + Math.sin(a) * b.r); }
    ctx.closePath();
    ctx.fillStyle = mine ? palette['wall-me'] : palette['wall-foe']; ctx.fill();
    ctx.lineWidth = 3; ctx.strokeStyle = palette.edge; ctx.stroke();
  }
  function drawBuilding(b) {
    var mine = b.owner === 0;
    if (b.hurt > 0) ctx.globalAlpha = 0.6;
    if (b.kind === 'spike') drawSpike(b, mine); else drawWall(b, mine);
    ctx.globalAlpha = 1;
    if (b.hp < b.maxHp) {
      ctx.fillStyle = palette.edge; ctx.fillRect(b.x - 20, b.y + b.r + 5, 40, 5);
      ctx.fillStyle = palette.ok; ctx.fillRect(b.x - 20, b.y + b.r + 5, 40 * Math.max(0, b.hp / b.maxHp), 5);
    }
  }
  function drawPlayer(p, body, dark, label) {
    if (!p.alive) return;
    ctx.save();
    ctx.translate(p.x, p.y);
    var sw = p.swingAnim > 0 ? Math.sin((1 - p.swingAnim / 0.28) * Math.PI) : 0;
    ctx.rotate(p.aim + (p.item === 'weapon' ? (0.9 - sw * 1.8) * (p.swingAnim > 0 ? 1 : 0) : 0));
    ctx.lineWidth = 3; ctx.strokeStyle = palette.edge;
    // held item
    if (p.item === 'weapon') {
      var len = p.weapon.range + 6, wide = p.weaponType === 'hammer' || p.weaponType === 'axe';
      ctx.fillStyle = palette.steel;
      ctx.beginPath();
      if (p.weaponType === 'spear') { ctx.rect(p.r - 6, -3, len - 10, 6); ctx.moveTo(p.r + len - 16, -9); ctx.lineTo(p.r + len + 4, 0); ctx.lineTo(p.r + len - 16, 9); ctx.closePath(); }
      else if (wide) { ctx.rect(p.r - 6, -3, len - 14, 6); ctx.rect(p.r + len - 26, -15, 20, 30); }
      else if (p.weaponType === 'daggers') { ctx.moveTo(p.r - 2, 10); ctx.lineTo(p.r + len - 8, 15); ctx.lineTo(p.r - 2, 20); ctx.closePath(); ctx.moveTo(p.r - 2, -10); ctx.lineTo(p.r + len - 8, -15); ctx.lineTo(p.r - 2, -20); ctx.closePath(); }
      else { ctx.moveTo(p.r - 6, -6); ctx.lineTo(p.r + len - 12, -5); ctx.lineTo(p.r + len, 0); ctx.lineTo(p.r + len - 12, 5); ctx.lineTo(p.r - 6, 6); ctx.closePath(); }
      ctx.fill(); ctx.stroke();
    } else {
      ctx.fillStyle = p.item === 'food' ? palette.heal : p.item === 'spike' ? palette.steel : palette['wall-me'];
      ctx.beginPath(); ctx.arc(p.r + 10, 0, 10, 0, 6.2832); ctx.fill(); ctx.stroke();
    }
    // hands
    ctx.fillStyle = dark;
    ctx.beginPath(); ctx.arc(p.r * 0.72, -p.r * 0.62, 9, 0, 6.2832); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(p.r * 0.72, p.r * 0.62, 9, 0, 6.2832); ctx.fill(); ctx.stroke();
    // body
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.arc(0, 0, p.r, 0, 6.2832); ctx.fill(); ctx.stroke();
    ctx.fillStyle = dark;
    ctx.beginPath(); ctx.arc(p.r * 0.35, 0, p.r * 0.22, 0, 6.2832); ctx.fill();
    ctx.restore();
    // health bar and name
    var bw = 64;
    ctx.fillStyle = palette.edge; ctx.fillRect(p.x - bw / 2 - 2, p.y + p.r + 10, bw + 4, 10);
    ctx.fillStyle = p.hp > 35 ? palette.ok : palette.bad;
    ctx.fillRect(p.x - bw / 2, p.y + p.r + 12, bw * p.hp / sim.cfg.playerHp, 6);
    ctx.fillStyle = palette.ink; ctx.font = '600 13px system-ui, sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(label, p.x, p.y - p.r - 12);
  }

  function draw(dtReal) {
    var me = sim.players[0], c = sim.cfg;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = palette.edge; ctx.fillRect(0, 0, W, H);
    shake = Math.max(0, shake - dtReal * 40);
    var sx = (Math.random() - 0.5) * shake, sy = (Math.random() - 0.5) * shake;
    ctx.translate(W / 2 + sx, H / 2 + sy); ctx.scale(zoom, zoom); ctx.translate(-me.x, -me.y);

    ctx.fillStyle = palette.floor; ctx.fillRect(0, 0, c.arenaSize, c.arenaSize);
    ctx.strokeStyle = palette.grid; ctx.lineWidth = 1; ctx.beginPath();
    for (var g = 0; g <= c.arenaSize; g += 75) { ctx.moveTo(g, 0); ctx.lineTo(g, c.arenaSize); ctx.moveTo(0, g); ctx.lineTo(c.arenaSize, g); }
    ctx.stroke();
    ctx.strokeStyle = palette.ink; ctx.lineWidth = 4; ctx.strokeRect(0, 0, c.arenaSize, c.arenaSize);

    for (var i = 0; i < sim.buildings.length; i++) drawBuilding(sim.buildings[i]);

    // placement preview: where the spike or wall will land, and whether it is allowed
    if (me.alive && (me.item === 'spike' || me.item === 'wall')) {
      var aim = Math.atan2(mouse.y - H / 2, mouse.x - W / 2);
      var R = sim.buildRadius(me.item), dd = me.r + R + c.placeGap;
      var ok = !!sim.placement(me, me.item, aim);
      ctx.beginPath(); ctx.arc(me.x + Math.cos(aim) * dd, me.y + Math.sin(aim) * dd, R, 0, 6.2832);
      ctx.globalAlpha = 0.35; ctx.fillStyle = ok ? palette.ok : palette.bad; ctx.fill();
      ctx.globalAlpha = 1; ctx.lineWidth = 2; ctx.strokeStyle = ok ? palette.ok : palette.bad; ctx.stroke();
    }

    drawPlayer(sim.players[1], palette.foe, palette['foe-dark'], 'Bot (' + TR.DIFFICULTY[settings.level].label + ')');
    drawPlayer(me, palette.me, palette['me-dark'], 'You');

    ctx.font = '700 18px system-ui, sans-serif'; ctx.textAlign = 'center';
    for (var f = floaters.length - 1; f >= 0; f--) {
      var fl = floaters[f];
      fl.t -= dtReal; fl.y -= dtReal * 36;
      if (fl.t <= 0) { floaters.splice(f, 1); continue; }
      ctx.globalAlpha = Math.min(1, fl.t * 2.5); ctx.fillStyle = fl.color; ctx.fillText(fl.text, fl.x, fl.y);
    }
    ctx.globalAlpha = 1;

    // weapon reload ring around the cursor
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (me.alive && me.item === 'weapon' && me.cd.weapon > 0) {
      ctx.beginPath(); ctx.arc(mouse.x, mouse.y, 14, -Math.PI / 2, -Math.PI / 2 + 6.2832 * (1 - me.cd.weapon / me.weapon.reload));
      ctx.lineWidth = 3; ctx.strokeStyle = palette.ink; ctx.stroke();
    }
  }

  // ---------- loop ----------
  var acc = 0, last = performance.now();
  function frame(now) {
    var dtReal = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!paused) {
      acc += dtReal;
      var steps = 0;
      while (acc >= sim.dt && steps < 6) {
        if (!sim.over) {
          // short get-ready window: you can move and pre-select, the bot waits
          sim.step([humanInput(), now < startAt ? { aim: Math.PI } : bot.act()]);
          onEvents();
        }
        acc -= sim.dt; steps++;
      }
      if (steps === 6) acc = 0;
    }
    if (restartAt && now >= restartAt) newRound();
    draw(dtReal);
    updateHud(false);
    $('paused').style.display = paused ? 'block' : 'none';
    $('ready').style.display = !paused && now < startAt ? 'block' : 'none';
    requestAnimationFrame(frame);
  }
  if (window.innerWidth < 760) { $('panel').classList.add('collapsed'); $('help').classList.remove('open'); }
  newRound();
  requestAnimationFrame(frame);

  // small hook for automated checks
  window.__arena = { get sim() { return sim; }, get bot() { return bot; }, settings: settings, newRound: newRound };
})();
