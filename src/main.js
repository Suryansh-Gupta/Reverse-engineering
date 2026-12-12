// Browser client: input, HUD, shop, keybinds, tournament flow. Game rules live in sim.js, drawing in art.js.
(function () {
  'use strict';
  var TR = window.TR, Art = TR.Art;
  var $ = function (id) { return document.getElementById(id); };
  var canvas = $('view'), ctx = canvas.getContext('2d');
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  // ---------- saved state ----------
  function load(key, fallback) {
    try { var v = JSON.parse(localStorage.getItem(key) || 'null'); return v === null ? fallback : v; } catch (e) { return fallback; }
  }
  function store(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* storage unavailable */ } }

  var MODES = {
    tournament: 'Tournament: beat all five bots',
    duel: 'Free duel',
    melee: 'Drill: melee only',
    spikes: 'Drill: bot uses traps only',
    chaser: 'Drill: chaser dummy',
    still: 'Drill: standing dummy'
  };
  var DEFAULTS = { mode: 'tournament', level: 'hard', startStage: 'easy', speed: 100, weapon: 'daggers', secondary: 'shield', pad: 'boost', tier: 'sapphire',
    hat: 'none', acc: 'dark', botGear: 'mirror', infinite: true, sound: true,
    pins: { hat: ['none', 'marlou', 'clown', 'knight', 'bandage'], acc: ['none', 'dark', 'angel'] } };
  var settings = Object.assign({}, DEFAULTS, load('arena-settings-v4', {}));
  if (!settings.pins || !settings.pins.hat || !settings.pins.acc) settings.pins = JSON.parse(JSON.stringify(DEFAULTS.pins));
  function saveSettings() { store('arena-settings-v4', settings); }

  // Default keys. Two keys per action; change them under Settings.
  var ACTIONS = [
    ['up', 'Move up'], ['down', 'Move down'], ['left', 'Move left'], ['right', 'Move right'],
    ['weapon', 'Weapon'], ['secondary', 'Shield / bow'], ['food', 'Mushroom Soup'], ['wall', 'Wall'], ['spike', 'Spike'], ['door', 'Door'], ['pad', 'Pad'],
    ['shop', 'Open hat shop'], ['wings', 'Open wing shop'], ['auto', 'Auto-attack on / off'], ['attack', 'Attack'], ['pause', 'Pause']
  ];
  // The player's own bindings, decoded against the game's Settings > Controls list
  // (defaults there: Secondary P, Booster F, Food B, Spike H, Wall U, Door V, Auto-Attack E, Attack N, Hat Shop C, Wing Shop :).
  var DEFAULT_KEYS = {
    up: ['KeyW', 'ArrowUp'], down: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
    weapon: ['Space', 'Digit1'], secondary: ['AltRight', 'AltLeft'], food: ['KeyQ', 'Digit2'], wall: ['KeyU', ''], spike: ['KeyV', ''],
    door: ['KeyH', ''], pad: ['KeyF', ''], shop: ['KeyC', ''], wings: ['Slash', ''], auto: ['KeyE', ''], attack: ['KeyN', ''], pause: ['KeyP', '']
  };
  var keysFor = JSON.parse(JSON.stringify(DEFAULT_KEYS));
  (function () { var k = load('arena-keys-v9', null); if (k) for (var a in keysFor) if (Array.isArray(k[a])) keysFor[a] = [k[a][0] || '', k[a][1] || '']; })();
  var actionOf = {};
  function rebuildKeyMap() { actionOf = {}; for (var a in keysFor) keysFor[a].forEach(function (c) { if (c) actionOf[c] = a; }); }
  rebuildKeyMap();
  function keyName(code) {
    if (!code) return '—';
    return code.replace(/^Key/, '').replace(/^Digit/, '').replace(/^Arrow/, '').replace(/^Numpad/, 'Num ')
      .replace('ShiftLeft', 'L Shift').replace('ShiftRight', 'R Shift').replace('ControlLeft', 'L Ctrl').replace('ControlRight', 'R Ctrl')
      .replace('AltLeft', 'L Opt').replace('AltRight', 'R Opt').replace('Backquote', '`').replace('Minus', '-').replace('Equal', '=')
      .replace('BracketLeft', '[').replace('BracketRight', ']').replace('Semicolon', ';').replace('Quote', "'").replace('Comma', ',')
      .replace('Period', '.').replace('Slash', '/').replace('Backslash', '\\');
  }

  // ---------- sound ----------
  var audio = null;
  function beep(freq, dur, type, vol, slide) {
    if (!settings.sound) return;
    try {
      if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
      var o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
      o.type = type || 'square'; o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
      g.gain.setValueAtTime(vol || 0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(audio.destination); o.start(t); o.stop(t + dur);
    } catch (e) { /* no audio */ }
  }

  // ---------- match state ----------
  var sim, bot, seed = 1, floaters = [], shake = 0, hitFlash = 0, startAt = 0, restartAt = 0, paused = false;
  var score = [0, 0];                      // free duel / drill running score
  var tour = { stage: Math.max(0, TR.LEVELS.indexOf(settings.startStage)), wins: 0, losses: 0, state: 'playing' }; // state: playing | won | out
  var ROUNDS_TO_WIN = 2;
  var held = {}, mouse = { x: 0, y: 0, down: false }, pendingSelect = null, quickLatch = null, autoAttack = false;
  var QUICK = []; // player: the key only selects; a click places or eats

  function pick(arr, rnd) { return arr[Math.floor(rnd() * arr.length)]; }
  function botLoadout() {
    var lo = { weapon: settings.weapon, tier: settings.tier, secondary: settings.secondary, pad: settings.pad, hat: settings.hat, acc: settings.acc, infinite: settings.infinite };
    if (settings.botGear === 'random') {
      var rnd = TR.rng(seed * 131 + 9);
      lo.weapon = pick(TR.WEAPON_TYPES, rnd); lo.secondary = pick(['shield', 'bow', 'shield'], rnd); lo.pad = pick(TR.PADS, rnd);
      lo.hat = pick(['none', 'marlou', 'knight', 'clown', 'bandage', 'spring', 'anvil', 'circuit'], rnd);
      lo.acc = { sword: 'dragonic', katana: 'dragonic', daggers: 'dark', axe: 'demon', spear: 'baby', hammer: 'angel' }[lo.weapon];
    } else if (settings.botGear === 'plain') { lo.hat = 'none'; lo.acc = 'none'; }
    return lo;
  }
  function currentLevel() { return settings.mode === 'tournament' ? TR.LEVELS[tour.stage] : settings.level; }
  function botMode() { return settings.mode === 'tournament' ? 'duel' : settings.mode; }

  function newRound() {
    var me = { weapon: settings.weapon, tier: settings.tier, secondary: settings.secondary, pad: settings.pad, hat: settings.hat, acc: settings.acc, infinite: settings.infinite };
    sim = new TR.Sim({ loadouts: [me, botLoadout()], config: { speedScale: TR.CONFIG.speedScale * settings.speed / 100 } });
    bot = new TR.Bot(sim, 1, { level: currentLevel(), mode: botMode(), seed: seed++ });
    floaters = []; restartAt = 0; startAt = performance.now() + 1600;
    $('banner').classList.remove('open');
    buildHotbar(); updateHud(true); renderBracket();
  }
  function resetTournament() { tour = { stage: Math.max(0, TR.LEVELS.indexOf(settings.startStage)), wins: 0, losses: 0, state: 'playing' }; }
  function fullRestart() { score = [0, 0]; resetTournament(); newRound(); }

  // ---------- hotbar ----------
  function buildHotbar() {
    var bar = $('slots'), p = sim.players[0];
    bar.innerHTML = '';
    renderQuick();
    TR.SLOTS.forEach(function (slot, i) {
      var el = document.createElement('button');
      el.className = 'slot'; el.dataset.item = slot; el.type = 'button';
      var cv = document.createElement('canvas'); cv.width = cv.height = 96;
      if (slot === 'weapon') Art.icon(cv, 'weapon', { type: p.weaponType, tier: p.tier });
      else if (slot === 'secondary') Art.icon(cv, p.secondaryType, { tier: p.tier });
      else if (slot === 'pad') Art.icon(cv, 'pad', { type: p.padType });
      else Art.icon(cv, slot, { tier: p.tier });
      var key = document.createElement('span'); key.className = 'key';
      key.textContent = keysFor[slot].filter(Boolean).map(keyName)[0] || '—';
      var cnt = document.createElement('span'); cnt.className = 'cnt'; cnt.id = 'cnt-' + slot;
      el.appendChild(cv); el.appendChild(key); el.appendChild(cnt);
      el.title = slotTitle(slot, p);
      if (slot === 'secondary' && p.secondaryType === 'none') el.disabled = true;
      el.addEventListener('click', function () { pendingSelect = slot; el.blur(); });
      bar.appendChild(el);
    });
  }
  function slotTitle(slot, p) {
    if (slot === 'weapon') return cap(p.tier) + ' ' + p.weaponType + ': ' + p.weapon.damage + ' damage, ' + p.weapon.reload + 's reload';
    if (slot === 'secondary') return p.secondaryType === 'shield' ? 'Shield: blocks ' + Math.round(p.shield.protection * 100) + '% from the front while held'
      : p.secondaryType === 'bow' ? 'Bow: ' + p.bow.damage + ' damage, ' + p.bow.reload + 's reload' : 'No secondary';
    if (slot === 'food') return 'Mushroom Soup: heals ' + p.food.heal + ' at once, then ' + p.food.healOt + ' x ' + p.food.otTicks + ' over time';
    if (slot === 'spike') return 'Spike: ' + p.spike.damage + ' damage per tick to the enemy';
    if (slot === 'pad') return { boost: 'Boost pad: flings whoever steps on it', trap: 'Bear trap: ' + p.pad.damage + ' damage and a stun', heal: 'Heal pad: heals you while you stand on it' }[p.padType];
    return cap(slot);
  }

  var lastHud = '';
  function updateHud(force) {
    var p = sim.players[0], q = sim.players[1];
    var sig = [p.item, Math.ceil(p.hp), Math.ceil(q.hp), p.res.wood, p.res.stone, p.res.gold, p.res.food, p.count.spike, p.count.wall, p.count.door, p.count.pad,
      score[0], score[1], bot.technique, p.infinite, p.hat, p.acc].join('|');
    if (!force && sig === lastHud) return;
    lastHud = sig;
    document.querySelectorAll('.slot').forEach(function (el) { el.classList.toggle('active', el.dataset.item === p.item); });
    ['spike', 'wall', 'door', 'pad'].forEach(function (k) { var e = $('cnt-' + k); if (e) e.textContent = p.count[k] + '/' + p[k].max; });
    var inf = p.infinite;
    $('rWood').textContent = inf ? '∞' : p.res.wood; $('rStone').textContent = inf ? '∞' : p.res.stone;
    $('rGold').textContent = inf ? '∞' : p.res.gold; $('rFood').textContent = inf ? '∞' : p.res.food;
    $('hpMe').style.width = Math.max(0, p.hp) + '%'; $('hpMeText').textContent = Math.ceil(p.hp);
    $('hpBot').style.width = Math.max(0, q.hp) + '%'; $('hpBotText').textContent = Math.ceil(q.hp);
    $('botName').textContent = 'Bot · ' + TR.DIFFICULTY[currentLevel()].label;
    $('tech').textContent = (autoAttack ? 'Auto attack on · ' : '') + (bot.technique ? 'Bot: ' + bot.technique : '');
    $('gear').textContent = TR.HATS[p.hat].name + ' · ' + TR.ACCESSORIES[p.acc].name;
  }

  function renderBracket() {
    var el = $('bracket');
    el.innerHTML = '';
    if (settings.mode !== 'tournament') {
      el.textContent = MODES[settings.mode].replace(/^Drill: /, '') + ' · You ' + score[0] + ' : ' + score[1] + ' Bot';
      return;
    }
    TR.LEVELS.forEach(function (l, i) {
      var s = document.createElement('span');
      s.className = 'stage' + (i < tour.stage || tour.state === 'won' ? ' done' : i === tour.stage ? ' now' : '');
      s.textContent = TR.DIFFICULTY[l].label;
      el.appendChild(s);
    });
    var r = document.createElement('span'); r.className = 'rounds';
    r.textContent = 'Rounds ' + tour.wins + ' : ' + tour.losses + ' (first to ' + ROUNDS_TO_WIN + ')';
    el.appendChild(r);
  }

  // ---------- round results ----------
  function onDeath(e) {
    var won = e.who === 1, p = sim.players[0], q = sim.players[1];
    var cause = { spike: 'spike damage', melee: 'a melee hit', arrow: 'an arrow', trap: 'a bear trap' }[e.source] || e.source;
    var title = won ? 'Round won' : 'Round lost', next = 'Next round starts shortly. Press Enter to start now.';
    if (settings.mode === 'tournament') {
      if (won) tour.wins++; else tour.losses++;
      if (tour.wins >= ROUNDS_TO_WIN) {
        if (tour.stage >= TR.LEVELS.length - 1) { tour.state = 'won'; title = 'Tournament won'; next = 'You beat every bot. Press Enter to run it again.'; }
        else { title = 'Match won: ' + TR.DIFFICULTY[TR.LEVELS[tour.stage]].label + ' beaten'; tour.stage++; tour.wins = 0; tour.losses = 0; next = 'Next opponent: ' + TR.DIFFICULTY[TR.LEVELS[tour.stage]].label + '.'; }
      } else if (tour.losses >= ROUNDS_TO_WIN) { tour.state = 'out'; title = 'Knocked out by ' + TR.DIFFICULTY[TR.LEVELS[tour.stage]].label; next = 'Press Enter to start the tournament again.'; }
    } else score[won ? 0 : 1]++;
    var techs = {};
    bot.log.forEach(function (l) { techs[l.name] = (techs[l.name] || 0) + 1; });
    var tl = Object.keys(techs).map(function (n) { return n + ' ×' + techs[n]; }).join(', ');
    $('bannerTitle').textContent = title;
    $('bannerText').textContent = (won ? 'You won' : 'You lost') + ' the round in ' + sim.time.toFixed(1) + 's. Final blow: ' + cause + '.';
    $('bannerStats').textContent = 'You: ' + p.stats.hits + '/' + p.stats.swings + ' swings landed, ' + Math.round(p.stats.spikeDealt) + ' spike damage, ' + Math.round(p.stats.healed) + ' healed. ' +
      'Bot: ' + q.stats.hits + '/' + q.stats.swings + ' swings landed, ' + Math.round(q.stats.spikeDealt) + ' spike damage.' + (tl ? ' Bot used: ' + tl + '.' : '');
    $('bannerNext').textContent = next;
    $('banner').className = 'banner open ' + (won ? 'won' : 'lost');
    restartAt = tour.state === 'playing' || settings.mode !== 'tournament' ? performance.now() + sim.cfg.roundRestartDelay * 1000 : 0;
    beep(won ? 520 : 180, 0.5, 'triangle', 0.07, won ? 1.8 : 0.5);
    renderBracket();
  }
  function advance() {
    if (settings.mode === 'tournament' && tour.state !== 'playing') resetTournament();
    newRound();
  }

  function onEvents() {
    for (var i = 0; i < sim.events.length; i++) {
      var e = sim.events[i];
      if (e.type === 'hurt') {
        floaters.push({ x: e.x + (Math.random() - 0.5) * 26, y: e.y - 38, text: (e.blocked ? 'Blocked -' : '-') + (Math.round(e.amount * 10) / 10), color: e.who === 0 ? '#ff5a5a' : '#ffffff', t: 0.8 });
        if (e.who === 0 && e.amount > 0) { shake = Math.min(26, shake + (e.source === 'spike' ? 7 : 15)); }
        beep(e.source === 'spike' ? 240 : 150, 0.07, 'square', 0.04, 0.6);
      } else if (e.type === 'eat' && e.amount > 0) {
        floaters.push({ x: e.x, y: e.y - 38, text: '+' + Math.round(e.amount), color: '#7dff9a', t: 0.8 });
        if (e.who === 0 && !e.ot) beep(660, 0.06, 'sine', 0.04, 1.3);
      } else if (e.type === 'place') beep(320, 0.05, 'triangle', 0.05, 0.8);
      else if (e.type === 'break') beep(110, 0.15, 'sawtooth', 0.05, 0.5);
      else if (e.type === 'swing' && e.who === 0) beep(420, 0.05, 'sine', 0.025, 0.5);
      else if (e.type === 'shoot') beep(700, 0.08, 'sine', 0.035, 0.4);
      else if (e.type === 'boost') beep(300, 0.18, 'sawtooth', 0.04, 2.5);
      else if (e.type === 'trap') beep(90, 0.25, 'square', 0.07, 0.7);
      else if (e.type === 'denied' && e.who === 0) beep(120, 0.06, 'square', 0.03, 1);
      else if (e.type === 'death') onDeath(e);
    }
  }

  // ---------- input ----------
  var rebinding = null; // { action, index, button }
  function modalOpen() { return document.querySelector('.modal.open') !== null; }
  window.addEventListener('keydown', function (e) {
    if (rebinding) {
      e.preventDefault();
      if (e.code !== 'Escape') {
        var code = (e.code === 'Backspace' || e.code === 'Delete') ? '' : e.code;
        if (code) for (var a in keysFor) keysFor[a] = keysFor[a].map(function (c) { return c === code ? '' : c; });
        keysFor[rebinding.action][rebinding.index] = code;
        store('arena-keys-v9', keysFor); rebuildKeyMap();
      }
      rebinding = null; renderKeys(); buildHotbar(); updateHud(true);
      return;
    }
    if (e.code === 'Escape') { closeModals(); return; }
    if (e.target && /SELECT|INPUT|TEXTAREA/.test(e.target.tagName)) return;
    var act = actionOf[e.code];
    if (e.code === 'Enter' && (sim.over || tour.state !== 'playing')) { advance(); return; }
    if (!act) return;
    e.preventDefault();
    if (e.repeat) return;
    if (act === 'shop' || act === 'wings') {
      var want = act === 'shop' ? 'hat' : 'acc', open = $('shop').classList.contains('open');
      if (open && shopTab !== want) { shopTab = want; shopSel = null; renderShop(); } else { shopTab = want; shopSel = null; toggleModal('shop'); }
      return;
    }
    if (act === 'pause') { paused = !paused; return; }
    if (modalOpen() && !$('shop').classList.contains('open')) return;
    if (act === 'auto') { autoAttack = !autoAttack; updateHud(true); return; }
    held[act] = true;
    if (QUICK.indexOf(act) >= 0) quickLatch = act; // these act at once, weapon stays in hand
    else if (TR.SLOTS.indexOf(act) >= 0) pendingSelect = act;
  });
  window.addEventListener('keyup', function (e) { var act = actionOf[e.code]; if (act) held[act] = false; });
  window.addEventListener('blur', function () { held = {}; mouse.down = false; });
  canvas.addEventListener('mousemove', function (e) { mouse.x = e.clientX; mouse.y = e.clientY; });
  canvas.addEventListener('mousedown', function (e) { if (e.button === 0) { mouse.down = true; mouse.latch = true; mouse.x = e.clientX; mouse.y = e.clientY; } e.preventDefault(); });
  window.addEventListener('mouseup', function (e) { if (e.button === 0) mouse.down = false; });
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  canvas.addEventListener('wheel', function (e) {   // scroll cycles the hotbar
    var p = sim.players[0], i = TR.SLOTS.indexOf(p.item), n = TR.SLOTS.length;
    for (var k = 0; k < n; k++) { i = (i + (e.deltaY > 0 ? 1 : n - 1)) % n; if (!(TR.SLOTS[i] === 'secondary' && p.secondaryType === 'none')) break; }
    pendingSelect = TR.SLOTS[i]; e.preventDefault();
  }, { passive: false });

  function humanInput() {
    var inp = {
      mx: (held.right ? 1 : 0) - (held.left ? 1 : 0), my: (held.down ? 1 : 0) - (held.up ? 1 : 0),
      aim: Math.atan2(mouse.y - H / 2, mouse.x - W / 2), select: pendingSelect, use: mouse.down || !!mouse.latch || !!held.attack || (autoAttack && sim.players[0].item === 'weapon'),
      quick: quickLatch || QUICK.filter(function (k) { return held[k]; })[0] || null
    };
    pendingSelect = null; quickLatch = null; mouse.latch = false; // a click shorter than one frame still counts once
    return inp;
  }

  // ---------- modals: setup, shop, keys ----------
  function closeModals() { document.querySelectorAll('.modal.open').forEach(function (m) { m.classList.remove('open'); }); rebinding = null; }
  function toggleModal(id) {
    var m = $(id), was = m.classList.contains('open');
    closeModals();
    if (!was) { m.classList.add('open'); if (id === 'shop') renderShop(); if (id === 'keys') renderKeys(); }
  }
  ['setup', 'shop', 'keys', 'help'].forEach(function (id) {
    $('btn-' + id).addEventListener('click', function () { toggleModal(id); $('btn-' + id).blur(); });
  });
  document.querySelectorAll('.modal .close').forEach(function (b) { b.addEventListener('click', closeModals); });

  function fill(id, entries, value) {
    var el = $(id); el.innerHTML = '';
    entries.forEach(function (e) { var o = document.createElement('option'); o.value = e[0]; o.textContent = e[1]; el.appendChild(o); });
    el.value = value;
  }
  fill('mode', Object.keys(MODES).map(function (m) { return [m, MODES[m]]; }), settings.mode);
  fill('level', TR.LEVELS.map(function (l) { return [l, TR.DIFFICULTY[l].label]; }), settings.level);
  fill('startStage', TR.LEVELS.map(function (l) { return [l, TR.DIFFICULTY[l].label]; }), settings.startStage);
  fill('weapon', TR.WEAPON_TYPES.map(function (w) { return [w, cap(w)]; }), settings.weapon);
  fill('secondary', [['shield', 'Shield'], ['bow', 'Bow'], ['none', 'None']], settings.secondary);
  fill('pad', [['boost', 'Boost pad'], ['trap', 'Bear trap'], ['heal', 'Heal pad']], settings.pad);
  fill('tier', TR.TIERS.map(function (t) { return [t, cap(t)]; }), settings.tier);
  fill('botGear', [['mirror', 'Same as mine'], ['random', 'Random each round'], ['plain', 'My weapons, no hat']], settings.botGear);
  $('infinite').checked = settings.infinite; $('sound').checked = settings.sound;
  ['mode', 'level', 'startStage', 'weapon', 'secondary', 'pad', 'tier', 'botGear'].forEach(function (id) {
    $(id).addEventListener('change', function () { settings[id] = $(id).value; saveSettings(); syncSetup(); fullRestart(); });
  });
  $('infinite').addEventListener('change', function () { settings.infinite = $('infinite').checked; saveSettings(); fullRestart(); });
  $('sound').addEventListener('change', function () { settings.sound = $('sound').checked; saveSettings(); });
  $('restart').addEventListener('click', function () { fullRestart(); closeModals(); });
  function syncSetup() { $('levelRow').style.display = settings.mode === 'tournament' ? 'none' : ''; $('stageRow').style.display = settings.mode === 'tournament' ? '' : 'none'; }
  $('speed').value = settings.speed; $('speedVal').textContent = settings.speed + '%';
  $('speed').addEventListener('input', function () { settings.speed = +$('speed').value; $('speedVal').textContent = settings.speed + '%'; saveSettings(); sim.cfg.speedScale = TR.CONFIG.speedScale * settings.speed / 100; });
  syncSetup();

  // small always-visible rows in the top left: click to swap hat or wings instantly
  function renderQuick() {
    [['quickHats', TR.HATS, 'hat'], ['quickWings', TR.ACCESSORIES, 'acc']].forEach(function (cfg) {
      var row = $(cfg[0]); row.innerHTML = '';
      Object.keys(cfg[1]).forEach(function (id) {
        if (settings.pins[cfg[2]].indexOf(id) < 0 && settings[cfg[2]] !== id) return;
        var b = document.createElement('button'); b.type = 'button'; b.className = 'qbtn' + (settings[cfg[2]] === id ? ' on' : '');
        b.title = cfg[1][id].name + (cfg[1][id].note ? ': ' + cfg[1][id].note : ''); b.setAttribute('aria-label', cfg[1][id].name);
        var cv = document.createElement('canvas'); cv.width = cv.height = 64; Art.icon(cv, cfg[2], { id: id }); b.appendChild(cv);
        b.addEventListener('click', function () {
          settings[cfg[2]] = id; saveSettings();
          sim.setGear(0, settings.hat, settings.acc);
          if (settings.botGear === 'mirror') sim.setGear(1, settings.hat, settings.acc);
          renderShop(); updateHud(true); b.blur();
        });
        row.appendChild(b);
      });
    });
  }
  var shopTab = 'hat', shopSel = null;
  function wearGear(kind, id) {
    settings[kind] = id; saveSettings();
    sim.setGear(0, settings.hat, settings.acc);
    if (settings.botGear === 'mirror') sim.setGear(1, settings.hat, settings.acc);
    renderShop(); updateHud(true);
  }
  function renderShop() {
    renderQuick();
    var list = shopTab === 'hat' ? TR.HATS : TR.ACCESSORIES, grid = $('shopGrid');
    if (!shopSel || !list[shopSel]) shopSel = settings[shopTab];
    document.querySelectorAll('.shopTab').forEach(function (t) { t.classList.toggle('on', t.dataset.tab === shopTab); });
    var keep = grid.scrollTop; grid.innerHTML = '';
    Object.keys(list).forEach(function (id) {
      var b = document.createElement('button'); b.type = 'button'; b.title = list[id].name;
      b.className = 'tile' + (settings[shopTab] === id ? ' on' : '') + (shopSel === id ? ' sel' : '') + (settings.pins[shopTab].indexOf(id) >= 0 ? ' pinned' : '');
      var cv = document.createElement('canvas'); cv.width = cv.height = 96; Art.icon(cv, shopTab, { id: id }); b.appendChild(cv);
      b.addEventListener('click', function (ev) { if (ev.detail > 1) return; shopSel = id; renderShop(); });
      b.addEventListener('dblclick', function () { wearGear(shopTab, id); });
      b.addEventListener('contextmenu', function (ev) { ev.preventDefault(); shopSel = id; wearGear(shopTab, id); });
      grid.appendChild(b);
    });
    grid.scrollTop = keep;
    var it = list[shopSel], pv = $('shopPreview');
    pv.getContext('2d').clearRect(0, 0, pv.width, pv.height); Art.icon(pv, shopTab, { id: shopSel });
    $('shopName').textContent = it.name; $('shopNote').textContent = it.note || 'No effect';
    var worn = settings[shopTab] === shopSel, eq = $('shopEquip');
    eq.textContent = worn ? 'EQUIPPED' : 'EQUIP'; eq.classList.toggle('go', !worn);
    $('shopPin').textContent = settings.pins[shopTab].indexOf(shopSel) >= 0 ? 'UNPIN' : 'PIN';
  }
  $('shopEquip').addEventListener('click', function () { wearGear(shopTab, shopSel); });
  $('shopPin').addEventListener('click', function () { var p = settings.pins[shopTab], at = p.indexOf(shopSel); if (at >= 0) p.splice(at, 1); else p.push(shopSel); saveSettings(); renderShop(); });
  document.querySelectorAll('.shopTab').forEach(function (t) { t.addEventListener('click', function () { shopTab = t.dataset.tab; shopSel = null; $('shopGrid').scrollTop = 0; renderShop(); }); });
  $('shopUp').addEventListener('click', function () { $('shopGrid').scrollTop -= 232; });
  $('shopDown').addEventListener('click', function () { $('shopGrid').scrollTop += 232; });
  $('shopGrid').addEventListener('wheel', function (e) { $('shopGrid').scrollTop += e.deltaY; e.preventDefault(); }, { passive: false });
  function renderKeys() {
    var t = $('keyTable'); t.innerHTML = '';
    ACTIONS.forEach(function (a) {
      var tr = document.createElement('tr'), td = document.createElement('td'); td.textContent = a[1]; tr.appendChild(td);
      [0, 1].forEach(function (i) {
        var c = document.createElement('td'), b = document.createElement('button');
        b.type = 'button'; b.className = 'keybtn'; b.textContent = keyName(keysFor[a[0]][i]);
        b.addEventListener('click', function () { rebinding = { action: a[0], index: i }; renderKeys(); });
        if (rebinding && rebinding.action === a[0] && rebinding.index === i) { b.textContent = 'Press a key…'; b.classList.add('wait'); }
        c.appendChild(b); tr.appendChild(c);
      });
      t.appendChild(tr);
    });
  }
  // Import a settings export from the game. The export names each action by its default key, so only
  // the actions the player has confirmed are certain; the rest are best guesses and are listed as such.
  // export key = the game's default key for that action
  var EXPORT_ACTIONS = { _1: ['weapon', true], p: ['secondary', true], b: ['food', true], h: ['spike', true], u: ['wall', true], v: ['door', true], f: ['pad', true],
    e: ['auto', true], n: ['attack', true], c: ['shop', true], ':': ['wings', true] };
  function codeFromKeyCode(n) {
    if (n >= 65 && n <= 90) return 'Key' + String.fromCharCode(n);
    if (n >= 48 && n <= 57) return 'Digit' + (n - 48);
    if (n >= 96 && n <= 105) return 'Numpad' + (n - 96);
    if (n >= 112 && n <= 123) return 'F' + (n - 111);
    var M = { 8: 'Backspace', 9: 'Tab', 13: 'Enter', 16: 'ShiftLeft', 17: 'ControlLeft', 18: 'AltLeft', 20: 'CapsLock', 32: 'Space', 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown',
      186: 'Semicolon', 187: 'Equal', 188: 'Comma', 189: 'Minus', 190: 'Period', 191: 'Slash', 192: 'Backquote', 219: 'BracketLeft', 220: 'Backslash', 221: 'BracketRight', 222: 'Quote' };
    return M[n] || '';
  }
  function importKeys(text) {
    var data; try { data = JSON.parse(text); } catch (e) { return 'That is not valid JSON. Paste the whole export.'; }
    var kb = data && data.keybinds; if (!kb) return 'No "keybinds" section in that text.';
    var sure = [], guess = [], skipped = [];
    Object.keys(kb).forEach(function (k) {
      var m = EXPORT_ACTIONS[k], code = codeFromKeyCode(+kb[k][0]);
      if (!m || !code) { skipped.push(kb[k][1] || k); return; }
      for (var a in keysFor) keysFor[a] = keysFor[a].map(function (c) { return c === code ? '' : c; });
      keysFor[m[0]][0] = code;
      (m[1] ? sure : guess).push(keyName(code) + ' = ' + m[0]);
    });
    store('arena-keys-v9', keysFor); rebuildKeyMap(); renderKeys(); buildHotbar(); updateHud(true);
    return 'Set: ' + sure.join(', ') + (guess.length ? '. Guessed (check these): ' + guess.join(', ') : '') + (skipped.length ? '. Not used here: ' + skipped.join(', ') : '') + '.';
  }
  $('keyImportBtn').addEventListener('click', function () { $('keyImportMsg').textContent = importKeys($('keyImport').value); });
  $('keysReset').addEventListener('click', function () { keysFor = JSON.parse(JSON.stringify(DEFAULT_KEYS)); store('arena-keys-v9', keysFor); rebuildKeyMap(); renderKeys(); buildHotbar(); updateHud(true); });

  // ---------- drawing ----------
  var W = 0, H = 0, DPR = 1, zoom = 1;
  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR); canvas.height = Math.round(H * DPR);
    zoom = Math.max(0.6, Math.min(1.75, Math.min(W / 1200, H / 740) * 1.3)); // MEASURED in the live game: player radius is 40 px at 1280x760
  }
  window.addEventListener('resize', resize);
  resize();

  var pendingFlash = null;
  function draw(dtReal) {
    var me = sim.players[0], c = sim.cfg, i;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    shake = shake * Math.exp(-dtReal * 9); if (shake < 0.3) shake = 0;
    if (hitFlash > 0) {
      // red flash at the screen edges when you take damage
      hitFlash = Math.max(0, hitFlash - dtReal * 1.6);
      var vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.7);
      vg.addColorStop(0, 'rgba(255,40,40,0)'); vg.addColorStop(1, 'rgba(255,40,40,' + hitFlash.toFixed(3) + ')');
      pendingFlash = vg;
    } else pendingFlash = null;
    ctx.translate(W / 2 + (Math.random() - 0.5) * shake, H / 2 + (Math.random() - 0.5) * shake);
    ctx.scale(zoom, zoom); ctx.translate(-me.x, -me.y);
    Art.ground(ctx, c.arenaSize);

    var flat = { boost: 1, trap: 1, heal: 1 };
    for (i = 0; i < sim.buildings.length; i++) if (flat[sim.buildings[i].kind]) Art.building(ctx, sim.buildings[i], sim.time);
    for (i = 0; i < sim.buildings.length; i++) {
      var b = sim.buildings[i];
      if (flat[b.kind]) continue;
      ctx.fillStyle = 'rgba(20,30,20,0.2)'; ctx.beginPath(); ctx.ellipse(b.x + 3, b.y + 6, b.r, b.r * 0.92, 0, 0, 6.2832); ctx.fill();
      if (b.hurt > 0) ctx.globalAlpha = 0.6;
      Art.building(ctx, b, sim.time);
      ctx.globalAlpha = 1;
    }
    for (i = 0; i < sim.buildings.length; i++) {
      var hb = sim.buildings[i];
      if (hb.owner < 0 || flat[hb.kind]) continue;
      ctx.fillStyle = Art.INK; ctx.fillRect(hb.x - 22, hb.y + hb.r + 4, 44, 7);
      ctx.fillStyle = '#c9d63a'; ctx.fillRect(hb.x - 20, hb.y + hb.r + 6, 40 * Math.max(0, hb.hp / hb.maxHp), 3);
    }

    // placement preview
    if (me.alive && ['spike', 'wall', 'door', 'pad'].indexOf(me.item) >= 0) {
      var aim = Math.atan2(mouse.y - H / 2, mouse.x - W / 2), R = sim.buildRadius(me.item), dd = me.r + R + c.placeGap;
      var ok = !!sim.placement(me, me.item, aim);
      ctx.beginPath(); ctx.arc(me.x + Math.cos(aim) * dd, me.y + Math.sin(aim) * dd, me.item === 'spike' ? c.spikeSpace : R, 0, 6.2832);
      ctx.fillStyle = ok ? 'rgba(255,255,255,0.35)' : 'rgba(255,70,70,0.4)'; ctx.fill();
      ctx.lineWidth = 2.5; ctx.setLineDash([7, 6]); ctx.strokeStyle = ok ? '#ffffff' : '#ff4646'; ctx.stroke(); ctx.setLineDash([]);
    }

    for (i = 1; i >= 0; i--) {
      var p = sim.players[i];
      if (!p.alive) continue;
      Art.player(ctx, p, { time: sim.time });
      // name and health bar under the character
      var bw = 70, by = p.y + p.r + 16;
      ctx.fillStyle = Art.INK; ctx.beginPath(); ctx.roundRect(p.x - bw / 2 - 3, by - 3, bw + 6, 13, 6); ctx.fill();
      ctx.fillStyle = i === 0 ? '#8fe07a' : '#ff6b5a'; ctx.beginPath(); ctx.roundRect(p.x - bw / 2, by, bw * Math.max(0, p.hp) / c.playerHp, 7, 3.5); ctx.fill();
      ctx.font = '700 15px "Baloo 2", system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 4; ctx.strokeStyle = Art.INK; ctx.fillStyle = '#ffffff';
      var label = i === 0 ? 'You' : 'Bot · ' + TR.DIFFICULTY[currentLevel()].label;
      ctx.strokeText(label, p.x, p.y - p.r - 16); ctx.fillText(label, p.x, p.y - p.r - 16);
    }
    for (i = 0; i < sim.arrows.length; i++) Art.arrow(ctx, sim.arrows[i]);

    ctx.font = '800 20px "Baloo 2", system-ui, sans-serif'; ctx.textAlign = 'center';
    for (i = floaters.length - 1; i >= 0; i--) {
      var fl = floaters[i];
      fl.t -= dtReal; fl.y -= dtReal * 40;
      if (fl.t <= 0) { floaters.splice(i, 1); continue; }
      ctx.globalAlpha = Math.min(1, fl.t * 2.5);
      ctx.lineWidth = 4; ctx.strokeStyle = Art.INK; ctx.strokeText(fl.text, fl.x, fl.y);
      ctx.fillStyle = fl.color; ctx.fillText(fl.text, fl.x, fl.y);
    }
    ctx.globalAlpha = 1;

    // reload ring at the cursor
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    var cd = me.item === 'weapon' ? me.cd.weapon / me.weapon.reload : me.item === 'secondary' && me.secondaryType !== 'none' ? me.cd.secondary / (me.secondaryType === 'bow' ? me.bow.reload : me.shield.reload) : me.item === 'food' ? me.cd.food / me.food.reload : 0;
    if (me.alive && cd > 0) {
      ctx.beginPath(); ctx.arc(mouse.x, mouse.y, 15, -Math.PI / 2, -Math.PI / 2 + 6.2832 * (1 - cd));
      ctx.lineWidth = 5; ctx.strokeStyle = Art.INK; ctx.stroke(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#ffffff'; ctx.stroke();
    }
    if (pendingFlash) { ctx.fillStyle = pendingFlash; ctx.fillRect(0, 0, W, H); }
    // minimap
    var mc = $('mini'), mg = mc.getContext('2d'), ms = mc.width / c.arenaSize;
    mg.clearRect(0, 0, mc.width, mc.height);
    for (i = 0; i < sim.buildings.length; i++) {
      var mb = sim.buildings[i];
      mg.fillStyle = mb.owner < 0 ? '#8d8796' : mb.owner === 0 ? '#27b3a6' : '#e2573d';
      mg.beginPath(); mg.arc(mb.x * ms, mb.y * ms, Math.max(2.5, mb.r * ms), 0, 6.2832); mg.fill();
    }
    for (i = 0; i < 2; i++) {
      var mp = sim.players[i]; if (!mp.alive) continue;
      mg.fillStyle = i === 0 ? '#ffffff' : '#ff5a4a'; mg.beginPath(); mg.arc(mp.x * ms, mp.y * ms, 7, 0, 6.2832); mg.fill();
    }
  }

  // ---------- loop ----------
  var acc = 0, last = performance.now();
  function frame(now) {
    var dtReal = Math.min(0.1, (now - last) / 1000);
    last = now;
    var blocking = modalOpen() && !$('shop').classList.contains('open'); // the hat shop does not stop the fight
    if (!paused && !blocking) {
      acc += dtReal;
      var steps = 0;
      while (acc >= sim.dt && steps < 6) {
        if (!sim.over) {
          sim.step([humanInput(), now < startAt ? { aim: Math.PI } : bot.act()]);
          onEvents();
        }
        acc -= sim.dt; steps++;
      }
      if (steps === 6) acc = 0;
      if (restartAt && now >= restartAt) advance();
    } else last = now;
    draw(dtReal);
    updateHud(false);
    $('paused').hidden = !paused;
    $('ready').hidden = paused || blocking || now >= startAt;
    requestAnimationFrame(frame);
  }
  if (window.innerWidth >= 900 && !load('arena-seen-help', false)) { $('help').classList.add('open'); store('arena-seen-help', true); }
  newRound();
  requestAnimationFrame(frame);

  window.__arena = { get sim() { return sim; }, get bot() { return bot; }, settings: settings, tour: function () { return tour; }, newRound: newRound };
})();
