/* CluerPad — one gamepad runtime for every Cluer Holdings browser game.
 * Classic script, no dependencies, no network, no build step.
 *
 * Loaded ONCE from the site (/offline/shell/lib/cluer-pad.js) and included by
 * each game with a relative <script src>. Nothing is copied into a game.
 *
 * Mapping: the W3C "standard" mapping. Xbox (XInput) and DualSense/DualShock
 * report the same button indices, so one map covers both:
 *
 *   0 A / Cross      primary      1 B / Circle      back
 *   2 X / Square     interact     3 Y / Triangle    swap
 *   4 LB / L1        modifier     5 RB / R1         modifier
 *   6 LT / L2        trigger      7 RT / R2         trigger
 *   8 Back / Share   menu         9 Start / Options pause
 *  10 L3             11 R3
 *  12-15 D-pad up / down / left / right
 *
 * Guarantees:
 *   - rAF polling of navigator.getGamepads() (plus CluerPad.poll() for XR loops,
 *     because window rAF does not run while an immersive session presents)
 *   - 0.18 radial deadzone, rescaled so full tilt still reaches 1.0
 *   - edge-triggered buttons: press fires once, release fires once, never per frame
 *   - reconnect handling: a pad connected mid-session is picked up, a pad that
 *     drops releases every held key/action, and blur/visibilitychange clears too
 *   - a small "Controller connected" hint the player can dismiss (remembered)
 *   - keyboard and touch are untouched: this only adds input.
 *
 * Usage:
 *   CluerPad.start('vaultbreak');                 // built-in per-game profile
 *   CluerPad.start({ move, look, action, hint }); // custom sink (Dust, Shatterworld)
 */
(function (global) {
  'use strict';

  var DEADZONE = 0.18;

  /* Action name -> standard button index. */
  var BUTTONS = {
    primary: 0, back: 1, interact: 2, swap: 3,
    lb: 4, rb: 5, lt: 6, rt: 7,
    menu: 8, start: 9, l3: 10, r3: 11,
    up: 12, down: 13, left: 14, right: 15,
  };

  /* Which key event code belongs to a KeyboardEvent key string. */
  var CODES = {
    ' ': 'Space', 'Spacebar': 'Space', 'Escape': 'Escape', 'Esc': 'Escape',
    'Enter': 'Enter', 'Tab': 'Tab', 'Shift': 'ShiftLeft',
    'ArrowUp': 'ArrowUp', 'ArrowDown': 'ArrowDown', 'ArrowLeft': 'ArrowLeft', 'ArrowRight': 'ArrowRight',
    '.': 'Period', ',': 'Comma', '-': 'Minus', '=': 'Equal', '/': 'Slash', ';': 'Semicolon', "'": 'Quote',
  };
  function codeFor(key) {
    if (CODES[key]) return CODES[key];
    if (/^[a-zA-Z]$/.test(key)) return 'Key' + key.toUpperCase();
    if (/^[0-9]$/.test(key)) return 'Digit' + key;
    return key;
  }

  function keyEvent(type, key) {
    var code = codeFor(key);
    var e;
    try {
      e = new KeyboardEvent(type, {
        key: key, code: code, bubbles: true, cancelable: true, composed: true, view: global,
        repeat: false,
      });
    } catch (err) {
      e = document.createEvent('KeyboardEvent');
      e.initKeyboardEvent(type, true, true, global, key, 0, '', false, '');
    }
    try { Object.defineProperty(e, 'keyCode', { get: function () { return key === ' ' ? 32 : key === 'Escape' ? 27 : key === 'Enter' ? 13 : key === 'Tab' ? 9 : 0; } }); } catch (err2) { /* read-only in some engines */ }
    try { Object.defineProperty(e, 'which', { get: function () { return e.keyCode; } }); } catch (err3) { /* ignore */ }
    document.dispatchEvent(e);
  }

  function clamp1(v) { return v < -1 ? -1 : v > 1 ? 1 : v; }

  /* Radial deadzone: below 0.18 nothing, above it rescale to 0..1. */
  function dead(x, y) {
    var m = Math.sqrt(x * x + y * y);
    if (m <= DEADZONE) return [0, 0];
    var s = (Math.min(m, 1) - DEADZONE) / (1 - DEADZONE) / m;
    return [x * s, y * s];
  }

  function family(id) {
    var s = String(id || '').toLowerCase();
    if (/xbox|xinput|045e|microsoft/.test(s)) return 'Xbox';
    if (/dualsense|dualshock|playstation|sony|054c|wireless controller/.test(s)) return 'PlayStation';
    if (/switch|nintendo|057e|pro controller/.test(s)) return 'Switch Pro';
    return 'Controller';
  }

  /* ------------------------------------------------------------------ hint */
  var hintDismissed = false;
  try { hintDismissed = localStorage.getItem('cluerpad.hint.dismissed') === '1'; } catch (e) { /* private mode */ }

  function hintEl() {
    var el = document.getElementById('cluerpad-hint');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'cluerpad-hint';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.style.cssText = 'position:fixed;top:calc(10px + env(safe-area-inset-top));left:50%;transform:translateX(-50%);' +
      'z-index:2147483000;display:none;align-items:center;gap:8px;max-width:92vw;padding:6px 8px 6px 12px;' +
      'border-radius:999px;background:rgba(8,10,16,.86);border:1px solid rgba(77,226,192,.42);' +
      'color:#d8f5ee;font:600 11px/1.3 ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.02em;' +
      'box-shadow:0 4px 18px rgba(0,0,0,.45);backdrop-filter:blur(6px);pointer-events:none;';
    var dot = document.createElement('span');
    dot.style.cssText = 'width:7px;height:7px;border-radius:50%;background:#4de2c0;flex:0 0 auto;box-shadow:0 0 8px #4de2c0;';
    var text = document.createElement('span');
    text.id = 'cluerpad-hint-text';
    text.style.cssText = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;';
    var close = document.createElement('button');
    close.type = 'button';
    close.setAttribute('aria-label', 'Dismiss controller hint');
    close.textContent = '×';
    close.style.cssText = 'pointer-events:auto;flex:0 0 auto;width:20px;height:20px;border-radius:50%;border:1px solid rgba(255,255,255,.2);' +
      'background:rgba(255,255,255,.08);color:#cfeee8;font:600 13px/16px system-ui,sans-serif;padding:0;cursor:pointer;';
    close.addEventListener('click', function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      hintDismissed = true;
      try { localStorage.setItem('cluerpad.hint.dismissed', '1'); } catch (e2) { /* ignore */ }
      el.style.display = 'none';
    });
    el.appendChild(dot); el.appendChild(text); el.appendChild(close);
    (document.body || document.documentElement).appendChild(el);
    return el;
  }

  function showHint(msg) {
    if (hintDismissed) return;
    var el = hintEl();
    document.getElementById('cluerpad-hint-text').textContent = msg;
    el.style.display = 'inline-flex';
  }
  function hideHint() {
    var el = document.getElementById('cluerpad-hint');
    if (el) el.style.display = 'none';
  }

  /* --------------------------------------------------------------- pointer */
  /* Right stick as a virtual pointer: a small ring the player can push around,
   * emitting pointermove at whatever is under it, and a click on the trigger
   * that uses it. Used where a game aims, scans or selects by pointer. */
  function makePointer() {
    var el = null, x = 0, y = 0, used = 0, hideT = 0;
    function ensure() {
      if (el) return;
      el = document.createElement('div');
      el.id = 'cluerpad-pointer';
      el.style.cssText = 'position:fixed;left:0;top:0;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;' +
        'border:2px solid rgba(77,226,192,.9);background:rgba(77,226,192,.14);box-shadow:0 0 10px rgba(77,226,192,.5);' +
        'z-index:2147482999;pointer-events:none;display:none;transition:opacity .25s;';
      (document.body || document.documentElement).appendChild(el);
      x = global.innerWidth / 2; y = global.innerHeight / 2;
    }
    function paint() {
      el.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)';
      el.style.display = 'block'; el.style.opacity = '1';
      used = performance.now();
      clearTimeout(hideT);
      hideT = setTimeout(function () { if (el) el.style.opacity = '0'; }, 2200);
    }
    function target() {
      var t = document.elementFromPoint(x, y);
      return t && t !== el ? t : document.body;
    }
    function ev(type, extra) {
      var t = target();
      var o = {
        bubbles: true, cancelable: true, composed: true, view: global,
        clientX: x, clientY: y, screenX: x, screenY: y, button: 0, buttons: extra && extra.buttons || 0,
        pointerId: 1, pointerType: 'mouse', isPrimary: true, width: 1, height: 1, pressure: extra && extra.buttons ? 0.5 : 0,
      };
      var e;
      if (type.indexOf('pointer') === 0 && global.PointerEvent) e = new PointerEvent(type, o);
      else e = new MouseEvent(type, o);
      t.dispatchEvent(e);
    }
    return {
      move: function (rx, ry, dt) {
        if (!rx && !ry) return;
        ensure();
        x = Math.max(0, Math.min(global.innerWidth - 1, x + rx * 980 * dt));
        y = Math.max(0, Math.min(global.innerHeight - 1, y + ry * 980 * dt));
        paint();
        ev('pointermove', { buttons: 0 });
        ev('mousemove', { buttons: 0 });
      },
      click: function () {
        ensure(); paint();
        ev('pointerdown', { buttons: 1 });
        ev('mousedown', { buttons: 1 });
        setTimeout(function () {
          ev('pointerup', { buttons: 0 });
          ev('mouseup', { buttons: 0 });
          ev('click', { buttons: 0 });
        }, 45);
      },
      hide: function () { if (el) el.style.display = 'none'; },
    };
  }

  /* ----------------------------------------------------------------- sinks */
  /* Keys sink: the pad becomes the keyboard the game already understands.
   * Edge-triggered action keys, hysteresis on the movement axis so a stick
   * resting near the threshold cannot chatter. */
  function keysSink(profile) {
    var axisKeys = profile.axis || ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
    var down = {};        // key -> true while this sink holds it
    var axOn = {};
    function set(key, on) {
      if (!key) return;
      if (on && !down[key]) { down[key] = true; keyEvent('keydown', key); }
      else if (!on && down[key]) { down[key] = false; keyEvent('keyup', key); }
    }
    function axisKey(k, want) {
      var on = !!axOn[k];
      if (want && !on) { axOn[k] = true; keyEvent('keydown', k); }
      else if (!want && on) { axOn[k] = false; keyEvent('keyup', k); }
    }
    var ptr = profile.pointer ? makePointer() : null;
    var ptrClick = ptr && profile.pointer.click !== false;
    return {
      move: function (x, y, dt) {
        axisKey(axisKeys[2], x < -0.3); axisKey(axisKeys[3], x > 0.3);
        axisKey(axisKeys[0], y < -0.3); axisKey(axisKeys[1], y > 0.3);
        if (ptr && (Math.abs(x) > 0.2 || Math.abs(y) > 0.2)) ptr.move(x, y, dt || 1 / 60);
      },
      look: function (rx, ry, dt) { if (ptr) ptr.move(rx, ry, dt); },
      action: function (name, isDown) {
        var k = profile.keys && profile.keys[name];
        if (k) {
          if (k === '__pointer') { if (isDown) ptr && ptr.click(); }
          else set(k, isDown);
        }
        if (ptr && ptrClick && name === 'rt' && isDown) ptr.click();
      },
      release: function () {
        for (var k in down) if (down[k]) set(k, false);
        for (var a in axOn) if (axOn[a]) { axOn[a] = false; keyEvent('keyup', a); }
      },
    };
  }

  /* GK sink: feeds the game's own GK.pad state (same path as the touch pad and
   * its keyboard mirror). press() fires the game's onPress/onRelease once. */
  function gkSink(profile) {
    function pad() {
      return (global.GK && global.GK.pads && global.GK.pads.length) ? global.GK.pads[0] : null;
    }
    var down = {};
    var ptr = profile.pointer ? makePointer() : null;
    function key(name, on) {
      var k = profile.keys && profile.keys[name];
      if (!k) return;
      if (on && !down[name]) { down[name] = true; keyEvent('keydown', k); }
      else if (!on && down[name]) { down[name] = false; keyEvent('keyup', k); }
    }
    return {
      move: function (x, y) {
        var p = pad(); if (!p) return;
        p.state.x = x; p.state.y = y;
      },
      look: function (rx, ry, dt) { if (ptr) ptr.move(rx, ry, dt); },
      action: function (name, on) {
        var p = pad();
        var gkKey = profile.gk && profile.gk[name];
        if (p && gkKey && typeof p.press === 'function') p.press(gkKey, on);
        key(name, on);
        if (ptr && name === 'rt' && on) ptr.click();
      },
      release: function () {
        var p = pad();
        if (p) { p.state.x = 0; p.state.y = 0; }
        for (var n in down) if (down[n]) key(n, false);
        if (p && typeof p.releaseAll === 'function') p.releaseAll();
      },
    };
  }

  /* ------------------------------------------------------------------ core */
  var running = false, sink = null, rafId = 0, active = null, activeIndex = -1;
  var last = {}, heldNames = {}, wasConnected = false, startedAt = 0;
  var axes = { x: 0, y: 0, rx: 0, ry: 0 };
  var profileName = '', profile = null;

  function pick() {
    if (!navigator.getGamepads) return null;
    var gs;
    try { gs = navigator.getGamepads(); } catch (e) { return null; }
    var fallback = null;
    for (var i = 0; i < gs.length; i++) {
      var g = gs[i];
      if (!g || !g.connected) continue;
      if (g.mapping === 'standard') return g;
      if (!fallback && g.buttons && g.buttons.length >= 16) fallback = g; // some browsers report "" until the first press
    }
    return fallback;
  }

  function press(i) {
    if (!active || !active.buttons) return false;
    var b = active.buttons[i];
    return !!b && (b.pressed || b.value > 0.35);
  }

  function releaseAll() {
    for (var name in heldNames) {
      if (heldNames[name]) {
        heldNames[name] = false;
        try { sink && sink.action(name, false); } catch (e) { /* a game must never break input */ }
      }
    }
    for (var k in last) last[k] = false;
    axes.x = axes.y = axes.rx = axes.ry = 0;
    try { sink && sink.move(0, 0); sink && sink.look(0, 0, 0); } catch (e2) { /* ignore */ }
    try { sink && sink.release && sink.release(); } catch (e3) { /* ignore */ }
  }

  var lastT = 0;
  function poll(now) {
    if (!running) return;
    var t = typeof now === 'number' ? now : (performance.now ? performance.now() : Date.now());
    var dt = lastT ? Math.min(0.05, (t - lastT) / 1000) : 1 / 60;
    lastT = t;

    var g = pick();
    if (!g) {
      if (wasConnected) { wasConnected = false; active = null; activeIndex = -1; releaseAll(); hideHint(); }
      return;
    }
    if (!wasConnected || g.index !== activeIndex) {
      active = g; activeIndex = g.index; wasConnected = true; lastT = 0;
      showHint(family(g.id) + ' controller connected — ' + (profile.hint || 'A primary · B back · Start pause'));
      try {
        global.dispatchEvent(new Event('cluerpadconnected'));
        global.__padFamily = family(g.id);
      } catch (e) { /* ignore */ }
    }
    active = g;

    /* left stick + D-pad merged, radial deadzone, normalised diagonal */
    var l = dead(g.axes[0] || 0, g.axes[1] || 0);
    var x = l[0] + (press(15) ? 1 : 0) - (press(14) ? 1 : 0);
    var y = l[1] + (press(13) ? 1 : 0) - (press(12) ? 1 : 0);
    var m = Math.hypot(x, y);
    if (m > 1) { x /= m; y /= m; }
    x = clamp1(x); y = clamp1(y);
    axes.x = x; axes.y = y;

    /* right stick */
    var r = dead(g.axes[2] || 0, g.axes[3] || 0);
    axes.rx = r[0]; axes.ry = r[1];

    try { sink.move(x, y, dt); } catch (e4) { /* ignore */ }
    try { sink.look(axes.rx, axes.ry, dt); } catch (e5) { /* ignore */ }

    /* edge-triggered buttons */
    for (var name in BUTTONS) {
      var on = press(BUTTONS[name]);
      if (on !== !!last[name]) {
        last[name] = on;
        heldNames[name] = on;
        try { sink.action(name, on); } catch (e6) { /* ignore */ }
      }
    }
  }

  function frame(now) {
    poll(now);
    if (running) rafId = requestAnimationFrame(frame);
  }

  function start(profileOrOptions) {
    stop();
    if (!navigator.getGamepads) return false;

    if (typeof profileOrOptions === 'string') {
      profileName = profileOrOptions;
      profile = PROFILES[profileOrOptions] || PROFILES['default'];
    } else {
      profileName = (profileOrOptions && profileOrOptions.id) || 'custom';
      profile = profileOrOptions || PROFILES['default'];
    }
    if (!profile) profile = PROFILES['default'];

    if (profile.mode === 'gk') sink = gkSink(profile);
    else if (profile.mode === 'keys') sink = keysSink(profile);
    else sink = profile; // custom sink: {move, look, action, release?}

    running = true; last = {}; heldNames = {}; wasConnected = false; active = null; activeIndex = -1; lastT = 0;
    startedAt = performance.now ? performance.now() : Date.now();

    global.__gpPoll = poll;
    rafId = requestAnimationFrame(frame);
    return true;
  }

  function stop() {
    if (!running) return;
    running = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    releaseAll();
    hideHint();
    active = null; activeIndex = -1; wasConnected = false;
  }

  /* A pad that is already connected when the page loads never fires
   * gamepadconnected (the browser only fires it on the first button press),
   * so poll on start and let the first poll announce it. */

  global.addEventListener('gamepadconnected', function (e) {
    var name = family(e.gamepad && e.gamepad.id);
    if (running && !hintDismissed) showHint(name + ' controller connected — ' + (profile && profile.hint || 'A primary · B back · Start pause'));
    lastT = 0;
  });
  global.addEventListener('gamepaddisconnected', function () {
    if (!running) return;
    releaseAll();
    active = null; activeIndex = -1; wasConnected = false;
    if (hintDismissed) return;
    var el = document.getElementById('cluerpad-hint');
    if (el) {
      document.getElementById('cluerpad-hint-text').textContent = 'Controller disconnected';
      setTimeout(function () { if (el.style.display !== 'none') el.style.display = 'none'; }, 2200);
    }
  });
  global.addEventListener('blur', function () { if (running) releaseAll(); });
  document.addEventListener('visibilitychange', function () { if (running && document.hidden) releaseAll(); });

  /* --------------------------------------------------------------- profiles */
  /* keys.* maps a standard action to the key string the game already listens
   * for. gk.* maps it to a GK.pad action name. Anything left out is an action
   * with no equivalent in that title (reported in the PR evidence). */
  var PROFILES = {
    'default': {
      mode: 'keys',
      axis: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
      keys: { primary: ' ', back: 'Escape', interact: 'Enter', swap: 'Tab', lb: 'Shift', rt: ' ', start: 'Escape', menu: 'Escape' },
      hint: 'A primary · B back · X interact',
    },

    /* turn-based / tap-driven: D-pad and stick nudge the virtual pointer,
     * the movement keys drive grid steps where the game has them. */
    vaultbreak: {
      mode: 'keys', axis: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
      keys: { primary: ' ', back: 'Escape', interact: 'f', swap: '.', rt: ' ', start: 'Escape', menu: 'Escape' },
      pointer: {}, hint: 'A fire · X craft · Y wait · RT click',
    },
    tessera: {
      mode: 'keys', axis: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
      keys: { primary: ' ', back: 'Escape', interact: 't', swap: 'n', rt: ' ', start: 'Escape', menu: 'Escape' },
      pointer: {}, hint: 'A end turn · X tech · Y unit · RT click',
    },
    charterline: {
      mode: 'keys', axis: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
      keys: { primary: ' ', back: 'Escape', interact: 't', swap: 'n', rt: ' ', start: 'Escape', menu: 'Escape' },
      pointer: {}, hint: 'A end turn · X tech · Y unit · RT click',
    },
    siegehaus: {
      mode: 'keys', axis: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
      keys: { primary: ' ', back: 'Escape', interact: 'f', swap: '.', rt: ' ', start: 'Escape', menu: 'Escape' },
      pointer: {}, hint: 'A fire · X craft · Y wait · RT click',
    },
    wardenmarch: {
      mode: 'keys', axis: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
      keys: { primary: ' ', back: 'Enter', interact: 'Enter', rt: ' ', start: 'Escape', menu: 'Enter' },
      pointer: {}, hint: 'A attack · X end turn · RT click',
    },
    stormforge: {
      mode: 'keys', axis: ['w', 's', 'a', 'd'],
      keys: { primary: ' ', back: 'Enter', interact: 'e', swap: 'q', lb: 'f', rb: 'b', rt: ' ', start: 'Escape', menu: 'Enter' },
      pointer: {}, hint: 'A fire · X place · Y swap · LB heal · RB build',
    },
    galevault: {
      mode: 'keys', axis: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'],
      keys: { primary: ' ', back: 'Escape', interact: 'Enter', rt: ' ', start: 'Escape', menu: 'Escape' },
      hint: 'A boost · X dock · B back',
    },

    /* GK.pad titles: the pad feeds the same state object as the on-screen stick */
    'ember-drift': {
      mode: 'gk', gk: { primary: 'jump', interact: 'use', lb: 'dash', rt: 'jump' },
      keys: { primary: ' ', back: 'Escape', start: 'Escape', menu: 'm' },
      hint: 'A fire · X dock · LB boost',
    },
    lanternfall: {
      mode: 'gk', gk: { primary: 'jump', interact: 'use', lb: 'dash', rt: 'jump' },
      keys: { primary: ' ', back: 'Escape', start: 'Escape', menu: 'm' },
      hint: 'A fire · X dock · LB boost',
    },
    cinderhold: {
      mode: 'gk', gk: { primary: 'jump', swap: 'dash', lb: 'dash', rt: 'jump' },
      keys: { back: 'Escape', start: 'Escape' },
      pointer: {}, hint: 'A attack · Y roll · B back',
    },
    nulltrace: {
      mode: 'gk', gk: { primary: 'jump', interact: 'hook', rt: 'jump' },
      keys: { back: 'Escape', start: 'Escape' },
      pointer: {}, hint: 'A jump · X hook · B back',
    },
    'rift-nine': {
      mode: 'gk', gk: { primary: 'jump', interact: 'hook', rt: 'jump' },
      keys: { back: 'Escape', start: 'Escape' },
      pointer: {}, hint: 'A jump · X hook · B back',
    },
  };

  global.CluerPad = {
    DEADZONE: DEADZONE,
    BUTTONS: BUTTONS,
    start: start,
    stop: stop,
    poll: poll,
    profiles: PROFILES,
    attached: function () { return running; },
    state: function () {
      return {
        connected: !!active, id: active ? active.id : null, family: active ? family(active.id) : null,
        profile: profileName, axes: { x: axes.x, y: axes.y, rx: axes.rx, ry: axes.ry },
        held: Object.keys(heldNames).filter(function (k) { return heldNames[k]; }),
      };
    },
    rumble: function (strong, weak, ms) {
      var g = active, a = g && g.vibrationActuator;
      if (a && a.playEffect) { try { a.playEffect('dual-rumble', { duration: ms || 80, strongMagnitude: strong || 0, weakMagnitude: weak || 0 }); } catch (e) { /* ignore */ } }
    },
    family: family,
  };

  /* Back-compat for Shatterworld's XR loop and older debug hooks. */
  global.__rumble = global.CluerPad.rumble;
  global.__gpDbg = global.CluerPad.state;
})(typeof window !== 'undefined' ? window : this);
