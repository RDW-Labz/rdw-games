// <gamepad-shim>
// Shatterworld's adapter to the ONE shared pad runtime (offline/shell/lib/cluer-pad.js,
// served once from the collection site). Standard mapping only: Xbox and DualSense
// report the same indices, so one map covers both.
//
//   left stick + D-pad -> w/a/s/d (same keys as the keyboard and the phone stick)
//   A / Cross          -> jump, and confirm on the title / retry screens
//   B / Circle         -> back (escape: closes a panel, pauses, backs out)
//   X / Square         -> use / talk (e)
//   Y / Triangle       -> camera (j)
//   LB / L1            -> sprint (shift)
//   RB / R1 (hold)     -> modifier: A/B/X/Y cast skill slots 1-4
//   LT / L2            -> rewind / place        RT / R2 -> punch / dive (fire)
//   L3                 -> crouch / pound (z)    Start -> pause / resume
//   Back / Share       -> menu (escape)
//   right stick        -> camera look (padLook), the title's aim / scan axis
//
// If the shared file cannot load (for example a standalone bundle opened from file://)
// this does nothing at all: keyboard, mouse and the phone pad keep working unchanged.
(function () {
  var P = window.CluerPad;
  if (!P) { try { console.warn('[shatterworld] cluer-pad.js not loaded; controller support off'); } catch (e) {} return; }
  if (typeof keys === 'undefined') return;

  var held = {}, rb = false, lookOn = false;

  function key(k, on) {
    if (on) { if (!held[k]) { held[k] = 1; keys.add(k); } }
    else if (held[k]) { held[k] = 0; keys.delete(k); }
  }
  function shown(el) {
    if (!el) return false;
    var s = getComputedStyle(el);
    return s.display !== 'none' && s.visibility !== 'hidden' && +s.opacity > 0.01 && el.getClientRects().length > 0;
  }
  function click(id) {
    var el = document.getElementById(id);
    if (shown(el)) { el.click(); return true; }
    return false;
  }
  function releaseAll() {
    for (var k in held) if (held[k]) key(k, false);
    rb = false;
    if (lookOn) { lookOn = false; if (typeof padLook === 'function') padLook(0, 0); }
    if (typeof padFire === 'function') padFire(false);
    if (typeof padPlace === 'function') padPlace(false);
  }

  P.start({
    id: 'shatterworld',
    hint: 'A jump · X use · RT punch · LT rewind',

    move: function (x, y) {
      key('a', x < -0.35); key('d', x > 0.35);
      key('w', y < -0.35); key('s', y > 0.35);
    },

    look: function (rx, ry) {
      if (rx || ry) { lookOn = true; if (typeof padLook === 'function') padLook(rx, ry); }
      else if (lookOn) { lookOn = false; if (typeof padLook === 'function') padLook(0, 0); }
    },

    action: function (name, on) {
      if (name === 'rb') {
        rb = on;
        if (!on) for (var i = 1; i <= 4; i++) key(String(i), false);
        return;
      }
      if (rb && on && /^(primary|back|interact|swap)$/.test(name)) {
        var slot = { primary: '1', back: '2', interact: '3', swap: '4' }[name];
        key(slot, true);
        setTimeout(function () { key(slot, false); }, 90);
        return;
      }
      switch (name) {
        case 'primary':
          if (on && (click('cta') || click('cta2'))) return;
          key(' ', on);
          break;
        case 'back': key('escape', on); break;
        case 'interact': key('e', on); break;
        case 'swap': key('j', on); break;
        case 'lb': key('shift', on); break;
        case 'l3': key('z', on); break;
        case 'lt': if (typeof padPlace === 'function') padPlace(on); break;
        case 'rt':
          if (typeof padFire === 'function') padFire(on);
          if (on) P.rumble(0, 0.25, 45);
          break;
        case 'start': if (on && typeof padMenu === 'function') padMenu(); break;
        case 'menu': key('escape', on); break;
      }
    },

    release: releaseAll,
  });
})();
// </gamepad-shim>
