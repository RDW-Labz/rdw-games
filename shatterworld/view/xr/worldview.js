// ---- world-scale VR view modes (first / third person) ------------------------------------------------------
// The shipped VR layer is a tabletop diorama (view 'table'). These two modes put the headset at human scale:
//   first  - eye 1.6 m (1.2 m seated) over the hero; the headset owns look direction.
//   third  - eye 3.0 m behind and 1.2 m above the hero, looking at the hero; head yaw orbits the boom.
// They share the existing session, controllers, quality tiers and world-space panels; nothing flat changes.
const XRV = {
  sim: false, baseYaw: 0, head: { yaw: 0, pitch: 0, height: 1.6 }, tmp: { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), yaw: 0 },
  srcs: [
    { handedness: 'left', gamepad: { axes: [0, 0, 0, 0], buttons: [{ pressed: false, value: 0 }, { pressed: false, value: 0 }, { pressed: false, value: 0 }, { pressed: false, value: 0 }, { pressed: false, value: 0 }, { pressed: false, value: 0 }] } },
    { handedness: 'right', gamepad: { axes: [0, 0, 0, 0], buttons: [{ pressed: false, value: 0 }, { pressed: false, value: 0 }, { pressed: false, value: 0 }, { pressed: false, value: 0 }, { pressed: false, value: 0 }, { pressed: false, value: 0 }] } },
  ],
  gripT: 0, gripDone: false, tp: null, tpTarget: null, tpArmed: false, vig: null, vigT: 0, moved: 0,
};
const _xq1 = new THREE.Quaternion(), _xq2 = new THREE.Quaternion(), _xv1 = new THREE.Vector3(), _xv2 = new THREE.Vector3(), _xm4 = new THREE.Matrix4();
const _hpos = new THREE.Vector3(), _hquat = new THREE.Quaternion();

function xrvHeadYaw(q) { _xv1.set(0, 0, -1).applyQuaternion(q); return Math.atan2(_xv1.x, _xv1.z); }

function xrvHeadPose() {
  if (XRV.sim) {
    _hquat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, XRV.head.yaw * PI / 180);
    if (XRV.head.pitch) _hquat.multiply(_xq2.setFromAxisAngle(new THREE.Vector3(1, 0, 0), XRV.head.pitch * PI / 180));
    _hpos.set(0, XRV.head.height, 0);
    return { pos: _hpos, quat: _hquat };
  }
  const xc = renderer.xr.getCamera(), cs = xc && xc.cameras;
  if (!cs || !cs.length) return null;
  // per-view transform is head-local in the reference space (three keeps it out of the parent transform)
  return { pos: cs[0].position, quat: cs[0].quaternion };
}

function xrvViewTransform(mode, head, baseYaw, seated, out) {
  const headYaw = xrvHeadYaw(head.quat);
  const viewYaw = baseYaw + headYaw;
  const qRig = out.quat, pRig = out.pos;
  if (mode === 'third') {
    const ex = P.x - Math.sin(viewYaw) * 3.0, ey = P.y + 1.2, ez = P.z - Math.cos(viewYaw) * 3.0;
    _xm4.lookAt(_xv1.set(ex, ey, ez), _xv2.set(P.x, P.y + 1.2, P.z), THREE.Object3D.DEFAULT_UP);
    const qd = _xq1.setFromRotationMatrix(_xm4);
    qRig.copy(qd).multiply(_xq2.copy(head.quat).invert()).normalize();
    pRig.set(ex, ey, ez).sub(_xv2.copy(head.pos).applyQuaternion(qRig));
  } else {
    qRig.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, baseYaw);
    pRig.set(P.x, P.y + (seated ? 1.2 : 1.6), P.z).sub(_xv2.copy(head.pos).applyQuaternion(qRig));
  }
  out.yaw = viewYaw;
  return out;
}

function xrvApplyWorldRig(dt, rdt) {
  const h = xrvHeadPose(); if (!h) return false;
  const t = xrvViewTransform(vrCfg.view, h, XRV.baseYaw, vrCfg.seated, XRV.tmp);
  rig.position.copy(t.pos); rig.quaternion.copy(t.quat); rig.scale.set(1, 1, 1);
  if (XRV.sim) { camera.position.copy(h.pos); camera.quaternion.copy(h.quat); } // the pose the headset would inject
  VR.S = 1; hero.visible = vrCfg.view !== 'first'; VR.hq = h.quat; VR.hpx = h.pos.x; VR.hpy = h.pos.y; VR.hpz = h.pos.z;
  CAM.yaw = t.yaw;
  const f = _xv1.set(0, 0, -1).applyQuaternion(h.quat); VR.fy = f.y;
  const l = Math.hypot(f.x, f.z); if (l > 1e-4) { VR.gx = f.x / l; VR.gz = f.z / l; }
  CP.copy(rig.position).add(_xv2.copy(h.pos).applyQuaternion(rig.quaternion));
  scene.fog.density = ATM.fogD;                       // real metres: the flat haze, not the diorama's 0.30
  ptMat.uniforms.uWS.value = 1; moteMat.uniforms.uWS.value = 1;
  vrRing.visible = false; VR.lift = 0;
  // comfort vignette: only while the stick is moving, only in these modes
  const spd = Math.hypot(VRIN.x, VRIN.z) > 0.02 ? 1 : 0;
  const want = vrCfg.vignette && spd ? 0.5 : 0;
  XRV.vigT += (want - XRV.vigT) * Math.min(1, rdt * 6);
  if (XRV.vig) {
    XRV.vig.material.opacity = XRV.vigT; XRV.vig.visible = XRV.vigT > 0.01;
    // head-locked in rig space (a camera child would not follow the headset pose in a real session)
    XRV.vig.position.copy(h.pos); XRV.vig.quaternion.copy(h.quat); XRV.vig.translateZ(-0.2);
  }
  return true;
}

function xrvBuildVignette() {
  if (XRV.vig) return;
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const c = cv.getContext('2d'), g = c.createRadialGradient(128, 128, 42, 128, 128, 128);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.62, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.9)');
  c.fillStyle = g; c.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  XRV.vig = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
  XRV.vig.position.set(0, 0, -0.2); XRV.vig.renderOrder = 3000; XRV.vig.frustumCulled = false; XRV.vig.visible = false;
  rig.add(XRV.vig);
}

function xrvRecentre() {
  const h = xrvHeadPose(); if (!h) return;
  XRV.baseYaw = P.yaw - xrvHeadYaw(h.quat);
  VR.fade = 1; toast('View recentred');
}

function xrvToggleView(force) {
  const order = ['first', 'third', 'table'];
  vrCfg.view = force || order[(order.indexOf(vrCfg.view) + 1) % order.length];
  if (vrCfg.view !== 'table') { const h = xrvHeadPose(); XRV.baseYaw = P.yaw - (h ? xrvHeadYaw(h.quat) : 0); }
  else { VR.S = VRT.scales[vrCfg.size]; VR.needAnchor = true; VR.snapFollow = true; }
  vrSaveCfg(); vrRing.visible = vrCfg.view === 'table'; UI.dirtyMain = true;
  toast('View: ' + (vrCfg.view === 'table' ? 'table' : vrCfg.view + ' person'));
  vrHaptic(0, 0.3, 24);
  return vrCfg.view;
}

function xrvAimTeleport(src) {
  if (!src) return;
  const ray = xrvRay(src);
  let hit = null;
  for (let d = 0.5; d <= 14; d += 0.25) {
    _xv1.copy(ray.o).addScaledVector(ray.d, d);
    const gy = floorAt(_xv1.x, _xv1.z, _xv1.y + 2);
    if (gy > -1e8 && _xv1.y <= gy + 0.1) { hit = [_xv1.x, gy, _xv1.z]; break; }
  }
  if (!XRV.tp) {
    XRV.tp = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.32, 26).rotateX(-PI / 2), new THREE.MeshBasicMaterial({ color: 0x9ff0e4, transparent: true, opacity: 0.85, depthTest: false, toneMapped: false }));
    XRV.tp.renderOrder = 2000; scene.add(XRV.tp);
  }
  XRV.tp.visible = !!hit; XRV.tpTarget = hit;
  if (hit) XRV.tp.position.set(hit[0], hit[1] + 0.02, hit[2]);
}

function xrvRay(src) {
  const o = _xv1.set(0, 0, 0), d = _xv2.set(0, 0, -1);
  const i = src.handedness === 'left' ? 0 : 1;
  const c = vrCtrl[i];
  if (c && c.userData.hasSrc) { c.updateMatrixWorld(true); c.getWorldPosition(o); d.set(0, 0, -1).applyQuaternion(c.getWorldQuaternion(_xq1)).normalize(); }
  else { o.copy(CP); d.set(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(_xq1)).normalize(); }
  return { o, d };
}

function xrvCommitTeleport() {
  if (XRV.tpTarget) { P.x = XRV.tpTarget[0]; P.y = XRV.tpTarget[1]; P.z = XRV.tpTarget[2]; P.vx = P.vz = 0; P.vy = 0; VR.fade = 1; }
  if (XRV.tp) XRV.tp.visible = false;
  XRV.tpTarget = null;
}

// emulated immersive session for the headless proof: same loop, same rig math, no WebXR device
function xrvStartSim() {
  if (VR.presenting) return true;
  XRV.sim = true; VR.supported = true;
  audioInit();
  vrBuild(); xrvBuildVignette();
  VR.S = 1; VR.needAnchor = false; VR.snapFollow = false; VR.first = true; VR.frames = 0; VR.fade = 0;
  VR.prevQ = qName; applyQuality('vr', true);
  vrMergeAll(true); camera.near = VRT.near; camera.far = VRT.far; camera.updateProjectionMatrix();
  VR.presenting = true; VR.session = null;
  XRV.baseYaw = P.yaw - xrvHeadYaw(xrvHeadPose().quat);
  vrRing.visible = vrCfg.view === 'table';
  UI.mode = 'none';
  vrMenuRefresh('VR session running (emulated)');
  return true;
}

function xrvEndSim() {
  if (!VR.presenting) return;
  VR.presenting = false; hero.visible = true; vrReleaseAll(); vrRestore();
  if (XRV.tp) XRV.tp.visible = false;
  if (XRV.vig) XRV.vig.visible = false;
  XRV.sim = false;
}

window.__XRV = {
  start(view) { if (view) vrCfg.view = view; const ok = xrvStartSim(); XRV.baseYaw = P.yaw - xrvHeadYaw(xrvHeadPose().quat); return { ok, mode: vrCfg.view }; },
  exit() { xrvEndSim(); },
  toggleView(v) { return xrvToggleView(v); },
  recentre() { xrvRecentre(); },
  setOpts(o = {}) { Object.assign(vrCfg, o); vrSaveCfg(); UI.dirtyMain = true; return { ...vrCfg }; },
  setHead(o = {}) { if (o.yaw != null) XRV.head.yaw = o.yaw; if (o.pitch != null) XRV.head.pitch = o.pitch; if (o.height != null) XRV.head.height = o.height; },
  setStick(hand, x, y) { const s = XRV.srcs[hand === 'right' ? 1 : 0].gamepad; s.axes[2] = x; s.axes[3] = y; },
  press(hand, i, down = true) { const b = XRV.srcs[hand === 'right' ? 1 : 0].gamepad.buttons[i]; b.pressed = down; b.value = down ? 1 : 0; },
  step(n = 1, dt = 1 / 60, render = true) { for (let i = 0; i < n; i++) { vrPre(dt); frame(dt, render && i === n - 1); } return this.state(); },
  dbg() { return { snap: vrCfg.snap, armed: VR.snapArmed, rax: XI[1].ax, rhas: XI[1].has, b4: XI[0].b4, m0: XI[0].m, yArm: VR.yArm, view: vrCfg.view, presenting: VR.presenting, built: UI.built, srcs: XRV.srcs.map((q) => q.gamepad.axes.slice()), sim: XRV.sim, sess: !!VR.session }; },
  state() {
    camera.updateMatrixWorld(true);
    const p = camera.getWorldPosition(new THREE.Vector3()), q = camera.getWorldQuaternion(new THREE.Quaternion());
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    return {
      presenting: VR.presenting, mode: vrCfg.view, sim: XRV.sim, tier: Q.vr ? qName : null,
      eye: [+p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3)],
      player: [+P.x.toFixed(3), +P.y.toFixed(3), +P.z.toFixed(3)],
      fwd: [+f.x.toFixed(4), +f.y.toFixed(4), +f.z.toFixed(4)],
      horizontal: +Math.hypot(p.x - P.x, p.z - P.z).toFixed(3), above: +(p.y - P.y).toFixed(3),
      camYawDeg: +(CAM.yaw * 180 / PI).toFixed(3), vignette: +XRV.vigT.toFixed(3), turns: VR.turns,
      rigScale: +rig.scale.x.toFixed(3), draw: { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles },
    };
  },
};
