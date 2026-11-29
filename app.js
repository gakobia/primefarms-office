/* Primefarms HQ - 3D virtual office.
 * Static page: three.js (lib/three.min.js) + this file. No build step.
 * The relay topic is never stored in code: it comes from the URL #hash,
 * the setup form, or Lively properties, and is kept in localStorage.
 */
(function () {
  'use strict';

  // ---------------------------------------------------------------- config
  var DEFAULT_RELAY = 'https://relay.0xcodila.com';
  var STALE_MS = 20 * 60 * 1000;          // silent "working" -> idle
  var FONT = '"Noto Sans Georgian","Segoe UI","Sylfaen",sans-serif';
  var KNOWN = {
    'Liverbird':         { color: '#14C16F', role: 'Ops',       shape: 'drop' },
    'Tommy':             { color: '#1E86FC', role: 'SEO',       shape: 'bubble' },
    'Primefarms ERP':    { color: '#F59312', role: 'ERP',       shape: 'hexagon' },
    'პირადი ფინანსისტი': { color: '#8F59F9', role: 'ფინანსები', shape: 'pill' },
    'Claude Code':       { color: '#D97757', role: 'კოდი',      shape: 'block' },
    'მენტორი':           { color: '#2BB3B1', role: 'Claude',    shape: 'hexagon' }
  };
  var PALETTE = ['#14C16F', '#1E86FC', '#F59312', '#8F59F9', '#D97757', '#E84A8A', '#2BB3B1', '#C9B03A'];
  var STATUS_LABEL = { working: 'მუშაობს', idle: 'ისვენებს', waiting_user: 'გელოდება', done: 'დაასრულა', error: 'შეცდომა', chat: 'ჩატში გელოდება' };
  var STATUS_COLOR = { working: '#14C16F', idle: '#7d8b85', waiting_user: '#FFA41C', done: '#5fb3ff', error: '#FF4D4F', chat: '#2BB3B1' };
  // after a chat message the agent stays at its desk this long, waiting for Gio's next message
  var CHAT_HOLD_MIN = 5;
  var WAIT = 0xffa41c, ERR = 0xff4d4f;

  var params = new URLSearchParams(location.search);
  if (params.get('wallpaper') === '1') document.body.classList.add('wallpaper');
  // two spaces: the office (also the Lively wallpaper) and Gio's personal room (app only)
  var SPACE = (params.get('space') === 'room' && params.get('wallpaper') !== '1') ? 'room' : 'office';
  document.body.classList.add('space-' + SPACE);
  var PERSONAL_NAMES = ['პირადი ფინანსისტი', 'მენტორი'];   // agents that live in the personal room (besides group "Personal")
  var VIEWS = {
    office: { az: -0.55, pol: 0.97, target: [0.4, 1.6, -0.2], scale: 22, fit: 1, img: 'img/office.webp' },
    room:   { az: -0.55, pol: 0.97, target: [0.3, 1.4, -0.3], scale: 17, fit: 0.78, img: 'img/room.webp', bot: 0.8 }
  };
  var VIEW = VIEWS[SPACE];
  (function () { var bgEl = document.getElementById('bg'); if (bgEl && SPACE !== 'office') bgEl.src = VIEW.img; })();

  function store(k, v) {
    try {
      if (v === undefined) return localStorage.getItem(k);
      if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v);
    } catch (e) { /* storage blocked */ }
    return null;
  }
  function validTopic(t) { return /^[A-Za-z0-9_-]{4,64}$/.test(t); }

  var relayBase = (params.get('relay') || store('pf_relay') || DEFAULT_RELAY).replace(/\/+$/, '');
  if (params.get('relay')) store('pf_relay', relayBase);

  function topicFromHash() {
    var h = '';
    try { h = decodeURIComponent(location.hash.replace(/^#/, '')).trim(); } catch (e) {}
    if (h === 'demo') return 'demo';
    if (validTopic(h)) { store('pf_topic', h); return h; }
    return null;
  }
  var topic = topicFromHash() || store('pf_topic') || '';

  // ----------------------------------------------------------------- state
  var bots = new Map();       // name -> bot
  var roster = null;          // ordered names from relay, if sent
  var connState = 'off';

  function ensureBot(name) {
    var b = bots.get(name);
    if (!b) {
      var k = KNOWN[name] || {};
      b = {
        name: name, color: k.color || PALETTE[bots.size % PALETTE.length],
        shape: k.shape || 'pill', role: k.role || '', group: '',
        chat: null, status: 'idle', step: '', time: 0, eff: 'idle', vis: null
      };
      bots.set(name, b);
    }
    return b;
  }
  function effStatus(b, now) {
    var st = b.status;
    if (st === 'working' && b.time && now - b.time > STALE_MS) st = 'idle';
    if (b.name === 'Claude Code' && typeof claudeSessions !== 'undefined' && waitingSessions(now).length) return 'waiting_user';
    if (st === 'idle' || st === 'done' || (st === 'working' && b.step === 'ჩატში გპასუხობს…' && now - b.time > 60000)) {
      var h = (typeof chats !== 'undefined' && chats && chats[b.name]) || [];
      var last = h.length ? h[h.length - 1].ts : 0;
      if (last && now - last < CHAT_HOLD_MIN * 60000) return 'chat';
    }
    return st;
  }
  function inSpace(b) {
    var personal = b.group === 'Personal' || PERSONAL_NAMES.indexOf(b.name) >= 0;
    return SPACE === 'room' ? personal : !personal;
  }
  function orderedBots() {
    var list = Array.from(bots.values()).filter(inSpace);
    if (roster) list.sort(function (a, b) {
      var ia = roster.indexOf(a.name), ib = roster.indexOf(b.name);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    return list;
  }

  var teamSeenAt = 0;
  // Claude Code sessions (from the hook): which ones wait for Gio, on what topic, and why
  var CS_KEY = 'pf_claude_sessions';
  var claudeSessions = (function () { try { return JSON.parse(store(CS_KEY) || '{}') || {}; } catch (e) { return {}; } })();
  function waitingSessions(now) {
    return Object.keys(claudeSessions).map(function (k) { return claudeSessions[k]; })
      .filter(function (c) { return c.state === 'waiting' && now - c.ts < 8 * 3600 * 1000; })
      .sort(function (a, b) { return a.ts - b.ts; });
  }
  function waitLines(b, now) {        // one line per waiting Claude session, else the agent's own step
    if (b.name === 'Claude Code') {
      var ws = waitingSessions(now);
      if (ws.length) return ws.map(function (c) { return { who: 'Claude · ' + c.title, what: c.need || 'შენს პასუხს ელოდება' }; });
    }
    return [{ who: b.name, what: (b.eff === 'error' ? 'შეცდომა: ' : '') + (b.step || STATUS_LABEL[b.eff]) }];
  }
  function handleMessage(raw, time, msgId) {
    var d;
    try { d = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch (e) { return; }
    if (!d || typeof d !== 'object') return;
    var t = time ? time * 1000 : Date.now();
    if (d.task || typeof d.task_add === 'string' || Array.isArray(d.tasks)) { if (applyTaskMsg(d, msgId, t)) rebuildTasks(); }
    if (Array.isArray(d.roster)) {
      roster = d.roster.map(String);
      roster.forEach(ensureBot);
      Array.from(bots.keys()).forEach(function (n) { if (roster.indexOf(n) < 0) removeBot(n); });
    }
    if (d.looks && typeof d.looks === 'object') {
      Object.keys(d.looks).forEach(function (n) {
        var l = d.looks[n] || {}, b = ensureBot(n);
        if (/^#[0-9a-f]{3,8}$/i.test(l.color || '')) b.color = l.color;
        if (l.shape) b.shape = String(l.shape);
      });
    }
    if (d.groups && typeof d.groups === 'object') {
      Object.keys(d.groups).forEach(function (n) { ensureBot(n).group = String(d.groups[n]); });
    }
    if (d.imgc) return;                                 // photo chunks are only for the listener
    if (d.talk && typeof d.talk === 'object') { applyTalk(d.talk, t); return; }
    if (d.team && typeof d.team === 'object') { teamSeenAt = Math.max(teamSeenAt, t); handleMessage(d.team, time); }
    if (d.chat && typeof d.chat === 'object') {
      if (!d.team) teamSeenAt = Math.max(teamSeenAt, t);
      Object.keys(d.chat).forEach(function (n) { ensureBot(n).chat = String(d.chat[n]); });
    }
    if (d.bot === 'Claude Code' && d.session && d.session.id) {
      var cs = d.session, prev = claudeSessions[cs.id] || {};
      claudeSessions[cs.id] = { id: String(cs.id), title: String(cs.title || prev.title || 'Claude').slice(0, 90),
        need: cs.need ? String(cs.need).slice(0, 90) : '', state: String(cs.state || ''), ts: t };
      var ks = Object.keys(claudeSessions);
      if (ks.length > 40) ks.sort(function (a, b) { return claudeSessions[a].ts - claudeSessions[b].ts; }).slice(0, ks.length - 40).forEach(function (k) { delete claudeSessions[k]; });
      store(CS_KEY, JSON.stringify(claudeSessions));
    }
    if (d.bot) {
      var name = String(d.bot);
      if (roster && roster.indexOf(name) < 0) roster.push(name);
      var b = ensureBot(name);
      if (STATUS_LABEL[d.status]) b.status = d.status;
      if (d.step != null) b.step = String(d.step).slice(0, 120);
      b.time = t;
    }
  }

  // ----------------------------------------------------------------- three
  var canvas = document.getElementById('scene');
  var isMobile = /iPhone|iPad|Android/i.test(navigator.userAgent);
  var renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isMobile ? 2 : 1.5));
  renderer.setClearColor(0x000000, 0);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  var scene = new THREE.Scene();
  var camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 200);
  scene.add(new THREE.HemisphereLight(0xfff7ee, 0x8c7a64, 1.35));
  var sun = new THREE.DirectionalLight(0xfff0dc, 1.5);
  sun.position.set(-7, 16, 9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(isMobile ? 1024 : 2048, isMobile ? 1024 : 2048);
  (function (c) { c.left = -13; c.right = 13; c.top = 13; c.bottom = -13; c.near = 1; c.far = 45; })(sun.shadow.camera);
  sun.shadow.bias = -0.0006; sun.shadow.radius = 3;
  scene.add(sun);

  var matCache = {};
  function mat(color, opts) {
    var key = color + JSON.stringify(opts || {});
    if (!matCache[key]) matCache[key] = new THREE.MeshLambertMaterial(Object.assign({ color: color }, opts || {}));
    return matCache[key];
  }
  function shade(m, cast, receive) { m.castShadow = cast !== false; m.receiveShadow = receive !== false; return m; }
  function box(w, h, d, color, x, y, z, parent) {
    var m = shade(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color)));
    m.position.set(x, y, z);
    (parent || scene).add(m);
    return m;
  }
  function cyl(rt, rb, h, color, x, y, z, parent, seg) {
    var m = shade(new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg || 20), mat(color)));
    m.position.set(x, y, z);
    (parent || scene).add(m);
    return m;
  }
  function glowTexture(inner, outer) {
    var c = document.createElement('canvas'); c.width = c.height = 128;
    var g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, inner); gr.addColorStop(1, outer);
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    var t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }

  var ROOM_H, ground, floor, boardCanvas, boardTex, BOARD_W, BOARD_H, board, SLOTS, LOUNGE_SEATS;
  if (SPACE === 'room') {
  // ================================================================ personal room
  // floor x -5..5, z -6..6; wall at z=-6 (vision board + bookshelf), wall with windows at x=+5
  ROOM_H = 3.4;
  ground = new THREE.Mesh(new THREE.PlaneGeometry(28, 32),
    new THREE.MeshBasicMaterial({ map: glowTexture('rgba(0,0,0,0.28)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(1.0, -0.62, 1.0); scene.add(ground);
  box(10.5, 0.5, 12.5, '#f1f1f1', 0, -0.33, 0);
  box(10.5, 0.08, 12.5, '#3c3c3c', 0, -0.06, 0);
  floor = box(10.2, 0.06, 12.2, '#a97f58', 0, -0.01, 0);
  floor.castShadow = false;
  box(10.4, ROOM_H, 0.22, '#e6dccb', 0, ROOM_H / 2, -6.15);     // back wall
  box(0.22, ROOM_H, 12.4, '#ddd2c0', 5.15, ROOM_H / 2, 0);       // window wall
  [-3.0, 2.2].forEach(function (wz) {                             // windows
    box(0.08, 1.75, 1.95, '#ffffff', 5.03, 1.95, wz);
    var sky = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.6), new THREE.MeshBasicMaterial({ color: 0xbfe0f2 }));
    sky.rotation.y = -Math.PI / 2; sky.position.set(4.985, 1.95, wz); scene.add(sky);
    box(0.06, 2.3, 0.35, '#c79f78', 4.95, 1.85, wz - 1.2);       // curtains
    box(0.06, 2.3, 0.35, '#c79f78', 4.95, 1.85, wz + 1.2);
  });

  // vision board (live canvas) on the back wall, warm wooden frame
  boardCanvas = document.createElement('canvas');
  boardCanvas.width = 1600; boardCanvas.height = 820;
  boardTex = new THREE.CanvasTexture(boardCanvas);
  boardTex.colorSpace = THREE.SRGBColorSpace; boardTex.anisotropy = 4;
  BOARD_W = 4.8; BOARD_H = 4.8 * 820 / 1600;
  box(BOARD_W + 0.2, BOARD_H + 0.2, 0.08, '#6b4a32', -1.7, 1.95, -5.97);
  board = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_W, BOARD_H), new THREE.MeshBasicMaterial({ map: boardTex }));
  board.position.set(-1.7, 1.95, -5.92); scene.add(board);

  // bookshelf
  (function () {
    var x0 = 2.9, z0 = -5.75;
    box(2.2, 2.6, 0.04, '#5e412a', x0, 1.3, z0 - 0.19);
    box(0.06, 2.6, 0.42, '#7a5638', x0 - 1.07, 1.3, z0); box(0.06, 2.6, 0.42, '#7a5638', x0 + 1.07, 1.3, z0);
    box(2.2, 0.06, 0.42, '#7a5638', x0, 2.6, z0);
    var cols = ['#b5523b', '#2f6953', '#d9a441', '#3f5f8a', '#8a5a9a', '#e8e1d2', '#1e453e'];
    for (var sh = 0; sh < 4; sh++) {
      var y = 0.35 + sh * 0.6;
      box(2.05, 0.04, 0.38, '#5e412a', x0, y, z0 + 0.03);
      var bx = x0 - 0.95;
      for (var k = 0; k < 9; k++) {
        var w = 0.12 + ((k * 7 + sh * 3) % 4) * 0.03, h = 0.36 + ((k * 5 + sh) % 3) * 0.05;
        if (bx + w > x0 + 0.95) break;
        box(w, h, 0.28, cols[(k + sh * 2) % cols.length], bx + w / 2, y + 0.02 + h / 2, z0 + 0.06);
        bx += w + 0.015;
      }
    }
  })();

  // round study table with 4 chairs (agents work here) + a desk by the window
  var TC = { x: 0.0, z: -1.9 };
  cyl(1.05, 1.05, 0.06, '#c39a6b', TC.x, 0.75, TC.z, null, 40);
  cyl(0.09, 0.09, 0.72, '#4a3526', TC.x, 0.36, TC.z, null, 10);
  cyl(0.45, 0.45, 0.04, '#4a3526', TC.x, 0.02, TC.z, null, 24);
  var lightPool = glowTexture('rgba(255,205,130,0.3)', 'rgba(255,205,130,0)');
  var poolMat = new THREE.MeshBasicMaterial({ map: lightPool, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  var lampR = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.3, 18, 1, true), mat('#2a2a2a', { side: THREE.DoubleSide }));
  lampR.position.set(TC.x, 2.95, TC.z); scene.add(lampR);
  var poolR = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), poolMat);
  poolR.rotation.x = -Math.PI / 2; poolR.position.set(TC.x, 0.785, TC.z); scene.add(poolR);

  SLOTS = [];
  var screenGlowTex = glowTexture('rgba(255,255,255,0.85)', 'rgba(255,255,255,0)');
  function addLaptop(sl, lx, lz, ry) {
    var lap = new THREE.Group();
    box(0.5, 0.025, 0.34, '#2f3237', 0, 0, 0, lap);
    var lid = new THREE.Group();
    box(0.5, 0.32, 0.02, '#2f3237', 0, 0.16, 0, lid);
    var scr = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.26), new THREE.MeshBasicMaterial({ color: 0x3a3f47 }));
    scr.position.set(0, 0.16, 0.012); lid.add(scr);
    lid.position.set(0, 0.01, -0.17); lid.rotation.x = -0.25; lap.add(lid);
    lap.position.set(lx, 0.79, lz); lap.rotation.y = ry; scene.add(lap);
    sl.screen = scr;
    var gl = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), new THREE.MeshBasicMaterial({
      map: screenGlowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    gl.rotation.x = -Math.PI / 2; gl.position.set(lx, 0.79, lz); gl.visible = false; gl.renderOrder = 3;
    scene.add(gl); sl.glow = gl;
  }
  [Math.PI, Math.PI - 1.25, Math.PI + 1.25, 0].forEach(function (a) {
    var sl = {}, sa = Math.sin(a), ca = Math.cos(a);
    sl.sx = TC.x + 1.4 * sa; sl.sz = TC.z + 1.4 * ca;            // chair
    sl.bx = TC.x + 1.5 * sa; sl.bz = TC.z + 1.5 * ca;            // agent
    sl.ry = a + Math.PI; sl.sitY = 0.46;
    var ch = new THREE.Group();
    box(0.5, 0.06, 0.5, '#8a6040', 0, 0.44, 0, ch);
    box(0.5, 0.5, 0.06, '#8a6040', 0, 0.72, 0.24, ch);
    [[-0.21, -0.21], [0.21, -0.21], [-0.21, 0.21], [0.21, 0.21]].forEach(function (p) { box(0.05, 0.44, 0.05, '#5e412a', p[0], 0.22, p[1], ch); });
    ch.position.set(sl.sx, 0, sl.sz); ch.rotation.y = a; scene.add(ch);
    addLaptop(sl, TC.x + 0.55 * sa, TC.z + 0.55 * ca, a);
    SLOTS.push(sl);
  });
  // desk under the first window
  (function () {
    box(0.8, 0.06, 1.7, '#c39a6b', 4.45, 0.75, -3.0);
    box(0.06, 0.72, 0.06, '#4a3526', 4.1, 0.36, -3.8); box(0.06, 0.72, 0.06, '#4a3526', 4.1, 0.36, -2.2);
    box(0.06, 0.72, 0.06, '#4a3526', 4.8, 0.36, -3.8); box(0.06, 0.72, 0.06, '#4a3526', 4.8, 0.36, -2.2);
    var sl = { sx: 3.55, sz: -3.0, bx: 3.5, bz: -3.0, ry: Math.PI / 2, sitY: 0.46 };
    var ch = new THREE.Group();
    box(0.5, 0.06, 0.5, '#2d2d30', 0, 0.44, 0, ch);
    box(0.06, 0.55, 0.5, '#2d2d30', -0.24, 0.74, 0, ch);
    cyl(0.03, 0.03, 0.42, '#1b1b1b', 0, 0.21, 0, ch, 8);
    ch.position.set(sl.sx, 0, sl.sz); scene.add(ch);
    addLaptop(sl, 4.35, -3.0, -Math.PI / 2);
    SLOTS.push(sl);
  })();

  // lounge: rug, sofa (faces the camera side), reading armchair + floor lamp, bean bag
  var rugR = new THREE.Mesh(new THREE.CircleGeometry(2.2, 40), mat('#7c8a6a'));
  rugR.rotation.x = -Math.PI / 2; rugR.position.set(0.9, 0.025, 3.9); rugR.receiveShadow = true; scene.add(rugR);
  (function () {
    var g = new THREE.Group();
    box(0.95, 0.4, 2.8, '#b9876a', 0, 0.25, 0, g);
    box(0.3, 0.7, 2.8, '#a87458', 0.38, 0.55, 0, g);
    box(0.95, 0.5, 0.22, '#a87458', 0, 0.35, -1.45, g);
    box(0.95, 0.5, 0.22, '#a87458', 0, 0.35, 1.45, g);
    g.position.set(2.85, 0, 4.0); scene.add(g);
  })();
  (function () {                                                    // reading armchair
    var g = new THREE.Group();
    box(0.9, 0.42, 0.85, '#2f6953', 0, 0.24, 0, g);
    box(0.9, 0.75, 0.2, '#2f6953', 0, 0.55, -0.4, g);
    box(0.16, 0.55, 0.85, '#2f6953', -0.45, 0.32, 0, g);
    box(0.16, 0.55, 0.85, '#2f6953', 0.45, 0.32, 0, g);
    g.position.set(-1.3, 0, 3.4); g.rotation.y = Math.PI / 2; scene.add(g);
  })();
  cyl(0.03, 0.03, 1.6, '#2a2a2a', -1.5, 0.8, 2.5, null, 8);         // floor lamp
  var shadeL = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 0.3, 20, 1, true), mat('#f3e6cc', { side: THREE.DoubleSide }));
  shadeL.position.set(-1.5, 1.65, 2.5); scene.add(shadeL);
  cyl(0.22, 0.22, 0.03, '#2a2a2a', -1.5, 0.015, 2.5);
  cyl(0.3, 0.3, 0.04, '#c39a6b', 0.9, 0.42, 4.0); cyl(0.04, 0.04, 0.4, '#4a3526', 0.9, 0.2, 4.0, null, 8);   // coffee table
  box(1.5, 0.58, 0.48, '#6e4b30', -3.4, 0.35, 1.6);   // record cabinet + turntable (occluders)
  box(0.56, 0.12, 0.42, '#2a2522', -3.75, 0.7, 1.6);
  box(0.46, 0.38, 0.44, '#6e4b30', -2.25, 0.19, 1.75);   // vinyl crate
  var ballR = shade(new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12), mat('#f4f4f4')));
  ballR.position.set(-0.25, 0.24, 4.95); scene.add(ballR);
  var bean = shade(new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 14), mat('#c8102e')));
  bean.scale.set(1, 0.55, 1); bean.position.set(0.7, 0.27, 5.6); scene.add(bean);

  // plants
  (function () {
    function plantR(x, z, s) {
      cyl(0.28 * s, 0.22 * s, 0.5 * s, '#c9b8a3', x, 0.25 * s, z);
      var leaf = mat('#3d7f45', { flatShading: true });
      [[0, 1.0, 0, 0.36], [0.2, 0.85, 0.12, 0.28], [-0.18, 0.88, -0.1, 0.3], [0.04, 1.25, -0.05, 0.25]].forEach(function (p) {
        var m = shade(new THREE.Mesh(new THREE.IcosahedronGeometry(p[3] * s, 0), leaf));
        m.position.set(x + p[0] * s, p[1] * s, z + p[2] * s); scene.add(m);
      });
    }
    plantR(-4.4, -5.4, 1.1); plantR(4.4, -0.4, 0.9); plantR(4.4, 5.4, 1.1); plantR(-4.4, 5.3, 0.9);
  })();

  LOUNGE_SEATS = [
    { x: 2.62, z: 3.2, ry: -Math.PI / 2, y: 0.45 }, { x: 2.62, z: 4.0, ry: -Math.PI / 2, y: 0.45 }, { x: 2.62, z: 4.8, ry: -Math.PI / 2, y: 0.45 },
    { x: -1.25, z: 3.4, ry: Math.PI / 2, y: 0.45 }, { x: 0.7, z: 5.55, ry: Math.PI, y: 0.4 }
  ];
  } else {
  // room: floor x -6..6, z -8..8; solid wall at z=-8, glass wall at x=+6
  var ROOM_H = 3.6;
  // soft shadow of the whole room on the background
  var ground = new THREE.Mesh(new THREE.PlaneGeometry(34, 38),
    new THREE.MeshBasicMaterial({ map: glowTexture('rgba(0,0,0,0.28)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false }));
  ground.rotation.x = -Math.PI / 2; ground.position.set(1.2, -0.62, 1.2); scene.add(ground);
  box(12.5, 0.5, 16.5, '#f1f1f1', 0, -0.33, 0);                 // white slab
  box(12.5, 0.08, 16.5, '#3c3c3c', 0, -0.06, 0);                // dark rim
  var floor = box(12.2, 0.06, 16.2, '#c9ad88', 0, -0.01, 0);    // warm floor
  floor.castShadow = false;
  box(12.4, ROOM_H, 0.22, '#e9e1d6', 0, ROOM_H / 2, -8.15);    // back wall
  box(12.4, 0.14, 0.24, '#d9d0c4', 0, 0.07, -8.0);              // skirting

  // glass wall (navy panels + black mullions)
  for (var gz = -8; gz <= 8.01; gz += 2) {
    box(0.14, ROOM_H, 0.12, '#151515', 6.12, ROOM_H / 2, gz);
    if (gz < 8) {
      var pane = new THREE.Mesh(new THREE.BoxGeometry(0.05, ROOM_H - 0.2, 1.88),
        new THREE.MeshLambertMaterial({ color: 0x1c2b6b, emissive: 0x0b1440 }));
      pane.position.set(6.12, ROOM_H / 2, gz + 1); scene.add(pane);
    }
  }
  box(0.16, 0.12, 16.2, '#151515', 6.12, ROOM_H, 0);
  box(0.16, 0.12, 16.2, '#151515', 6.12, 0.06, 0);

  // radiator + whiteboard on the back wall
  for (var rx = -5.5; rx <= -4.7; rx += 0.16) box(0.1, 1.6, 0.1, '#4a4f57', rx, 1.25, -7.95);
  var wbCanvas = document.createElement('canvas'); wbCanvas.width = 512; wbCanvas.height = 300;
  (function (g) {
    g.fillStyle = '#fbfbfb'; g.fillRect(0, 0, 512, 300);
    var cols = ['#14C16F', '#1E86FC', '#F59312', '#8F59F9', '#D97757'];
    for (var c = 0; c < 4; c++) {
      g.fillStyle = '#d6d9de'; g.fillRect(24 + c * 122, 28, 104, 10);
      for (var r = 0; r < 4; r++) {
        if ((c + r) % 3 === 2) continue;
        g.fillStyle = cols[(c + r) % cols.length]; g.globalAlpha = 0.85;
        g.fillRect(24 + c * 122, 56 + r * 56, 104, 40); g.globalAlpha = 1;
      }
    }
  })(wbCanvas.getContext('2d'));
  var wbTex = new THREE.CanvasTexture(wbCanvas); wbTex.colorSpace = THREE.SRGBColorSpace;
  box(3.0, 1.8, 0.06, '#9aa0a6', -2.6, 1.95, -7.99);
  var wb = new THREE.Mesh(new THREE.PlaneGeometry(2.85, 1.65), new THREE.MeshLambertMaterial({ map: wbTex }));
  wb.position.set(-2.6, 1.95, -7.95); scene.add(wb);

  // status board = big dark TV on the back wall (canvas texture)
  var boardCanvas = document.createElement('canvas');
  boardCanvas.width = 1600; boardCanvas.height = 820;
  var boardTex = new THREE.CanvasTexture(boardCanvas);
  boardTex.colorSpace = THREE.SRGBColorSpace;
  boardTex.anisotropy = 4;
  var BOARD_W = 6.2, BOARD_H = 6.2 * 820 / 1600;
  box(BOARD_W + 0.18, BOARD_H + 0.18, 0.1, '#0c0c0c', 2.55, 2.05, -7.96);
  var board = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_W, BOARD_H), new THREE.MeshBasicMaterial({ map: boardTex }));
  board.position.set(2.55, 2.05, -7.9);
  scene.add(board);

  // long white tables with poufs and laptops
  var TABLES = [-2.7, 1.5];
  var SEAT_Z = [-6.2, -4.2, -2.2, -0.2];
  var lightPool = glowTexture('rgba(255,210,140,0.28)', 'rgba(255,210,140,0)');
  var poolMat = new THREE.MeshBasicMaterial({ map: lightPool, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  TABLES.forEach(function (tx) {
    box(1.5, 0.07, 8.4, '#f4f1ec', tx, 0.76, -3.2);
    [-7.1, 0.7].forEach(function (lz) {
      [-0.6, 0.6].forEach(function (lx) { box(0.06, 0.74, 0.06, '#1b1b1b', tx + lx, 0.37, lz); });
    });
    [-5.2, -1.2].forEach(function (pz) {
      // pendant lamp + warm light pool
      var lamp = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.26, 16, 1, true), mat('#111111', { side: THREE.DoubleSide }));
      lamp.position.set(tx, 3.05, pz); scene.add(lamp);
      var bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe2b0 }));
      bulb.position.set(tx, 2.93, pz); scene.add(bulb);
      var pool = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), poolMat);
      pool.rotation.x = -Math.PI / 2; pool.position.set(tx, 0.805, pz); scene.add(pool);
      var pool2 = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 4.6), poolMat);
      pool2.rotation.x = -Math.PI / 2; pool2.position.set(tx, 0.03, pz); scene.add(pool2);
    });
  });

  // seat slots: east side of both tables first (faces the camera), then west
  var SLOTS = [];
  [1, -1].forEach(function (s) {
    TABLES.forEach(function (tx) {
      SEAT_Z.forEach(function (z) { SLOTS.push({ tx: tx, s: s, z: z }); });
    });
  });
  var screenGlowTex = glowTexture('rgba(255,255,255,0.85)', 'rgba(255,255,255,0)');
  SLOTS.forEach(function (sl) {
    sl.sx = sl.tx + sl.s * 1.02; sl.sz = sl.z;
    sl.bx = sl.tx + sl.s * 1.24;               // where the agent sits (clear of the table edge)
    sl.ry = -sl.s * Math.PI / 2;
    cyl(0.27, 0.29, 0.42, '#e2e0dc', sl.sx, 0.21, sl.sz);                 // pouf
    var lap = new THREE.Group();
    box(0.52, 0.025, 0.36, '#2f3237', 0, 0, 0, lap);
    var lid = new THREE.Group();
    box(0.52, 0.34, 0.02, '#2f3237', 0, 0.17, 0, lid);
    var scr = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.28), new THREE.MeshBasicMaterial({ color: 0x3a3f47 }));
    scr.position.set(0, 0.17, 0.012); lid.add(scr);
    lid.position.set(0, 0.01, -0.18); lid.rotation.x = -0.25; lap.add(lid);
    lap.position.set(sl.tx + sl.s * 0.36, 0.81, sl.z);
    lap.rotation.y = sl.s * Math.PI / 2;
    scene.add(lap);
    sl.screen = scr;
    var gl = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3), new THREE.MeshBasicMaterial({
      map: screenGlowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    gl.rotation.x = -Math.PI / 2; gl.position.set(sl.tx + sl.s * 0.15, 0.808, sl.z); gl.visible = false; gl.renderOrder = 3;
    scene.add(gl);
    sl.glow = gl;
  });

  // kitchen counter along the glass wall + stools
  box(0.95, 0.95, 4.4, '#f3f3f1', 5.35, 0.475, 1.4);
  box(1.05, 0.06, 4.5, '#e6dccd', 5.35, 0.98, 1.4);
  box(0.3, 0.3, 0.3, '#1b1b1b', 5.35, 1.16, -0.4);                         // coffee machine
  [-0.1, 1.4, 2.9].forEach(function (z) {
    cyl(0.2, 0.2, 0.06, '#1b1b1b', 4.45, 0.72, z);
    cyl(0.03, 0.03, 0.7, '#1b1b1b', 4.45, 0.36, z, null, 8);
    cyl(0.16, 0.16, 0.02, '#1b1b1b', 4.45, 0.02, z);
  });

  // lounge: dark round rug, light sofa, black armchairs, round table
  var rug = new THREE.Mesh(new THREE.CircleGeometry(2.5, 40), mat('#4b4744'));
  rug.rotation.x = -Math.PI / 2; rug.position.set(0.9, 0.025, 5.4); rug.receiveShadow = true; scene.add(rug);
  (function () {
    var g = new THREE.Group();
    box(1.0, 0.4, 3.2, '#d7d5d1', 0, 0.3, 0, g);         // seat
    box(0.3, 0.75, 3.2, '#cfcdc8', 0.4, 0.55, 0, g);     // back
    box(1.0, 0.55, 0.25, '#cfcdc8', 0, 0.38, -1.65, g);  // arms
    box(1.0, 0.55, 0.25, '#cfcdc8', 0, 0.38, 1.65, g);
    g.position.set(3.0, 0, 5.4); scene.add(g);
  })();
  function armchair(x, z, rotY) {
    var g = new THREE.Group();
    box(0.95, 0.42, 0.9, '#1d1d1f', 0, 0.26, 0, g);
    box(0.95, 0.7, 0.22, '#1d1d1f', 0, 0.55, -0.42, g);
    box(0.18, 0.55, 0.9, '#1d1d1f', -0.47, 0.34, 0, g);
    box(0.18, 0.55, 0.9, '#1d1d1f', 0.47, 0.34, 0, g);
    g.position.set(x, 0, z); g.rotation.y = rotY; scene.add(g);
  }
  armchair(-0.7, 4.6, Math.PI / 2);
  armchair(0.4, 7.2, Math.PI);
  cyl(0.6, 0.6, 0.05, '#d9cbb6', 1.0, 0.5, 5.4);
  cyl(0.06, 0.06, 0.48, '#3a3a3a', 1.0, 0.25, 5.4, null, 8);

  // plants
  function plant(x, z, s) {
    s = s || 1;
    cyl(0.32 * s, 0.26 * s, 0.6 * s, '#8a97a3', x, 0.3 * s, z);
    cyl(0.025, 0.025, 0.8 * s, '#5b4632', x, 0.9 * s, z, null, 6);
    var leaf = mat('#2e6b3a', { flatShading: true });
    [[0, 1.5, 0, 0.42], [0.25, 1.3, 0.15, 0.32], [-0.22, 1.32, -0.12, 0.34], [0.05, 1.78, -0.08, 0.3]].forEach(function (p) {
      var m = shade(new THREE.Mesh(new THREE.IcosahedronGeometry(p[3] * s, 0), leaf));
      m.position.set(x + p[0] * s, p[1] * s, z + p[2] * s); scene.add(m);
    });
  }
  plant(-5.3, -7.3); plant(5.3, -7.2); plant(5.2, 4.3, 1.15); plant(-5.3, 7.2, 0.9);

  // glass display case (front right corner)
  (function () {
    var g = new THREE.Group(), fr = '#141414';
    box(1.3, 0.12, 1.3, fr, 0, 0.06, 0, g);
    var base = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.04, 1.2), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    base.position.y = 0.14; g.add(base);
    [[-0.6, -0.6], [0.6, -0.6], [-0.6, 0.6], [0.6, 0.6]].forEach(function (p) { box(0.05, 2.0, 0.05, fr, p[0], 1.08, p[1], g); });
    box(1.3, 0.1, 1.3, fr, 0, 2.1, 0, g);
    var glass = new THREE.Mesh(new THREE.BoxGeometry(1.18, 1.9, 1.18),
      new THREE.MeshLambertMaterial({ color: 0xdfeef5, transparent: true, opacity: 0.18, depthWrite: false }));
    glass.position.y = 1.1; g.add(glass);
    g.position.set(5.0, 0, 7.1); scene.add(g);
  })();

  var LOUNGE_SEATS = [
    { x: 2.7, z: 4.45, ry: -Math.PI / 2, y: 0.5 }, { x: 2.7, z: 5.4, ry: -Math.PI / 2, y: 0.5 }, { x: 2.7, z: 6.35, ry: -Math.PI / 2, y: 0.5 },
    { x: -0.62, z: 4.6, ry: Math.PI / 2, y: 0.47 }, { x: 0.4, z: 7.08, ry: Math.PI, y: 0.47 }
  ];

  }

  var STATIC = scene.children.slice();   // everything built so far is static furniture

  // ------------------------------------------------------------- bot looks
  // Jelly-blob agents: a deformed sphere per shape, glossy, two white oval eyes.
  function sgn(v, e) { return Math.sign(v) * Math.pow(Math.abs(v), e); }
  function blobGeometry(shape) {
    var g = new THREE.SphereGeometry(1, 48, 32), pos = g.attributes.position, v = new THREE.Vector3();
    for (var i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      var x = v.x, y = v.y, z = v.z;
      switch (shape) {
        case 'drop': {                       // soft gumdrop with a rounded peak
          var t = Math.max(0, y);
          x *= 1 - 0.6 * Math.pow(t, 1.4); z *= 1 - 0.6 * Math.pow(t, 1.4);
          x = sgn(x, 0.9); z = sgn(z, 0.9);
          x *= 0.46; z *= 0.42; y = y * 0.5;
          x += 0.08 * Math.max(0, y) ;       // slight lean
          break;
        }
        case 'bubble': {                     // bean / two-lobed jelly
          x = sgn(x, 0.85) * 0.5; z = sgn(z, 0.85) * 0.4; y = sgn(y, 0.85) * 0.4;
          if (y > 0) y -= 0.11 * Math.exp(-Math.pow(x / 0.16, 2)) * Math.min(1, y / 0.25);
          break;
        }
        case 'hexagon': {                    // rounded hex prism
          var a = Math.atan2(z, x), seg = Math.PI / 3;
          var rh = Math.cos(seg / 2) / Math.cos(((a % seg) + seg) % seg - seg / 2);
          var k = 0.55 + 0.45 * rh;
          x *= k; z *= k; y = sgn(y, 0.45);
          x *= 0.44; z *= 0.44; y *= 0.36;
          break;
        }
        case 'block': {                      // rounded cube, a little taller
          x = sgn(x, 0.42) * 0.4; z = sgn(z, 0.42) * 0.38; y = sgn(y, 0.42) * 0.4;
          break;
        }
        default: {                           // pill lying sideways
          x = sgn(x, 0.7) * 0.5; y = sgn(y, 0.95) * 0.34; z = sgn(z, 0.95) * 0.34;
        }
      }
      pos.setXYZ(i, x * 1.2, y * 1.2, z * 1.2);
    }
    g.computeVertexNormals(); g.computeBoundingBox();
    g.translate(0, -g.boundingBox.min.y, 0);     // stand on y = 0
    g.computeBoundingBox();
    return g;
  }
  var _ray = new THREE.Raycaster(), _o = new THREE.Vector3(), _d = new THREE.Vector3(0, 0, -1);
  function frontZ(mesh, ex, ey) {
    _ray.set(_o.set(ex, ey, 5), _d);
    var hit = _ray.intersectObject(mesh, false)[0];
    return hit ? hit.point.z : 0.4;
  }
  var eyeGeo = new THREE.SphereGeometry(0.1, 16, 12), eyeMat = new THREE.MeshBasicMaterial({ color: 0xf4f4f4 });
  function bodyFor(shape, color) {
    var g = new THREE.Group();
    var geo = blobGeometry(shape);
    var m = new THREE.MeshPhongMaterial({ color: color, shininess: 110, specular: 0x777777 });
    var mesh = shade(new THREE.Mesh(geo, m), true, false);
    g.add(mesh);
    var h = geo.boundingBox.max.y, ey = h * 0.6;
    [-0.14, 0.14].forEach(function (ex) {
      var e = new THREE.Mesh(eyeGeo, eyeMat);
      e.scale.set(0.5, 1.1, 0.35);
      e.position.set(ex, ey, frontZ(mesh, ex, ey) + 0.01);
      g.add(e);
    });
    g.userData.h = h;
    return g;
  }

  // status bubbles above heads: ? (needs you), ! (error), ... (idle, 3 frames), check (done)
  function iconTexture(bg, fg, text, dots) {
    var c = document.createElement('canvas'); c.width = c.height = 128;
    var g = c.getContext('2d');
    g.fillStyle = 'rgba(0,0,0,0.18)'; roundRect(g, 14, 18, 104, 84, 30); g.fill();
    g.fillStyle = bg; roundRect(g, 10, 10, 108, 84, 30); g.fill();
    g.beginPath(); g.moveTo(52, 92); g.lineTo(64, 116); g.lineTo(76, 92); g.closePath(); g.fill();
    g.fillStyle = fg;
    if (dots != null) {
      for (var i = 0; i < 3; i++) { g.globalAlpha = i <= dots ? 1 : 0.25; g.beginPath(); g.arc(40 + i * 24, 53, 9, 0, Math.PI * 2); g.fill(); }
      g.globalAlpha = 1;
    } else {
      g.font = '800 66px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 64, 56);
    }
    var t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  var ICONS = {
    waiting_user: iconTexture('#FFA41C', '#ffffff', '?'),
    error: iconTexture('#FF4D4F', '#ffffff', '!'),
    done: iconTexture('#14C16F', '#ffffff', '✓'),
    chat: iconTexture('#2BB3B1', '#ffffff', '', 2),
    dots: [0, 1, 2].map(function (k) { return iconTexture('#ffffff', '#7d8b85', '', k); })
  };

  var shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18, depthWrite: false });
  var badgesEl = document.getElementById('badges');

  function buildVisual(b) {
    var root = new THREE.Group();
    var body = bodyFor(b.shape, b.color);
    body.scale.setScalar(VIEW.bot || 1);
    root.add(body);
    var sh = new THREE.Mesh(new THREE.CircleGeometry(0.42, 20), shadowMat);
    sh.rotation.x = -Math.PI / 2; sh.position.y = 0.02;
    root.add(sh);
    // attention marker (waiting_user / error)
    var markMat = new THREE.SpriteMaterial({ map: ICONS.dots[2], depthTest: false });
    var mark = new THREE.Sprite(markMat);
    mark.scale.set(0.72, 0.72, 1); mark.renderOrder = 4;
    mark.position.y = body.userData.h + 0.42; mark.visible = false; body.add(mark);
    // little hands that type on the laptop while working
    var handMat = new THREE.MeshPhongMaterial({ color: new THREE.Color(b.color).multiplyScalar(0.85), shininess: 90 });
    var hands = [-0.22, 0.22].map(function (hx) {
      var hm = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 10), handMat);
      hm.scale.set(1, 0.7, 1.2);
      hm.position.set(hx, 0.43, frontZ(body.children[0], hx * 0.8, 0.35) + 0.06);
      hm.visible = false; hm.renderOrder = 2; body.add(hm);
      return hm;
    });
    var ringMat = new THREE.MeshBasicMaterial({ color: WAIT, transparent: true, opacity: 0.7, depthWrite: false });
    var ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 32), ringMat);
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; ring.visible = false;
    ring.renderOrder = 2;
    root.traverse(function (o) { o.renderOrder = 2; });
    scene.add(ring);
    scene.add(root);

    var el = document.createElement('div');
    el.className = 'badge';
    el.innerHTML = '<div class="n"><i></i><span></span></div><div class="s"></div>';
    badgesEl.appendChild(el);
    el.addEventListener('click', function () { openChat(b); });

    root.position.set(SLOTS[0].sx, 0, SLOTS[0].sz);
    b.vis = {
      root: root, body: body, mark: mark, markMat: markMat, hands: hands, kind: '', ring: ring, ringMat: ringMat, el: el,
      key: b.shape + b.color, pos: root.position.clone(), target: new THREE.Vector3(), ry: 0, targetRy: 0, sit: 0, placed: false, h: body.userData.h * (VIEW.bot || 1)
    };
  }
  function disposeVisual(v) {
    scene.remove(v.root); scene.remove(v.ring);
    v.root.traverse(function (o) { if (o.geometry) o.geometry.dispose(); });
    v.ring.geometry.dispose();
    v.el.remove();
  }
  function removeBot(name) {
    var b = bots.get(name);
    if (b && b.vis) disposeVisual(b.vis);
    bots.delete(name);
  }

  // ---------------------------------------------------------- sync visuals
  var camAz = 0;
  // The relay forgets messages after 12 h, so agents that were quiet overnight (and the
  // roster/looks messages) would vanish. Keep the last known team on this device and
  // always show the core agents.
  var AG_KEY = 'pf_agents', agSaveTimer = null;
  function saveAgents() {
    clearTimeout(agSaveTimer);
    agSaveTimer = setTimeout(function () {
      if (!topic || topic === 'demo') return;
      var out = { roster: roster, bots: {} };
      bots.forEach(function (b, n) { out.bots[n] = { color: b.color, shape: b.shape, group: b.group, chat: b.chat, status: b.status, step: b.step, time: b.time }; });
      store(AG_KEY, JSON.stringify(out));
    }, 1500);
  }
  function restoreAgents() {
    var o = null;
    try { o = JSON.parse(store(AG_KEY) || 'null'); } catch (e) {}
    if (o && o.bots) {
      if (Array.isArray(o.roster)) roster = o.roster.slice();
      Object.keys(o.bots).forEach(function (n) {
        var b = ensureBot(n), d = o.bots[n] || {};
        ['color', 'shape', 'group', 'chat', 'status', 'step', 'time'].forEach(function (k) { if (d[k] != null) b[k] = d[k]; });
      });
    }
    Object.keys(KNOWN).forEach(function (n) {               // core team is always in the office
      if ((SPACE === 'room') !== (PERSONAL_NAMES.indexOf(n) >= 0)) return;
      ensureBot(n);
      if (roster && roster.indexOf(n) < 0) roster.push(n);
    });
    if (!roster) roster = Object.keys(KNOWN).filter(function (n) { return bots.has(n); });
  }

  function refreshAll() {
    var now = Date.now();
    saveAgents();
    var list = orderedBots();
    var seat = 0;
    list.forEach(function (b, i) {
      b.eff = effStatus(b, now);
      if (b.vis && b.vis.key !== b.shape + b.color) {
        var old = b.vis; disposeVisual(old); b.vis = null;
        buildVisual(b);
        b.vis.root.position.copy(old.root.position); b.vis.placed = old.placed;
      }
      if (!b.vis) buildVisual(b);
      var v = b.vis, desk = SLOTS[Math.min(i, SLOTS.length - 1)];
      var atDesk = b.eff === 'working' || b.eff === 'waiting_user' || b.eff === 'error' || b.eff === 'chat';
      if (atDesk) {
        v.target.set(desk.bx, 0, desk.bz != null ? desk.bz : desk.sz);
        v.targetRy = desk.ry;               // face the laptop
        v.sit = desk.sitY || 0.42;          // pouf / chair height
        if (b.eff === 'waiting_user') v.targetRy = camAz;   // turn to the viewer
      } else {
        var s = LOUNGE_SEATS[seat];
        if (s) { v.target.set(s.x, 0, s.z); v.targetRy = s.ry; v.sit = s.y; }
        else { var k = seat - LOUNGE_SEATS.length; if (SPACE === 'room') v.target.set(-2.8 + (k % 4) * 0.9, 0, 0.9 + Math.floor(k / 4) * 0.9); else v.target.set(-0.4 + (k % 4) * 1.1, 0, 2.2 + Math.floor(k / 4) * 1.0); v.targetRy = camAz; v.sit = 0; }
        seat++;
      }
      if (!v.placed) { v.root.position.copy(v.target); v.root.rotation.y = v.targetRy; v.placed = true; }
      // desk screen
      var col = 0x3a3f47;
      if (b.eff === 'working') col = new THREE.Color(b.color).lerp(new THREE.Color(0xffffff), 0.3).getHex();
      else if (b.eff === 'waiting_user') col = WAIT;
      else if (b.eff === 'error') col = ERR;
      desk.screen.material.color.setHex(col);
      desk.screen.visible = !baked || col !== 0x3a3f47;
      desk.glow.visible = col !== 0x3a3f47; desk.glow.material.color.setHex(col);
      // status bubble + typing hands
      var attn = b.eff === 'waiting_user' || b.eff === 'error';
      v.kind = b.eff === 'working' ? 'typing' : b.eff === 'done' ? 'done' : b.eff === 'chat' ? 'chat' : attn ? b.eff : 'dots';
      v.mark.visible = v.kind !== 'typing';
      if (v.kind !== 'typing' && v.kind !== 'dots') v.markMat.map = ICONS[v.kind];
      v.ring.visible = attn;
      v.ringMat.color.setHex(b.eff === 'error' ? ERR : WAIT);
      // badge
      v.el.className = 'badge ' + b.eff;
      v.el.style.setProperty('--c', b.color);
      v.el.style.setProperty('--sc', STATUS_COLOR[b.eff] || '#888');
      var tc = tasksFor(b.name);
      v.el.querySelector('.n span').innerHTML = esc(b.name) + (tc ? ' <span class="tcnt">· ' + tc + ' თასქი</span>' : '');
      v.el.querySelector('.s').textContent = b.step || STATUS_LABEL[b.eff];
      v.el.title = b.name + ' — ' + STATUS_LABEL[b.eff] + (b.step ? ': ' + b.step : '');
      v.el.style.cursor = b.chat ? 'pointer' : 'default';
    });
    // free desks not used
    for (var d = list.length; d < SLOTS.length; d++) { SLOTS[d].screen.material.color.setHex(0x3a3f47); SLOTS[d].screen.visible = !baked; SLOTS[d].glow.visible = false; }
    drawBoard();
    renderUI();
    requestRender();
  }

  // ----------------------------------------------------------------- board
  function fit(g, text, maxW) {
    if (g.measureText(text).width <= maxW) return text;
    while (text.length > 1 && g.measureText(text + '…').width > maxW) text = text.slice(0, -1);
    return text + '…';
  }
  function hhmm(d) { return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function drawBoard() {
    var g = boardCanvas.getContext('2d'), W = boardCanvas.width, H = boardCanvas.height;
    var list = orderedBots();
    g.fillStyle = '#132a26'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#B0E38A'; g.fillRect(0, 0, W, 10);
    g.textBaseline = 'alphabetic';
    g.fillStyle = '#ffffff'; g.font = '700 66px ' + FONT;
    if (SPACE === 'room') { g.fillText('ჩემი ოთახი', 56, 98); }
    else { g.fillText('Primefarms', 56, 98); var pw = g.measureText('Primefarms ').width; g.fillStyle = '#F9F871'; g.fillText('HQ', 56 + pw, 98); }
    g.font = '500 40px ' + FONT; g.fillStyle = '#9fc7b2'; g.textAlign = 'right';
    g.fillText(hhmm(new Date()) + (topic === 'demo' ? '  · დემო' : ''), W - 56, 96);
    g.textAlign = 'left';

    var y = 140, nowB = Date.now(), waiting = [];
    list.filter(function (b) { return b.eff === 'waiting_user' || b.eff === 'error'; }).forEach(function (b) { waiting = waiting.concat(waitLines(b, nowB)); });
    waiting = waiting.slice(0, 5);
    if (waiting.length) {
      var bh = 78 + waiting.length * 56;
      g.fillStyle = '#FFA41C'; roundRect(g, 40, y, W - 80, bh, 18); g.fill();
      g.fillStyle = '#2a1800'; g.font = '700 44px ' + FONT;
      g.fillText('⏸ გელოდება (' + waiting.length + ')', 72, y + 56);
      g.font = '500 38px ' + FONT;
      waiting.forEach(function (l, i) {
        var line = l.who + ' — ' + l.what;
        g.fillText(fit(g, line, W - 160), 72, y + 110 + i * 56);
      });
      y += bh + 34;
    } else {
      g.fillStyle = 'rgba(20,193,111,0.16)'; roundRect(g, 40, y, W - 80, 76, 18); g.fill();
      g.fillStyle = '#7fe0ad'; g.font = '600 38px ' + FONT;
      g.fillText('✓ არავინ გელოდება', 72, y + 51);
      y += 110;
    }
    // two columns: today's tasks (left, the important part) and who is working (right)
    var colX = 56, colW = 930, rx = 1030, rw = W - rx - 50, y0 = y;
    var tl = tasks || [], today = todayStr();
    g.fillStyle = '#eaf6ef'; g.font = '700 40px ' + FONT;
    g.fillText('📋 დღის თასქები' + (tl.length ? ' (' + tl.length + ')' : ''), colX, y + 10);
    y += 70;
    if (!tl.length) {
      g.fillStyle = '#7f998c'; g.font = '400 34px ' + FONT;
      g.fillText('დღეს თასქები არ არის', colX, y); y += 56;
    }
    var maxRows = Math.max(1, Math.floor((H - 70 - y) / 56));
    tl.slice(0, maxRows).forEach(function (t, i) {
      var overdue = t.date && t.date < today;
      g.fillStyle = PRIO_COLOR[t.priority] || '#9aa3a0';
      g.beginPath(); g.arc(colX + 14, y - 12, 13, 0, Math.PI * 2); g.fill();
      var ag = agentOf(t), chipW = 0;
      if (ag) {
        g.font = '700 28px ' + FONT;
        var label = fit(g, ag, 210); chipW = g.measureText(label).width + 30;
        g.fillStyle = agentColor(ag); roundRect(g, colX + colW - chipW, y - 38, chipW, 44, 22); g.fill();
        g.fillStyle = '#ffffff'; g.fillText(label, colX + colW - chipW + 15, y - 6);
      }
      g.fillStyle = overdue ? '#ff9b93' : '#eaf6ef'; g.font = '500 35px ' + FONT;
      var pre = overdue ? '⚠ ' : (t.time ? t.time + '  ' : '');
      g.fillText(fit(g, pre + t.content, colW - 50 - chipW - 16), colX + 40, y);
      y += 56;
    });
    if (tl.length > maxRows) { g.fillStyle = '#7f998c'; g.font = '400 30px ' + FONT; g.fillText('+ კიდევ ' + (tl.length - maxRows), colX + 40, y - 8); }
    // right column
    g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(rx - 30, y0 - 20, 3, H - y0 - 40);
    var ry = y0;
    g.fillStyle = '#9fc7b2'; g.font = '700 36px ' + FONT;
    g.fillText('მუშაობს', rx, ry + 10); ry += 64;
    var working = list.filter(function (b) { return b.eff === 'working'; });
    if (!working.length) { g.fillStyle = '#7f998c'; g.font = '400 32px ' + FONT; g.fillText('არავინ', rx, ry); ry += 54; }
    working.forEach(function (b) {
      if (ry > H - 90) return;
      g.fillStyle = b.color; g.beginPath(); g.arc(rx + 12, ry - 11, 12, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#eaf6ef'; g.font = '700 32px ' + FONT; g.fillText(fit(g, b.name, rw - 40), rx + 34, ry);
      g.fillStyle = '#a9c4b6'; g.font = '400 28px ' + FONT; g.fillText(fit(g, b.step || '', rw - 40), rx + 34, ry + 36);
      ry += 84;
    });
    var resting = list.filter(function (b) { return b.eff === 'idle' || b.eff === 'done'; });
    if (resting.length) {
      g.fillStyle = '#7f998c'; g.font = '400 32px ' + FONT;
      g.fillText(fit(g, 'ისვენებს: ' + resting.map(function (b) { return b.name; }).join(', '), rw), rx, H - 40);
    }
    boardTex.needsUpdate = true;
  }
  function roundRect(g, x, y, w, h, r) {
    g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }

  // ------------------------------------------------------------------- UI
  var summaryEl = document.getElementById('summary'), alertEl = document.getElementById('alert');
  var listEl = document.getElementById('list'), connEl = document.getElementById('conn');
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function renderUI() {
    var list = orderedBots();
    var w = list.filter(function (b) { return b.eff === 'working'; }).length;
    var q = list.filter(function (b) { return b.eff === 'waiting_user'; });
    var e = list.filter(function (b) { return b.eff === 'error'; });
    summaryEl.innerHTML = '<b>' + w + '</b> მუშაობს' + (q.length ? ' · <b class="w">' + q.length + ' გელოდება</b>' : '') +
      (e.length ? ' · <b class="w">' + e.length + ' შეცდომა</b>' : '') + ' · ' + list.length + ' აგენტი';
    var attn = q.concat(e);
    if (attn.length) {
      var nowA = Date.now();
      alertEl.innerHTML = '⏸ გელოდება:' + attn.map(function (b) {
        return waitLines(b, nowA).map(function (l) { return '<span class="item"><b>' + esc(l.who) + '</b> — ' + esc(l.what) + '</span>'; }).join('');
      }).join('');
      alertEl.hidden = false;
    } else alertEl.hidden = true;
    listEl.innerHTML = list.map(function (b) {
      var ago = b.time ? Math.round((Date.now() - b.time) / 60000) : null;
      return '<div class="row" data-agent="' + esc(b.name) + '"><span class="sw" style="background:' + esc(b.color) + '"></span><div class="t"><b>' + esc(b.name) +
        (b.role ? ' <small style="color:#7a867f;font-weight:400">' + esc(b.role) + '</small>' : '') + '</b><span>' +
        esc(b.step || '—') + (ago != null ? ' · ' + (ago < 1 ? 'ახლა' : ago + ' წთ წინ') : '') + '</span></div>' +
        '<span class="st ' + b.eff + '">' + STATUS_LABEL[b.eff] + '</span></div>';
    }).join('') || '<div class="row"><div class="t"><span>აგენტები ჯერ არ ჩანს</span></div></div>';
    connEl.className = 'conn ' + connState;
    connEl.title = { live: 'ლაივ კავშირი', connecting: 'კავშირი…', reconnecting: 'ხელახლა კავშირი…', error: 'რელეი მიუწვდომელია', demo: 'დემო რეჟიმი', off: 'ტოპიკი არ არის' }[connState] || '';
  }
  function setConn(s) { connState = s; connEl.className = 'conn ' + s; renderUI(); }

  Array.prototype.forEach.call(document.querySelectorAll('#spaces a'), function (a) {
    var sp = a.getAttribute('data-space');
    a.classList.toggle('on', sp === SPACE);
    a.addEventListener('click', function (ev) {
      ev.preventDefault(); if (sp === SPACE) return;
      location.href = location.pathname + (sp === 'room' ? '?space=room' : '') + location.hash;
    });
  });
  var dockEl = document.getElementById('dock');
  document.getElementById('btnList').addEventListener('click', function () {
    dockEl.hidden = !dockEl.hidden; store('pf_dock', dockEl.hidden ? 'off' : null);
    document.body.classList.toggle('dock-open', !dockEl.hidden); updateCamera(); requestRender();
  });
  if (store('pf_dock') === 'off') dockEl.hidden = true;
  document.body.classList.toggle('dock-open', !dockEl.hidden);
  Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (btn) {
    btn.addEventListener('click', function () { showTab(btn.getAttribute('data-tab')); });
  });
  function showTab(tab) {
    Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (x) { x.classList.toggle('on', x.getAttribute('data-tab') === tab); });
    document.getElementById('tasks').hidden = tab !== 'tasks';
    document.getElementById('taddForm').hidden = tab !== 'tasks';
    listEl.hidden = tab !== 'agents';
    store('pf_tab', tab);
  }
  showTab(store('pf_tab') || 'tasks');

  // ---------------------------------------------------------------- tasks (Todoist)
  // Today's tasks come straight from Todoist in the browser (no server, works on the
  // iPhone with the PC off). The token stays in this device's localStorage only.
  // Assigning a task to an agent = a Todoist label with the agent's name (spaces -> _).
  var TD_API = 'https://api.todoist.com/api/v1';
  var tdToken = store('pf_todoist') || '';
  var tdFilter = store('pf_todoist_filter') || 'today | overdue';
  var tasks = [], tasksState = 'off';
  var tasksEl = document.getElementById('tasks'), tcountEl = document.getElementById('tcount'), pickerEl = document.getElementById('picker');
  var PRIO_COLOR = { 4: '#d1453b', 3: '#eb8909', 2: '#246fe0', 1: '#9aa3a0' };
  function agentLabel(name) { return name.replace(/\s+/g, '_'); }
  function agentNames() {
    var names = Array.from(bots.keys());
    Object.keys(KNOWN).forEach(function (n) { if (names.indexOf(n) < 0) names.push(n); });
    return names;
  }
  function agentOf(t) {
    var names = agentNames();
    for (var i = 0; i < t.labels.length; i++) {
      for (var j = 0; j < names.length; j++) if (agentLabel(names[j]) === t.labels[i]) return names[j];
    }
    return null;
  }
  function agentColor(name) { var b = bots.get(name); return b ? b.color : (KNOWN[name] || {}).color || '#888'; }
  function ymd(d) { return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function todayStr() { return ymd(new Date()); }

  // ------------------------------------------------------- relay task store
  // Tasks live in the same relay as the agent statuses, so Claude, Grok and this page
  // can all add / assign / close them. Messages (JSON inside the relay "message"):
  //   {"task":{"op":"add","id":"...","text":"...","agent":"Tommy","due":"2026-11-28","prio":4,"by":"Grok"}}
  //   {"task":{"op":"assign","id":"...","agent":"Tommy"}}   (agent "" = unassign)
  //   {"task":{"op":"done","id":"..."}}
  //   {"task_add":"text", "agent":"...", "due":"...", "prio":3, "by":"..."}   (shorthand, id = relay msg id)
  //   {"tasks":[...full list...], "at": unixSeconds}   (snapshot, so the list survives the relay's 12 h cache)
  // Every device keeps its own copy in localStorage too.
  var RT_KEY = 'pf_rtasks';
  var rt = (function () {
    try { var o = JSON.parse(store(RT_KEY) || 'null'); if (o && o.items) return o; } catch (e) {}
    return { items: {}, gone: [], seen: [], at: 0, snapAt: 0 };
  })();
  function rtSave() { store(RT_KEY, JSON.stringify(rt)); }
  function rtSeen(id) {
    if (!id) return false;
    if (rt.seen.indexOf(id) >= 0) return true;
    rt.seen.push(id); if (rt.seen.length > 600) rt.seen.splice(0, rt.seen.length - 600);
    return false;
  }
  function rtGone(id) { rt.gone.push(id); if (rt.gone.length > 400) rt.gone.splice(0, rt.gone.length - 400); }
  function cleanTask(o, id, by, ts) {
    var due = /^\d{4}-\d{2}-\d{2}/.test(o.due || '') ? String(o.due).slice(0, 16) : (o.due === 'today' ? ymd(new Date(ts)) : '');
    return { id: String(id), text: String(o.text || '').slice(0, 300), agent: o.agent ? String(o.agent) : '',
      due: due, prio: Math.min(4, Math.max(1, parseInt(o.prio, 10) || 1)), by: String(o.by || by || ''), ts: ts,
      space: o.space === 'personal' ? 'personal' : '' };
  }
  var rtDirty = false;
  function applyTaskMsg(d, msgId, ts) {
    if (msgId && rtSeen(msgId)) return false;
    var changed = false;
    // snapshots from old page versions (no v:2) dropped the personal-space flag, so they are ignored
    if (Array.isArray(d.tasks) && (d.v || 0) >= 2) {
      var at = (d.at ? d.at * 1000 : ts);
      rt.snapAt = Math.max(rt.snapAt, at);
      if (at > rt.at) {
        rt.items = {};
        d.tasks.forEach(function (o) { if (o && o.id && o.text) rt.items[o.id] = cleanTask(o, o.id, o.by, o.ts || at); });
        rt.at = at; changed = true;
      }
    }
    var ev = d.task;
    if (typeof d.task_add === 'string') ev = { op: 'add', id: 'r' + (msgId || Date.now()), text: d.task_add, agent: d.agent, due: d.due, prio: d.prio, by: d.by, space: d.space };
    if (ev && typeof ev === 'object' && ev.id) {
      var id = String(ev.id), op = ev.op || 'add';
      if (op === 'add' && ev.text && !rt.items[id] && rt.gone.indexOf(id) < 0) { rt.items[id] = cleanTask(ev, id, ev.by, ts); changed = true; }
      if (op === 'assign' && rt.items[id]) { rt.items[id].agent = ev.agent ? String(ev.agent) : ''; changed = true; }
      if (op === 'edit' && rt.items[id]) { if (ev.text) rt.items[id].text = String(ev.text).slice(0, 300); if (ev.due != null) rt.items[id].due = cleanTask(ev, id, '', ts).due; if (ev.prio) rt.items[id].prio = cleanTask(ev, id, '', ts).prio; if (ev.space != null) rt.items[id].space = ev.space === 'personal' ? 'personal' : ''; changed = true; }
      if (op === 'done' || op === 'delete') { if (rt.items[id]) { delete rt.items[id]; changed = true; } rtGone(id); }
      rt.at = Math.max(rt.at, ts);
    }
    if (changed) rtDirty = true;
    rtSave();
    return changed;
  }
  function rtPost(obj) {
    if (!topic || topic === 'demo') return Promise.resolve();
    return fetch(relayBase + '/' + encodeURIComponent(topic), {
      method: 'POST', body: JSON.stringify(obj), headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, referrerPolicy: 'no-referrer'
    }).catch(function () {});
  }
  var snapTimer = null;
  function rtScheduleSnapshot(delay) {
    clearTimeout(snapTimer);
    snapTimer = setTimeout(function () {
      var list = Object.keys(rt.items).map(function (k) { return rt.items[k]; });
      var at = Math.floor(Date.now() / 1000);
      rt.at = Math.max(rt.at, at * 1000); rt.snapAt = at * 1000; rtSave();
      rtPost({ tasks: list, at: at, v: 2 });
    }, delay || 4000);
  }
  setInterval(function () {
    if (!topic || topic === 'demo' || Date.now() - teamSeenAt < 6 * 3600 * 1000) return;
    var chat = {}, groups = {}, looks = {}, n = 0;
    bots.forEach(function (b, k) { if (b.chat) { chat[k] = b.chat; n++; } if (b.group) groups[k] = b.group; looks[k] = { shape: b.shape, color: b.color }; });
    if (!n) return;
    teamSeenAt = Date.now();
    setTimeout(function () { rtPost({ team: { chat: chat, groups: groups, looks: looks }, v: 2 }); }, Math.random() * 60000);
  }, 10 * 60 * 1000);
  // keep a fresh snapshot in the relay (its cache is 12 h): re-post if the last one is older than 6 h
  setInterval(function () {
    if (topic && topic !== 'demo' && Object.keys(rt.items).length && Date.now() - rt.snapAt > 6 * 3600 * 1000) rtScheduleSnapshot(Math.random() * 60000);
  }, 10 * 60 * 1000);
  function rtTasksForView() {
    var today = todayStr();
    return Object.keys(rt.items).map(function (k) { return rt.items[k]; })
      .filter(function (t) { return (!t.due || t.due.slice(0, 10) <= today) && ((t.space === 'personal') === (SPACE === 'room')); })
      .map(function (t) {
        return { id: t.id, src: 'relay', content: t.text, priority: t.prio, date: t.due ? t.due.slice(0, 10) : '', time: t.due && t.due.length > 10 ? t.due.slice(11, 16) : '',
          labels: t.agent ? [agentLabel(t.agent)] : [], by: t.by };
      });
  }

  function plain(txt) { return String(txt || '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*_`]/g, '').trim(); }
  function normTask(t) {
    var d = t.due && t.due.date ? String(t.due.date) : '';
    return { src: 'todoist', id: String(t.id), content: plain(t.content), priority: t.priority || 1, date: d.slice(0, 10), time: d.length > 10 ? d.slice(11, 16) : '', labels: t.labels || [] };
  }
  function sortTasks() {
    var today = todayStr();
    tasks.sort(function (a, b) {
      var oa = a.date && a.date < today ? 0 : 1, ob = b.date && b.date < today ? 0 : 1;
      if (oa !== ob) return oa - ob;
      if (a.priority !== b.priority) return b.priority - a.priority;
      return (a.time || '99') < (b.time || '99') ? -1 : 1;
    });
  }
  function tdFetch(path, opts) {
    opts = opts || {};
    var headers = { Authorization: 'Bearer ' + tdToken };
    if (opts.body) headers['Content-Type'] = 'application/json';
    return fetch(TD_API + path, { method: opts.method || 'GET', headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined, cache: 'no-store', referrerPolicy: 'no-referrer' })
      .then(function (r) {
        if (r.status === 401 || r.status === 403) { var e = new Error('auth'); e.auth = true; throw e; }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.status === 204 ? null : r.json().catch(function () { return null; });
      });
  }
  var demoTaskList = null, tdTasks = [];
  function rebuildTasks() {
    var base = topic === 'demo' ? (demoTaskList || (demoTaskList = demoTasks())) : rtTasksForView();
    tasks = base.concat(SPACE === 'room' ? [] : tdTasks);
    if (tasksState !== 'auth' && tasksState !== 'error') tasksState = topic === 'demo' ? 'demo' : 'ok';
    afterTasks();
  }
  function loadTasks() {
    if (!tdToken) { tdTasks = []; rebuildTasks(); return; }
    var all = [];
    function page(cursor) {
      return tdFetch('/tasks/filter?limit=200&query=' + encodeURIComponent(tdFilter) + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''))
        .then(function (d) { all = all.concat((d && d.results) || []); if (d && d.next_cursor && all.length < 400) return page(d.next_cursor); });
    }
    page().then(function () { tdTasks = all.map(normTask); tasksState = 'ok'; rebuildTasks(); })
      .catch(function (e) { tasksState = e.auth ? 'auth' : 'error'; rebuildTasks(); });
  }
  function afterTasks() { sortTasks(); renderTasks(); refreshAll(); }
  function demoTasks() {
    var t = todayStr(), yd = ymd(new Date(Date.now() - 86400000));
    if (SPACE === 'room') return [
      { id: 'p1', content: 'ესპანურის გაკვეთილი: 1 სტატია', priority: 3, date: t, time: '', labels: ['ესპანური'] },
      { id: 'p2', content: 'წიგნი: 20 გვერდი', priority: 2, date: t, time: '', labels: [] },
      { id: 'p3', content: 'ვარჯიში 30 წუთი', priority: 4, date: t, time: '19:00', labels: [] },
      { id: 'p4', content: 'პორტფელის კვირის მიმოხილვა', priority: 2, date: yd, time: '', labels: ['ინვესტიციები'] }
    ];
    return [
      { id: 'd1', content: 'კლიენტისთვის ინვოისის გაგზავნა', priority: 4, date: yd, time: '', labels: ['Primefarms_ERP'] },
      { id: 'd2', content: 'შეხვედრის მომზადება მომწოდებელთან', priority: 4, date: t, time: '15:00', labels: [] },
      { id: 'd3', content: 'საიტის SEO ანგარიში კვირისთვის', priority: 3, date: t, time: '', labels: ['Tommy'] },
      { id: 'd4', content: 'საწყობის ნაშთების შემოწმება', priority: 3, date: t, time: '', labels: [] },
      { id: 'd5', content: 'თვის ხარჯების შეჯერება', priority: 2, date: t, time: '', labels: ['პირადი_ფინანსისტი'] },
      { id: 'd6', content: 'ფოსტის დახარისხება და პასუხები', priority: 1, date: t, time: '', labels: ['Liverbird'] }
    ];
  }
  function fmtDate(d) {
    var M = ['იან', 'თებ', 'მარ', 'აპრ', 'მაი', 'ივნ', 'ივლ', 'აგვ', 'სექ', 'ოქტ', 'ნოე', 'დეკ'];
    return parseInt(d.slice(8, 10), 10) + ' ' + M[parseInt(d.slice(5, 7), 10) - 1];
  }
  function renderTasks() {
    var today = todayStr();
    tcountEl.textContent = tasks.length ? String(tasks.length) : '';
    if (tasksState === 'loading') { tasksEl.innerHTML = '<div class="tnote">იტვირთება…</div>'; return; }
    var warn = tasksState === 'auth' ? '<div class="tnote">Todoist ტოკენი არასწორია. <button type="button" data-act="setup">⚙</button></div>' : '';
    if (!tasks.length) { tasksEl.innerHTML = warn + '<div class="tnote">დღეს თასქები არ არის.<br>ჩაწერე ზემოთ, ან უთხარი Claude-ს ან Grok-ს და აქ გამოჩნდება.</div>'; return; }
    var html = warn, lastGroup = '';
    tasks.forEach(function (t) {
      var overdue = t.date && t.date < today;
      var group = overdue ? 'ვადაგადაცილებული' : 'დღეს';
      if (group !== lastGroup) { html += '<div class="tgroup">' + group + '</div>'; lastGroup = group; }
      var ag = agentOf(t);
      var meta = [overdue ? fmtDate(t.date) : t.time, t.by ? t.by + '-მ დაამატა' : (t.src === 'todoist' ? 'Todoist' : '')].filter(Boolean).join(' · ');
      html += '<div class="task p' + t.priority + (overdue ? ' overdue' : '') + '" data-id="' + esc(t.id) + '">' +
        '<button type="button" class="chk" data-act="done" title="შესრულდა"></button>' +
        '<div class="tt"><div class="tc">' + esc(t.content) + '</div>' + (meta ? '<div class="tm">' + esc(meta) + '</div>' : '') + '</div>' +
        (ag ? '<button type="button" class="ag" data-act="assign" style="--c:' + esc(agentColor(ag)) + '">' + esc(ag) + '</button>'
            : '<button type="button" class="ag none" data-act="assign">+ აგენტი</button>') + '</div>';
    });
    tasksEl.innerHTML = html;
  }
  var taddForm = document.getElementById('taddForm'), taddInput = document.getElementById('taddInput');
  taddForm.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var text = taddInput.value.trim(); if (!text) { taddInput.focus(); return; }
    taddInput.value = ''; taddInput.blur();
    var id = 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    var task = { op: 'add', id: id, text: text, due: todayStr(), prio: 1, by: 'შენ' };
    if (SPACE === 'room') task.space = 'personal';
    if (topic === 'demo') { demoTaskList.push({ id: id, content: text, priority: 1, date: todayStr(), time: '', labels: [] }); rebuildTasks(); return; }
    applyTaskMsg({ task: task }, null, Date.now()); rebuildTasks();
    rtPost({ task: task }); rtScheduleSnapshot();
  });
  tasksEl.addEventListener('click', function (ev) {
    var btn = ev.target.closest('[data-act]'); if (!btn) return;
    var act = btn.getAttribute('data-act');
    if (act === 'setup') { openSetup(); return; }
    var row = btn.closest('.task'), id = row && row.getAttribute('data-id');
    var t = tasks.filter(function (x) { return x.id === id; })[0]; if (!t) return;
    if (act === 'done') completeTask(t, row);
    if (act === 'assign') openPicker(t, btn);
  });
  function completeTask(t, row) {
    row.classList.add('leaving');
    setTimeout(function () {
      if (t.src === 'todoist') tdTasks = tdTasks.filter(function (x) { return x.id !== t.id; });
      if (topic === 'demo') demoTaskList = demoTaskList.filter(function (x) { return x.id !== t.id; });
      rebuildTasks();
    }, 350);
    if (tasksState === 'demo') return;
    if (t.src === 'relay') { var evd = { task: { op: 'done', id: t.id } }; applyTaskMsg(evd, null, Date.now()); rtPost(evd); rtScheduleSnapshot(); return; }
    tdFetch('/tasks/' + encodeURIComponent(t.id) + '/close', { method: 'POST' }).catch(function () { loadTasks(); });
  }
  function openPicker(t, anchor) {
    var names = orderedBots().map(function (b) { return b.name; });
    if (!names.length) names = Object.keys(KNOWN);
    var cur = agentOf(t);
    pickerEl.innerHTML = names.map(function (n) {
      return '<button type="button" data-name="' + esc(n) + '"><i style="--c:' + esc(agentColor(n)) + '"></i>' + esc(n) + (n === cur ? ' ✓' : '') + '</button>';
    }).join('') + (cur ? '<button type="button" class="x" data-name="">✕ მოხსნა</button>' : '');
    pickerEl.hidden = false;
    var r = anchor.getBoundingClientRect(), pw = pickerEl.offsetWidth, ph = pickerEl.offsetHeight;
    var left = Math.max(8, Math.min(window.innerWidth - pw - 8, r.right - pw));
    var top = r.bottom + 6 + ph > window.innerHeight ? r.top - ph - 6 : r.bottom + 6;
    pickerEl.style.left = left + 'px'; pickerEl.style.top = Math.max(8, top) + 'px';
    pickerEl.onclick = function (ev) {
      var b = ev.target.closest('button'); if (!b) return;
      pickerEl.hidden = true;
      assignTask(t, b.getAttribute('data-name'));
    };
  }
  document.addEventListener('pointerdown', function (ev) {
    if (!pickerEl.hidden && !pickerEl.contains(ev.target) && !ev.target.closest('[data-act="assign"]')) pickerEl.hidden = true;
  });
  function assignTask(t, name) {
    var agentLabels = agentNames().map(agentLabel);
    var old = t.labels.slice();
    t.labels = t.labels.filter(function (l) { return agentLabels.indexOf(l) < 0; });
    if (name) t.labels.push(agentLabel(name));
    afterTasks();
    if (tasksState === 'demo') return;
    if (t.src === 'relay') { var eva = { task: { op: 'assign', id: t.id, agent: name || '' } }; applyTaskMsg(eva, null, Date.now()); rtPost(eva); rtScheduleSnapshot(); rebuildTasks(); return; }
    tdFetch('/tasks/' + encodeURIComponent(t.id), { method: 'POST', body: { labels: t.labels } })
      .catch(function () { t.labels = old; afterTasks(); });
  }
  function tasksFor(name) { return (tasks || []).filter(function (t) { return agentOf(t) === name; }).length; }
  setInterval(loadTasks, 2 * 60 * 1000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) loadTasks(); });

  var setupEl = document.getElementById('setup');
  var topicInput = document.getElementById('topicInput'), relayInput = document.getElementById('relayInput');
  var tdInput = document.getElementById('tdInput'), tdFilterInput = document.getElementById('tdFilterInput');
  function openSetup() { topicInput.value = topic === 'demo' ? '' : topic; relayInput.value = relayBase; tdInput.value = tdToken; tdFilterInput.value = tdFilter; setupEl.hidden = false; }
  document.getElementById('btnCfg').addEventListener('click', openSetup);
  document.getElementById('btnClose').addEventListener('click', function () { setupEl.hidden = true; });
  document.getElementById('btnDemo').addEventListener('click', function () { setupEl.hidden = true; setTopic('demo'); });
  document.getElementById('setupForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var t = topicInput.value.trim(), r = relayInput.value.trim().replace(/\/+$/, '');
    if (/^https:\/\/[^\s/]+/.test(r)) { relayBase = r; store('pf_relay', r); }
    var tk = tdInput.value.trim(), fl = tdFilterInput.value.trim() || 'today | overdue';
    if (tk !== tdToken || fl !== tdFilter) {
      tdToken = tk; tdFilter = fl; store('pf_todoist', tk || null); store('pf_todoist_filter', fl);
      tasks = []; loadTasks();
    }
    if (!validTopic(t)) { if (t || !topic) { topicInput.focus(); return; } setupEl.hidden = true; return; }
    setupEl.hidden = true;
    if (t !== topic) setTopic(t);
  });

  function setTopic(t) {
    topic = t;
    if (t && t !== 'demo') store('pf_topic', t);
    try { history.replaceState(null, '', location.pathname + location.search + (t ? '#' + t : '')); } catch (e) {}
    resetBots();
    connect();
    loadTasks();
  }
  function resetBots() {
    Array.from(bots.keys()).forEach(removeBot);
    roster = null;
    if (topic && topic !== 'demo') restoreAgents();
  }
  window.addEventListener('hashchange', function () {
    var t = topicFromHash();
    if (t && t !== topic) { topic = t; resetBots(); connect(); }
  });

  // ---------------------------------------------------------------- relay
  var es = null, lastId = null, demoTimer = null, pollTimer = null;
  function disconnect() {
    if (es) { es.close(); es = null; }
    if (demoTimer) { clearInterval(demoTimer); demoTimer = null; }
  }
  function topicUrl(path) { return relayBase + '/' + encodeURIComponent(topic) + path; }

  function pollHistory() {
    return fetch(topicUrl('/json?poll=1'), { cache: 'no-store', referrerPolicy: 'no-referrer' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
      .then(function (txt) {
        txt.split('\n').forEach(function (line) {
          if (!line.trim()) return;
          try {
            var e = JSON.parse(line);
            if (e.event === 'message') { handleMessage(e.message, e.time, e.id); if (e.id) lastId = e.id; }
          } catch (x) {}
        });
        refreshAll();
      });
  }

  function openStream() {
    if (es) es.close();
    es = new EventSource(topicUrl('/sse') + (lastId ? '?since=' + encodeURIComponent(lastId) : ''));
    es.onopen = function () { setConn('live'); };
    es.onerror = function () { setConn(es && es.readyState === 2 ? 'error' : 'reconnecting'); };
    es.addEventListener('message', function (ev) {
      try {
        var e = JSON.parse(ev.data);
        if (e.event && e.event !== 'message') return;
        if (e.id) lastId = e.id;
        handleMessage(e.message != null ? e.message : e, e.time, e.id);
        refreshAll();
      } catch (x) {}
    });
  }

  function connect() {
    disconnect();
    lastId = null;
    if (!topic) { setConn('off'); refreshAll(); openSetup(); return; }
    if (topic === 'demo') { startDemo(); return; }
    setConn('connecting');
    pollHistory().catch(function () { setConn('error'); }).then(function () {
      if (topic && topic !== 'demo') openStream();
    });
  }

  // fallback: if the stream is down, re-poll; also refresh stale "working"
  setInterval(function () {
    if (topic && topic !== 'demo' && (!es || es.readyState === 2)) { pollHistory().then(openStream).catch(function () { setConn('error'); }); }
    refreshAll();
  }, 60 * 1000);

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) return;
    if (topic && topic !== 'demo' && (!es || es.readyState !== 1)) { pollHistory().then(openStream).catch(function () { setConn('error'); }); }
    requestRender();
  });

  // ----------------------------------------------------------------- demo
  function startDemo() {
    setConn('demo');
    var names = SPACE === 'room' ? ['ესპანური', 'ინვესტიციები', 'Thinking Big'] : ['Liverbird', 'Tommy', 'Primefarms ERP', 'პირადი ფინანსისტი'];
    if (SPACE === 'room') handleMessage({ groups: { 'ესპანური': 'Personal', 'ინვესტიციები': 'Personal', 'Thinking Big': 'Personal' },
      looks: { 'ესპანური': { shape: 'bubble', color: '#E8553D' }, 'ინვესტიციები': { shape: 'hexagon', color: '#2BB3B1' }, 'Thinking Big': { shape: 'drop', color: '#C9B03A' } } });
    var steps = {
      'Liverbird': ['ფოსტის დახარისხება', 'AZUD-ის პასუხის მომზადება', 'დღის გეგმა'],
      'Tommy': ['„სარწყავი სისტემები“ SEO', 'ბლოგის სტატია', 'ქივორდების ანალიზი'],
      'Primefarms ERP': ['Form 2 ექსპორტი', 'საწყობის ნაშთები', 'ინვოისის შაბლონი'],
      'პირადი ფინანსისტი': ['თვის ხარჯები', 'ბიუჯეტის განახლება', 'ანგარიშების შეჯერება'],
      'ესპანური': ['სტატია: La Liga', 'ლექსიკის ქვიზი', 'გრამატიკა'], 'ინვესტიციები': ['პორტფელის მიმოხილვა', 'კომპანიის ანალიზი', 'ბაზრის სიახლეები'],
      'Thinking Big': ['კვირის მიზნები', 'წიგნის კონსპექტი', 'იდეების სია']
    };
    var seq = ['working', 'working', 'idle', 'waiting_user', 'working', 'done'];
    handleMessage({ roster: names });
    var tick = parseInt(params.get('step') || '0', 10) || 0;
    function step() {
      names.forEach(function (n, i) {
        var st = seq[(tick + i * 2) % seq.length];
        var s = steps[n][(tick + i) % 3];
        handleMessage({ bot: n, status: st, step: st === 'waiting_user' ? 'დასტური მჭირდება: ' + s : st === 'idle' ? 'ახალ ამოცანას ელოდება' : s });
      });
      tick++;
      refreshAll();
    }
    step();
    demoTimer = setInterval(step, 7000);
  }

  // ---------------------------------------------------------------- camera
  var cam = { az: VIEW.az, pol: VIEW.pol, zoom: 1, target: new THREE.Vector3(VIEW.target[0], VIEW.target[1], VIEW.target[2]), pan: new THREE.Vector3() };
  var DEFAULT_CAM = { az: cam.az, pol: cam.pol, zoom: 1 };
  function updateCamera() {
    var w = window.innerWidth, h = window.innerHeight, aspect = w / h;
    var portrait = aspect < 0.8;
    var half = Math.max(8.9, (portrait ? 10.2 : 11.6) / aspect) * VIEW.fit / cam.zoom;
    // portrait: draw the room in the upper part, the status list docks below
    var k = portrait ? 0.3 : 0;
    camera.left = -half * aspect; camera.right = half * aspect;
    camera.top = half * (1 - k); camera.bottom = -half * (1 + k);
    // desktop: keep the room clear of the task panel on the right
    var dockW = (!portrait && dockEl && !dockEl.hidden) ? dockEl.offsetWidth + 16 : 0;
    var off = dockW / 2 * (camera.right - camera.left) / w;
    camera.left += off; camera.right += off;
    camera.updateProjectionMatrix();
    var t = cam.target.clone().add(cam.pan);
    var r = 40;
    camera.position.set(
      t.x + r * Math.sin(cam.pol) * Math.sin(cam.az),
      t.y + r * Math.cos(cam.pol),
      t.z + r * Math.sin(cam.pol) * Math.cos(cam.az));
    camera.lookAt(t);
    camera.updateMatrixWorld();
    camAz = cam.az;
    positionBg();
  }
  var wasPortrait = null;
  function resize() {
    var portrait = window.innerWidth / window.innerHeight < 0.8;
    if (portrait !== wasPortrait) {
      document.body.classList.toggle('portrait', portrait);
      wasPortrait = portrait;
    }
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    updateCamera(); requestRender();
  }
  window.addEventListener('resize', resize);

  // The view is fixed (no pan / zoom / rotate). A horizontal swipe slides the whole scene
  // like a page and switches between the office and the personal room.
  var LOCK_VIEW = document.body.classList.contains('wallpaper');
  var stageEls = ['scene', 'badges', 'bg'].map(function (id) { return document.getElementById(id); }).filter(Boolean);
  function setShift(px, ms) {
    stageEls.forEach(function (el) {
      el.style.transition = ms ? 'transform ' + ms + 'ms cubic-bezier(.2,.7,.2,1), opacity ' + ms + 'ms' : 'none';
      if (el.id === 'bg') { el.style.marginLeft = px + 'px'; return; }   // #bg already uses transform for placement
      el.style.transform = px ? 'translateX(' + px + 'px)' : '';
    });
  }
  // tap an agent (or its badge) -> open its chat: Grok Bot (grokbot://, PC app) or Claude (https)
  var toastEl = null;
  function toast(msg) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.id = 'toast'; document.body.appendChild(toastEl); }
    toastEl.textContent = msg; toastEl.classList.add('on');
    clearTimeout(toastEl._t); toastEl._t = setTimeout(function () { toastEl.classList.remove('on'); }, 2600);
  }
  function openChat(b) {
    if (!LOCK_VIEW && b) { openChatPanel(b); return; }   // app / browser: chat right here
    var url = b && b.chat;
    if (!url) { toast(b.name + ': ჩატის ბმული ჯერ არ არის'); return; }
    if (/^grokbot:\/\//i.test(url)) {
      window.location.href = url; return;
    }
    if (/^https:\/\//i.test(url)) { window.open(url, '_blank', 'noopener'); return; }
  }
  var _ray2 = new THREE.Raycaster(), _ndc = new THREE.Vector2();
  function botAt(x, y) {
    _ndc.set(x / window.innerWidth * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    _ray2.setFromCamera(_ndc, camera);
    var best = null, bestD = Infinity;
    orderedBots().forEach(function (b) {
      if (!b.vis) return;
      var hit = _ray2.intersectObject(b.vis.body, true)[0];
      if (hit && hit.distance < bestD) { bestD = hit.distance; best = b; }
    });
    return best;
  }
  // ------------------------------------------------------------ in-app chat
  // Messages go through the relay as {"talk":{"id","to","from":"Gio","text","ts"}};
  // a listener on Gio's PC answers with {"talk":{"id","re":<msg id>,"from":<agent>,"text"}}.
  // History is kept on this device (localStorage) because the relay forgets after 12 h.
  var CHAT_KEY = 'pf_chat';
  var COPY_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
  var chats = (function () { try { return JSON.parse(store(CHAT_KEY) || '{}') || {}; } catch (e) { return {}; } })();
  var chatEl = document.getElementById('chat'), chatLog = document.getElementById('chatLog');
  var chatInput = document.getElementById('chatInput'), chatName = document.getElementById('chatName');
  var chatSt = document.getElementById('chatSt'), chatExt = document.getElementById('chatExt'), chatDot = document.getElementById('chatDot');
  var chatWith = null;
  function chatSave() {
    Object.keys(chats).forEach(function (n) { if (chats[n].length > 80) chats[n] = chats[n].slice(-80); });
    store(CHAT_KEY, JSON.stringify(chats));
  }
  function chatAdd(agent, m) {
    var list = chats[agent] || (chats[agent] = []);
    for (var i = 0; i < list.length; i++) if (list[i].id === m.id) return false;
    list.push(m);
    list.sort(function (a, b) { return a.ts - b.ts; });
    chatSave();
    return true;
  }
  function applyTalk(t, ts) {
    if (!t || !t.id) return;
    var changed = false;
    if (t.re) {                                     // reply from an agent
      var agent = String(t.from || '');
      changed = chatAdd(agent, { id: String(t.id), who: 'bot', text: String(t.text || '').slice(0, 4000), ts: ts, re: String(t.re) });
      (chats[agent] || []).forEach(function (m) { if (m.id === String(t.re)) m.pending = false; });
      chatSave();
      if (changed && chatWith !== agent && t.text) toast(agent + ': ' + String(t.text).slice(0, 80));
    } else if (t.to) {                              // a message Gio sent (maybe from another device)
      changed = chatAdd(String(t.to), { id: String(t.id), who: 'me', text: String(t.text || '').slice(0, 2000), ts: ts, pending: true, img: t.img ? String(t.img) : '' });
    }
    if (changed && chatWith) renderChat();
    if (changed) refreshAll();
  }
  function fmtTime(ts) { var d = new Date(ts); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  function renderChat() {
    if (!chatWith) return;
    var list = chats[chatWith] || [], now = Date.now();
    var waiting = list.some(function (m) { return m.who === 'me' && m.pending && now - m.ts < 30 * 60 * 1000; });
    var html = list.map(function (m) {
      var pic = m.thumb ? '<img class="mimg" src="' + m.thumb + '" alt="">' : (m.img ? '<div class="mimgph">🖼 ფოტო</div>' : '');
      return '<div class="msg ' + m.who + '" data-id="' + esc(m.id) + '">' + pic + esc(m.text) + '<small>' + fmtTime(m.ts) + (m.who === 'me' && m.pending ? ' · გაგზავნილია' : '') +
        (m.text ? ' <button type="button" class="mcopy" data-copy="' + esc(m.id) + '" aria-label="კოპირება">' + COPY_SVG + '</button>' : '') + '</small></div>';
    }).join('');
    if (waiting) html += '<div class="msg bot typing">' + esc(chatWith) + ' წერს…</div>';
    chatLog.innerHTML = html || '<div class="cempty">მისწერე ' + esc(chatWith) + '-ს.<br>პასუხს გაგცემს, როცა კომპიუტერი ჩართულია.</div>';
    chatLog.scrollTop = chatLog.scrollHeight;
    var b = bots.get(chatWith);
    chatSt.textContent = waiting ? 'პასუხს ელოდება…' : (b ? STATUS_LABEL[b.eff] || '' : '');
  }
  function openChatPanel(b) {
    chatWith = b.name;
    chatName.textContent = b.name;
    chatDot.style.setProperty('--c', b.color);
    if (b.chat) { chatExt.hidden = false; chatExt.href = b.chat; chatExt.textContent = /^grokbot:/i.test(b.chat) ? 'Grok Bot ↗' : 'Claude ↗'; }
    else chatExt.hidden = true;
    chatEl.hidden = false;
    renderChat();
    if (!isMobile) chatInput.focus();
  }
  document.getElementById('chatClose').addEventListener('click', function () { chatEl.hidden = true; chatWith = null; });
  // copy a message (long-press selection is unreliable in the iOS home-screen app)
  chatLog.addEventListener('click', function (ev) {
    var btn = ev.target.closest('[data-copy]'); if (!btn || !chatWith) return;
    var m = (chats[chatWith] || []).filter(function (x) { return x.id === btn.getAttribute('data-copy'); })[0]; if (!m) return;
    var done = function () { btn.innerHTML = '✓'; btn.classList.add('ok'); setTimeout(function () { btn.innerHTML = COPY_SVG; btn.classList.remove('ok'); }, 1300); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(m.text).then(done, function () { fallbackCopy(m.text); done(); });
    else { fallbackCopy(m.text); done(); }
  });
  function fallbackCopy(text) {
    var ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', '');
    ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta);
    ta.select(); ta.setSelectionRange(0, text.length);
    try { document.execCommand('copy'); } catch (e) {}
    ta.remove();
  }
  // tap an agent in the bottom list -> chat with it
  listEl.addEventListener('click', function (ev) {
    var row = ev.target.closest('[data-agent]'); if (!row || LOCK_VIEW) return;
    var b = bots.get(row.getAttribute('data-agent')); if (b) openChatPanel(b);
  });
  // photos: compressed in the browser and sent through the relay in small chunks
  // (the relay only takes text messages up to 4 KB and forgets them after 12 h)
  var pendingImg = null;                                   // { full: base64 jpeg, thumb: dataURL }
  var imgPrev = document.getElementById('chatImgPrev'), imgFile = document.getElementById('chatFile');
  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () { URL.revokeObjectURL(url); resolve(im); };
      im.onerror = reject; im.src = url;
    });
  }
  function jpeg(im, maxSide, q) {
    var k = Math.min(1, maxSide / Math.max(im.naturalWidth, im.naturalHeight));
    var c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', q);
  }
  function setPendingImage(file) {
    if (!file || !/^image\//.test(file.type)) return;
    loadImage(file).then(function (im) {
      var side = 1100, q = 0.62, d = jpeg(im, side, q);
      while (d.length > 60000 && side > 420) { side = Math.round(side * 0.82); q = Math.max(0.45, q - 0.04); d = jpeg(im, side, q); }
      pendingImg = { full: d.split(',')[1], thumb: jpeg(im, 260, 0.6) };
      imgPrev.innerHTML = '<img src="' + pendingImg.thumb + '" alt=""><button type="button" id="chatImgX" aria-label="მოხსნა">✕</button>';
      imgPrev.hidden = false;
      document.getElementById('chatImgX').onclick = function () { pendingImg = null; imgPrev.hidden = true; imgPrev.innerHTML = ''; };
    }).catch(function () { toast('ფოტო ვერ წავიკითხე'); });
  }
  document.getElementById('chatAttach').addEventListener('click', function () { imgFile.value = ''; imgFile.click(); });
  imgFile.addEventListener('change', function () { setPendingImage(imgFile.files && imgFile.files[0]); });
  chatInput.addEventListener('paste', function (ev) {
    var items = (ev.clipboardData && ev.clipboardData.items) || [];
    for (var i = 0; i < items.length; i++) if (items[i].kind === 'file' && /^image\//.test(items[i].type)) { setPendingImage(items[i].getAsFile()); ev.preventDefault(); return; }
  });
  function sendChunks(imgId, b64) {
    var size = 3600, n = Math.ceil(b64.length / size), i = 0;
    function next() {
      if (i >= n) return Promise.resolve(n);
      var part = { imgc: { id: imgId, i: i, n: n, d: b64.slice(i * size, (i + 1) * size) } };
      i++;
      return rtPost(part).then(next);
    }
    return next();
  }
  document.getElementById('chatForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var text = chatInput.value.trim(), img = pendingImg;
    if ((!text && !img) || !chatWith) return;
    chatInput.value = ''; pendingImg = null; imgPrev.hidden = true; imgPrev.innerHTML = '';
    var id = 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    var to = chatWith;
    var msg = { id: id, to: to, from: 'Gio', text: text, ts: Math.floor(Date.now() / 1000), space: SPACE === 'room' ? 'personal' : '' };
    chatAdd(to, { id: id, who: 'me', text: text, ts: Date.now(), pending: true, thumb: img ? img.thumb : '', img: img ? 'i' + id : '' });
    renderChat();
    if (topic === 'demo') {
      setTimeout(function () { applyTalk({ id: 'r' + id, re: id, from: to, text: 'დემო პასუხი: მივიღე' + (img ? ' ფოტო' : '') + (text ? ' „' + text + '“' : '') }, Date.now()); }, 1200);
      return;
    }
    if (!img) { rtPost({ talk: msg }); return; }
    chatSt.textContent = 'ფოტო იგზავნება…';
    sendChunks('i' + id, img.full).then(function (n) {
      msg.img = 'i' + id; msg.imgN = n;
      return rtPost({ talk: msg });
    }).then(function () { renderChat(); });
  });
  setInterval(function () { if (chatWith) renderChat(); }, 60 * 1000);

  var drag = null;
  canvas.addEventListener('pointerdown', function (e) {
    if (drag) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: Date.now(), dx: 0, horiz: null };
  });
  canvas.addEventListener('pointermove', function (e) {
    if (!drag || e.pointerId !== drag.id || LOCK_VIEW) return;
    var dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
    if (drag.horiz === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) drag.horiz = Math.abs(dx) > Math.abs(dy);
    if (!drag.horiz) return;
    var allowed = (SPACE === 'office' && dx < 0) || (SPACE === 'room' && dx > 0);
    drag.dx = allowed ? dx : dx * 0.15;                 // rubber band when there is nothing on that side
    setShift(drag.dx, 0);
  });
  function endDrag(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var d = drag; drag = null;
    if (e.type === 'pointerup' && !d.horiz && Math.abs(e.clientX - d.x0) < 10 && Math.abs(e.clientY - d.y0) < 10 && Date.now() - d.t0 < 600) {
      var hitBot = botAt(e.clientX, e.clientY); if (hitBot) openChat(hitBot);
      setShift(0, 0); return;
    }
    if (LOCK_VIEW) return;
    var w = window.innerWidth, dt = Math.max(1, Date.now() - d.t0), v = Math.abs(d.dx) / dt;
    var allowed = (SPACE === 'office' && d.dx < 0) || (SPACE === 'room' && d.dx > 0);
    if (e.type === 'pointerup' && d.horiz && allowed && (Math.abs(d.dx) > w * 0.25 || (v > 0.5 && Math.abs(d.dx) > 40))) {
      var target = SPACE === 'office' ? 'room' : 'office';
      setShift(d.dx < 0 ? -w : w, 220);
      try { sessionStorage.setItem('pf_enter', d.dx < 0 ? 'right' : 'left'); } catch (x) {}
      setTimeout(function () { location.href = location.pathname + (target === 'room' ? '?space=room' : '') + location.hash; }, 200);
    } else {
      setShift(0, 220);
    }
  }
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  canvas.addEventListener('wheel', function (e) { e.preventDefault(); }, { passive: false });
  // slide in from the side we swiped towards
  (function () {
    var from = null;
    try { from = sessionStorage.getItem('pf_enter'); sessionStorage.removeItem('pf_enter'); } catch (x) {}
    if (!from) return;
    setShift(from === 'right' ? window.innerWidth : -window.innerWidth, 0);
    requestAnimationFrame(function () { requestAnimationFrame(function () { setShift(0, 260); }); });
  })();

  // ------------------------------------------------------- Lively support
  window.livelyPropertyListener = function (name, val) {
    var v = String(val == null ? '' : val).trim();
    if (name === 'topic' && validTopic(v) && v !== topic) { setupEl.hidden = true; setTopic(v); }
    if (name === 'relay' && /^https:\/\//.test(v) && v.replace(/\/+$/, '') !== relayBase) {
      relayBase = v.replace(/\/+$/, ''); store('pf_relay', relayBase); if (topic) connect();
    }
  };
  var paused = false;
  window.livelyWallpaperPlaybackChanged = function (data) {
    try { paused = !!JSON.parse(data).IsPaused; } catch (e) {}
    if (!paused) requestRender();
  };

  // ---------------------------------------------------------- render loop
  var needsRender = true, lastFrame = 0, tmp = new THREE.Vector3();
  function requestRender() { needsRender = true; }
  function animState() {
    var moving = false, pulse = false, dots = false;
    bots.forEach(function (b) {
      var v = b.vis; if (!v) return;
      if (v.root.position.distanceToSquared(v.target) > 0.0004 || Math.abs(angleDiff(v.root.rotation.y, v.targetRy)) > 0.01) moving = true;
      if (v.kind === 'typing' || v.ring.visible) pulse = true;
      else if (v.kind === 'dots') dots = true;
    });
    return { moving: moving, pulse: pulse, dots: dots };
  }
  function angleDiff(a, b) { var d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; }

  function frame(t) {
    requestAnimationFrame(frame);
    if (paused || document.hidden) return;
    var a = animState();
    // ~30 fps walking, ~14 fps typing / attention pulse, ~2 fps when only the idle dots change
    var minDt = a.moving ? 33 : a.pulse ? 70 : a.dots ? 450 : Infinity;
    if (!needsRender && t - lastFrame < minDt) return;
    var dt = Math.min(0.1, (t - lastFrame) / 1000 || 0.016);
    lastFrame = t; needsRender = false;

    bots.forEach(function (b) {
      var v = b.vis; if (!v) return;
      var p = v.root.position, d = tmp.copy(v.target).sub(p);
      var dist = d.length(), speed = 3.2 * dt;
      var walking = dist > 0.02;
      if (walking) {
        if (dist <= speed) p.copy(v.target); else p.add(d.multiplyScalar(speed / dist));
        if (dist > 0.6) v.root.rotation.y += angleDiff(v.root.rotation.y, Math.atan2(v.target.x - p.x, v.target.z - p.z)) * Math.min(1, dt * 10);
      } else {
        v.root.rotation.y += angleDiff(v.root.rotation.y, v.targetRy) * Math.min(1, dt * 8);
      }
      var sitting = v.sit && !walking;
      v.body.position.y += ((sitting ? v.sit : 0) - v.body.position.y) * Math.min(1, dt * 10);
      v.ring.position.x = p.x; v.ring.position.z = p.z;
      var typing = v.kind === 'typing' && !walking;
      v.hands[0].visible = v.hands[1].visible = typing;
      var bs = VIEW.bot || 1; v.body.scale.y = bs;
      if (typing) {                                    // tap-tap on the keyboard
        v.hands[0].position.y = 0.43 + Math.max(0, Math.sin(t / 70)) * 0.05;
        v.hands[1].position.y = 0.43 + Math.max(0, Math.sin(t / 70 + Math.PI)) * 0.05;
        v.body.scale.y = bs * (1 + 0.015 * Math.sin(t / 140));
      }
      if (v.kind === 'dots') {
        v.markMat.map = ICONS.dots[Math.floor(t / 450) % 3];
        v.mark.scale.set(0.62, 0.62, 1);
      } else if (v.mark.visible) {
        var sc = 0.72 * (1 + (v.kind === 'done' ? 0 : 0.12 * Math.sin(t / 180)));
        v.mark.scale.set(sc, sc, 1);
      }
      if (v.ring.visible) {
        v.ringMat.opacity = 0.45 + 0.35 * Math.sin(t / 220);
        v.ring.scale.setScalar(1 + 0.15 * Math.sin(t / 220));
      }
    });
    renderer.render(scene, camera);
    placeBadges();
  }

  function placeBadges() {
    var w = window.innerWidth, h = window.innerHeight, items = [];
    bots.forEach(function (b) {
      var v = b.vis; if (!v) return;
      tmp.copy(v.root.position); tmp.y += v.body.position.y + v.h + (v.mark.visible ? 0.95 : 0.3);
      tmp.project(camera);
      var x = (tmp.x + 1) / 2 * w, y = (1 - tmp.y) / 2 * h;
      var off = tmp.z > 1 || x < -100 || x > w + 100 || y < -50 || y > h + 100;
      v.el.style.display = off ? 'none' : '';
      if (off) return;
      var bw = v.el.offsetWidth || 100, bh = v.el.offsetHeight || 34;
      x = Math.min(w - bw / 2 - 4, Math.max(bw / 2 + 4, x));
      items.push({ v: v, x: x, y: y, w: bw, h: bh });
    });
    // keep badges from covering each other: lowest first, push later ones up
    items.sort(function (a, b) { return b.y - a.y; });
    var placed = [];
    items.forEach(function (it) {
      for (var guard = 0; guard < 12; guard++) {
        var hit = null;
        for (var i = 0; i < placed.length; i++) {
          var p = placed[i];
          if (Math.abs(p.x - it.x) < (p.w + it.w) / 2 + 2 && Math.abs(p.y - it.y) < (p.h + it.h) / 2 + 2) { hit = p; break; }
        }
        if (!hit) break;
        it.y = hit.y - hit.h - 3;
      }
      placed.push(it);
      it.v.el.style.transform = 'translate(' + Math.round(it.x) + 'px,' + Math.round(it.y) + 'px) translate(-50%,-100%)';
    });
  }

  // ------------------------------------------------ baked background (Blender)
  // img/office.webp is rendered by blender/build_office.py with the same ortho camera.
  // When it loads, furniture becomes invisible depth-only occluders; bots, laptop
  // screens and the status board are still drawn live on top of the picture.
  var VIEW_SCALE = VIEW.scale, VIEW_TARGET = new THREE.Vector3(VIEW.target[0], VIEW.target[1], VIEW.target[2]);
  var bgImg = document.getElementById('bg'), baked = false, _bg = new THREE.Vector3();
  function positionBg() {
    if (!bgImg || !baked || !document.body.classList.contains('baked')) return;
    var w = window.innerWidth, h = window.innerHeight;
    var ppu = h / (camera.top - camera.bottom);
    _bg.copy(VIEW_TARGET).project(camera);
    var size = VIEW_SCALE * ppu, cx = (_bg.x + 1) / 2 * w, cy = (1 - _bg.y) / 2 * h;
    bgImg.style.width = size + 'px'; bgImg.style.height = size + 'px';
    bgImg.style.transform = 'translate(' + (cx - size / 2).toFixed(1) + 'px,' + (cy - size / 2).toFixed(1) + 'px)';
  }
  function enableBaked() {
    if (baked || params.get('raw') === '1') return;
    baked = true;
    var keep = new Set([board]); SLOTS.forEach(function (sl) { keep.add(sl.screen); keep.add(sl.glow); });
    // depth-only: blend factors keep the pixel underneath (colorWrite:false is unreliable on some GPUs)
    var occ = new THREE.MeshBasicMaterial({
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.ZeroFactor, blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
    var drop = [];
    STATIC.forEach(function (obj) {
      obj.traverse(function (o) {
        if (!o.isMesh || keep.has(o)) return;
        if (o === floor) { o.material = new THREE.ShadowMaterial({ opacity: 0.2 }); o.receiveShadow = true; o.castShadow = false; o.renderOrder = 1; return; }
        if (o === ground) { o.renderOrder = 1.5; return; }   // soft room shadow, hidden behind the slab
        if (o.material.transparent) { drop.push(o); return; }
        o.material = occ; o.castShadow = false; o.receiveShadow = false; o.renderOrder = 1;
      });
    });
    drop.forEach(function (o) { o.parent.remove(o); });
    cam.az = DEFAULT_CAM.az; cam.pol = DEFAULT_CAM.pol;
    updateCamera();
    // over http(s) draw the picture inside WebGL (one opaque layer); file:// (Lively local) uses the <img>
    if (/^https?:$/.test(location.protocol)) {
      var tex = new THREE.Texture(bgImg);
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.needsUpdate = true;
      var plane = new THREE.Mesh(new THREE.PlaneGeometry(VIEW_SCALE, VIEW_SCALE),
        new THREE.MeshBasicMaterial({ map: tex, depthTest: false, depthWrite: false,
          // stays in the opaque pass (drawn first), but still alpha-blends the transparent edges
          blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
          blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor }));
      var dir = new THREE.Vector3().subVectors(camera.position, cam.target.clone().add(cam.pan)).normalize();
      plane.position.copy(VIEW_TARGET).addScaledVector(dir, -50);
      plane.quaternion.copy(camera.quaternion);
      plane.renderOrder = -1;
      scene.add(plane);
    } else {
      document.body.classList.add('baked');
    }
    positionBg(); refreshAll();
  }
  if (bgImg) {
    if (bgImg.complete && bgImg.naturalWidth) enableBaked();
    else bgImg.addEventListener('load', enableBaked);
  }

  if (params.get('debug') === '1') window.__pf = { scene: scene, renderer: renderer, camera: camera, THREE: THREE };

  // ------------------------------------------------------------------ boot
  resize();
  if (topic && topic !== 'demo') restoreAgents();
  connect();
  loadTasks();
  requestAnimationFrame(frame);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(function () { drawBoard(); requestRender(); });
  setInterval(function () { drawBoard(); requestRender(); }, 60 * 1000);   // board clock

  // self-update: Lively never reloads the page by itself, so check for a new version
  // every 10 minutes and reload when the published version changes
  var APP_VERSION = '18';
  function checkVersion() {
    if (!/^https?:$/.test(location.protocol)) return;
    fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; })
      .then(function (j) {
        if (!j || !j.v || String(j.v) === APP_VERSION) return;
        var key = 'pf_reload_' + j.v, n = parseInt(store(key) || '0', 10);
        if (n >= 3) return;                       // never loop if a stale copy keeps coming back
        store(key, String(n + 1)); location.reload();
      }).catch(function () {});
  }
  setInterval(checkVersion, 10 * 60 * 1000);
  setTimeout(checkVersion, 15000);

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(function () {});
  }
})();
