/** Keyboard, mouse, touch and gamepad, folded into one stick, a boost, a brake and a roll. */
import { clamp } from './rng.js';

const STEER = {
  ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0],
  ArrowUp: [0, 1], KeyW: [0, 1], ArrowDown: [0, -1], KeyS: [0, -1],
};
const BOOST = ['ShiftLeft', 'ShiftRight', 'Space'];
const BRAKE = ['KeyF', 'KeyX'];

export function createInput(surface, on) {
  const held = new Set();
  const mouse = { active: false, x: 0, y: 0, moved: 0, down: false };
  const touch = { id: null, x0: 0, y0: 0, x: 0, y: 0, boost: new Set(), brake: new Set(), tap: 0, tapSide: 0 };
  let padBefore = [];

  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code in STEER || BOOST.includes(e.code) || BRAKE.includes(e.code)) {
      // Space and Enter still press whichever button has focus.
      if (on.playing()) e.preventDefault();
      held.add(e.code);
      if (e.code in STEER) { mouse.active = false; mouse.moved = 0; }
    }
    if (e.repeat) return;
    if (e.code === 'KeyQ') on.roll(-1);
    if (e.code === 'KeyE') on.roll(1);
    if (e.code === 'KeyP' || e.code === 'Escape') on.pause();
    if (e.code === 'KeyV' || e.code === 'KeyC') on.view();
    if (e.code === 'KeyM') on.mute();
    if (e.code === 'Enter' && document.activeElement?.tagName !== 'BUTTON') on.go();
  });
  window.addEventListener('keyup', (e) => held.delete(e.code));
  window.addEventListener('blur', () => { held.clear(); mouse.down = false; touch.id = null; touch.boost.clear(); touch.brake.clear(); });
  window.addEventListener('wheel', (e) => { if (on.playing()) on.zoom(Math.sign(e.deltaY)); }, { passive: true });

  const place = (e) => {
    const r = surface.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, r];
  };
  surface.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') {
      if (e.button === 0) mouse.down = true;
      if (e.button === 2) on.roll(mouse.x < 0 ? -1 : 1);
      return;
    }
    surface.setPointerCapture?.(e.pointerId);
    const [u] = place(e);
    const side = u < 0.5 ? -1 : 1;
    const now = performance.now();
    if (now - touch.tap < 280 && side === touch.tapSide) on.roll(side);
    touch.tap = now;
    touch.tapSide = side;
    if (touch.id === null) Object.assign(touch, { id: e.pointerId, x0: e.clientX, y0: e.clientY, x: 0, y: 0 });
    else touch.boost.add(e.pointerId);
  });
  surface.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') {
      mouse.moved += Math.abs(e.movementX) + Math.abs(e.movementY);
      if (mouse.moved > 40) mouse.active = true;
      const [u, v, r] = place(e);
      mouse.x = clamp(((u - 0.5) * r.width) / Math.min(r.width * 0.36, 420), -1, 1);
      mouse.y = clamp(((0.5 - v) * r.height) / (r.height * 0.36), -1, 1);
    } else if (e.pointerId === touch.id) {
      const reach = 64;
      touch.x = clamp((e.clientX - touch.x0) / reach, -1, 1);
      touch.y = clamp((touch.y0 - e.clientY) / reach, -1, 1);
      // The stick follows a finger that wanders past its rim.
      if (Math.abs(e.clientX - touch.x0) > reach) touch.x0 = e.clientX - Math.sign(e.clientX - touch.x0) * reach;
      if (Math.abs(e.clientY - touch.y0) > reach) touch.y0 = e.clientY - Math.sign(e.clientY - touch.y0) * reach;
    }
  });
  const lift = (e) => {
    if (e.pointerType === 'mouse') { mouse.down = false; return; }
    touch.boost.delete(e.pointerId);
    touch.brake.delete(e.pointerId);
    if (e.pointerId === touch.id) Object.assign(touch, { id: null, x: 0, y: 0 });
  };
  window.addEventListener('pointerup', lift);
  window.addEventListener('pointercancel', lift);
  surface.addEventListener('contextmenu', (e) => e.preventDefault());

  /** Wires an on-screen button that boosts or brakes while pressed. */
  const holdButton = (el, what) => {
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); touch[what].add(e.pointerId); });
  };

  const curve = (v) => Math.sign(v) * Math.abs(v) ** 1.35;
  return {
    holdButton,
    reset() { mouse.active = false; mouse.moved = 0; mouse.down = false; },
    read() {
      let x = 0;
      let y = 0;
      for (const k of held) if (STEER[k]) { x += STEER[k][0]; y += STEER[k][1]; }
      let boost = BOOST.some((k) => held.has(k)) || mouse.down || touch.boost.size > 0;
      let brake = BRAKE.some((k) => held.has(k)) || touch.brake.size > 0;
      if (!x && !y && mouse.active) { x = curve(mouse.x); y = curve(mouse.y); }
      if (touch.id !== null) { x = touch.x; y = touch.y; }
      const pad = navigator.getGamepads?.().find?.((g) => g?.connected) ?? null;
      if (pad) {
        const dead = (v) => (Math.abs(v) < 0.14 ? 0 : v);
        const px = dead(pad.axes[0] ?? 0);
        const py = -dead(pad.axes[1] ?? 0);
        if (px || py) { x = px; y = py; }
        const b = pad.buttons.map((v) => v.pressed);
        const hit = (i) => b[i] && !padBefore[i];
        boost ||= Boolean(b[0] || b[7]);
        brake ||= Boolean(b[1] || b[6]);
        if (hit(3)) on.view();
        if (hit(4)) on.roll(-1);
        if (hit(5)) on.roll(1);
        if (hit(9)) on.pause();
        if (hit(0)) on.go();
        padBefore = b;
      }
      return { x: clamp(x, -1, 1), y: clamp(y, -1, 1), boost, brake };
    },
  };
}
