import * as THREE from 'three';
import '@fontsource/michroma/latin-400.css';
import '@fontsource/saira-semi-condensed/latin-500.css';
import '@fontsource/saira-semi-condensed/latin-600.css';
import '@fontsource/saira-semi-condensed/latin-700.css';
import './style.css';
import { shared, SUN } from './env.js';
import { bakeFacades } from './facade.js';
import { createSky } from './sky.js';
import { createSignAtlas } from './signs.js';
import { loadAds } from './ads.js';
import { createCity } from './city.js';
import { createTopo } from './topo.js';
import { createVehicles } from './vehicles.js';
import { createShip } from './ship.js';
import { createEffects } from './effects.js';
import { createPost } from './post.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createHud, VIEWS } from './hud.js';
import { City, PERIOD } from './plan.js';
import { Run, cruise } from './rules.js';
import { SPEED } from './flight.js';
import { vehiclesNear } from './traffic.js';
import { clamp, damp, lerp, smoothstep } from './rng.js';

const params = new URLSearchParams(location.search);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;
/** One city, the same for everyone, unless the address asks for another. */
const SEED = params.has('seed') ? Number(params.get('seed')) | 0 : 1982;
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

async function boot() {
  const canvas = document.getElementById('view');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  } catch {
    document.getElementById('failed').hidden = false;
    return;
  }
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // the grade pass writes display values itself
  renderer.info.autoReset = false;

  // Signs are lettered with the page's own font, so wait for it, but not for long.
  await Promise.race([
    Promise.all([document.fonts.load('700 66px "Saira Semi Condensed"'), document.fonts.load('66px Signs', '酒')]).catch(() => {}),
    new Promise((r) => setTimeout(r, 1500)),
  ]);

  // What the machine can carry. Pixels go first (see tune), then how far the city is built.
  const TIERS = [{ reach: 6400, edge: 6400 }, { reach: 4400, edge: 4500 }, { reach: 2900, edge: 3000 }];
  let tier = 0;
  if (!params.has('manual')) {
    const gl = renderer.getContext();
    const name = String(gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER));
    if (/swiftshader|llvmpipe|basic render/i.test(name)) tier = 2;
    else if (coarse || (/intel/i.test(name) && !/arc/i.test(name)) || /mali|adreno|powervr/i.test(name)) tier = 1;
  }

  // Let the title paint before the heavy lifting starts.
  await new Promise((r) => setTimeout(r, 60));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 1.5, 9600);
  const post = createPost(renderer, tier ? 2 : 4);
  const panels = bakeFacades(renderer, coarse ? 512 : 1024);
  shared.uShape.value = panels.shape;
  shared.uStuff.value = panels.stuff;
  const sky = createSky(renderer);
  const atlas = { ...createSignAtlas(), ads: await loadAds(coarse) };
  const city = createCity(atlas);
  const setTier = (n) => { tier = clamp(n, 0, TIERS.length - 1); city.reach = TIERS[tier].reach; };
  setTier(tier);
  shared.uEdge.value = TIERS[tier].edge;
  const topo = createTopo(renderer, scene);
  const vehicles = createVehicles(city.mats.screen, atlas, { light: tier > 0 });
  const ship = createShip();
  const fx = createEffects();
  scene.environment = sky.environment;
  scene.environmentIntensity = 0.62;

  // Only the ship uses real lights; the city carries its lighting in its shaders.
  const rim = new THREE.DirectionalLight('#ffb673', 3.4);
  rim.position.copy(SUN).multiplyScalar(100).add(new THREE.Vector3(0, 20, 0));
  const fill = new THREE.DirectionalLight('#ffe6c4', 1.25);
  fill.position.set(-40, 70, 60);
  const wash = new THREE.PointLight('#ff3a20', 0, 60, 1.6);
  scene.add(sky.group, city.group, vehicles.group, ship.group, fx.group, rim, rim.target, fill, fill.target, wash);

  const fly = document.getElementById('fly');
  const hud = createHud();
  const audio = createAudio();
  vehicles.onFirework = audio.firework;
  const plan = new City(SEED);
  city.use(plan);

  let state = 'title';
  let run = null;
  let clock = 0;
  let slow = 0;
  let shake = 0;
  let hurt = 0;
  let fade = 0;
  let fadeTo = 1;
  let afterFade = null;
  let wreck = null;
  let struck = { x: 0, y: 1, z: 0 };
  let boostEase = 0;
  let sparkGap = 0;
  let shift = 0;
  let sunny = 1;
  let siren = { near: 0, shift: 1, d: 400 };
  let sinceTopo = 9;
  let drawnCity = -1;
  let tick = 0;
  const origin = city.origin;

  // The camera: which view, how far through the change to it, and what each one remembers.
  let view = 0;
  let lastView = 0;
  let turnover = 1;
  let shot = 0;
  let shotLeft = 11;
  const cam = { yaw: 0, pitch: 0, roll: 0, pull: 1, ayaw: 0, tilt: 1.1, wantTilt: 1.1, zoom: 165, far: 165 };
  const eyes = VIEWS.map(() => ({ at: new THREE.Vector3(), look: new THREE.Vector3(), roll: 0, fov: 58 }));
  const [fwd, up, right] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const eye = new THREE.Vector3();
  const look = new THREE.Vector3();
  const velocity = new THREE.Vector3();
  const spot = new THREE.Vector3();
  const side = {};
  const sightline = { x: NaN, z: NaN, list: [] };

  /** True position to drawing position. */
  const here = (p, out = new THREE.Vector3()) => out.set(p.x - origin.x, p.y, p.z - origin.z);

  const onEvent = (type, data) => {
    if (state !== 'play') return;
    const f = run.flight;
    if (type === 'near') {
      hud.call(`Close +${data.pay}`, 'near');
      audio.near();
    } else if (type === 'pickup') {
      hud.call('Package aboard', 'near');
      fx.sparks.burst(here(f), 26, { color: [3, 1.6, 0.4], speed: 26, size: 1.4, life: 0.7, drift: [f.vx, f.vy, f.vz] });
      audio.cell(3);
    } else if (type === 'deliver') {
      hud.call(`Delivered +${data.pay}`, 'repair');
      fx.sparks.burst(here(f), 60, { color: [0.4, 2.6, 2.3], speed: 34, size: 1.7, life: 1, drift: [f.vx, f.vy, f.vz] });
      audio.repair();
    } else if (type === 'late') {
      if (!data.crash) hud.call('Too late', 'hit');
    } else if (type === 'mended') {
      hud.call('Hull patched', 'repair');
      audio.repair();
    } else if (type === 'scrape') {
      shake = Math.max(shake, 0.25);
      if (sparkGap <= 0) {
        sparkGap = 0.03;
        spot.set(data.px - origin.x, data.py, data.pz - origin.z);
        fx.sparks.burst(spot, 4, { speed: 16, size: 0.7, life: 0.5, drift: [f.vx * 0.5 + data.x * 12, f.vy * 0.5 + 6, f.vz * 0.5 + data.z * 12] });
      }
    } else if (type === 'hit') {
      struck = data.at;
      shake = 1;
      hurt = 1;
      slow = 0.32;
      spot.set(data.at.px - origin.x, data.at.py, data.at.pz - origin.z);
      fx.sparks.burst(spot, 60, { speed: 42, size: 1.5, life: 0.9, drift: [f.vx * 0.4 + data.at.x * 20, 10, f.vz * 0.4 + data.at.z * 20] });
      audio.hit(data.hull <= 0);
      if (data.hull === 1) hud.call('Last plate', 'hit');
    } else if (type === 'dead') {
      // Knocked back off whatever it was, while the camera stays put and watches.
      const f = run.flight;
      const into = Math.min(0, f.vx * struck.x + f.vy * struck.y + f.vz * struck.z);
      f.vx -= struck.x * into * 1.6;
      f.vy += 9 - struck.y * into * 1.6;
      f.vz -= struck.z * into * 1.6;
      const from = eyes[0].at;
      wreck = { t: 0, spin: Math.random() < 0.5 ? -1 : 1, blown: false, eye: { x: from.x + origin.x, y: from.y, z: from.z + origin.z } };
    }
  };

  function begin(from) {
    run = new Run(SEED, onEvent, { city: plan, luck: (Math.random() * 2 ** 31) | 0, time: clock, ...(from ? { flight: from } : {}) });
    wreck = null;
    ship.group.visible = true;
    shake = hurt = slow = 0;
  }

  /** After a jump: forget everything that depended on where the camera was. */
  function settle() {
    fx.sparks.clear();
    fx.trails.clear();
    Object.assign(cam, { yaw: run.flight.yaw, pitch: run.flight.pitch, ayaw: run.flight.yaw, roll: 0, pull: 1, far: cam.zoom });
    turnover = 1;
    place(0);
    post.cut();
  }

  const cut = (then) => { fadeTo = 0; afterFade = then; };
  function setView(v) {
    if (v === view) return;
    lastView = view;
    view = v;
    turnover = 0;
    hud.view(VIEWS[v]);
  }

  function play() {
    if (fly.disabled || afterFade || state === 'play' || state === 'pause') return;
    audio.start();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    cut(() => {
      state = 'play';
      hud.state(state);
      input.reset();
      // Pick up right where the title screen's autopilot is.
      const f = run.flight;
      if (run.dead || plan.distance(f.x, f.y, f.z) < 9) run.respawn();
      begin(run.flight);
      hud.update(run);
      settle();
    });
  }
  function pause(force) {
    if (state === 'play') {
      state = 'pause';
      audio.suspend();
    } else if (state === 'pause' && !force) {
      state = 'play';
      audio.resume();
    } else return;
    hud.state(state);
    if (state === 'pause') document.querySelector('[data-resume]').focus({ preventScroll: true });
    else document.activeElement?.blur?.();
  }
  function finish() {
    state = 'over';
    hud.results(run);
    hud.state(state);
    hud.marks([]);
    if (run.dead) { run.respawn(); wreck = null; ship.group.visible = true; settle(); }
    audio.resume();
  }
  const setMuted = (v) => {
    audio.setMuted(v);
    hud.muted(v);
    try { localStorage.setItem('cyberpunked.muted', v ? '1' : ''); } catch { /* private window */ }
  };

  const nextView = () => { if (state === 'play') setView((view + 1) % VIEWS.length); };
  const input = createInput(canvas, {
    playing: () => state === 'play',
    roll: (dir) => { if (state === 'play' && run.dash(dir)) audio.roll(); },
    view: nextView,
    zoom: (dir) => { if (view === 1) cam.zoom = clamp(cam.zoom * (dir > 0 ? 1.18 : 1 / 1.18), 70, 1500); },
    pause: () => pause(false),
    mute: () => setMuted(!audio.muted),
    go: () => { if (state === 'pause') pause(false); else play(); },
  });
  input.holdButton(document.getElementById('boost'), 'boost');
  input.holdButton(document.getElementById('slow'), 'brake');
  for (const b of document.querySelectorAll('[data-go]')) b.addEventListener('click', play);
  document.querySelector('[data-resume]').addEventListener('click', () => pause(false));
  document.querySelector('[data-quit]').addEventListener('click', () => { if (state === 'pause') finish(); });
  document.getElementById('pause').addEventListener('click', () => pause(false));
  document.getElementById('view-mode').addEventListener('click', (e) => { nextView(); e.currentTarget.blur(); });
  document.getElementById('mute').addEventListener('click', (e) => { setMuted(!audio.muted); e.currentTarget.blur(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { pause(true); audio.suspend(); } else if (state !== 'pause') audio.resume();
  });
  try { if (localStorage.getItem('cyberpunked.muted')) setMuted(true); } catch { /* private window */ }

  /** Axes of a heading: ahead, up and right. */
  function axes(yaw, pitch) {
    const [sy, cy, sp, cp] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
    fwd.set(-sy * cp, sp, -cy * cp);
    up.set(sy * sp, cp, cy * sp);
    right.set(cy, 0, -sy);
  }

  /** Can the aerial camera, leaning at this angle, see the ship? */
  function seen(tilt, f) {
    const list = plan.around(f.x, f.z, sightline, 330);
    const [dx, dz] = [Math.sin(cam.ayaw) * Math.cos(tilt), Math.cos(cam.ayaw) * Math.cos(tilt)];
    for (let s = 10; s < cam.zoom; s += 9) {
      if (Math.cos(tilt) * s > 300) break;
      if (plan.distance(f.x + dx * s, f.y + Math.sin(tilt) * s, f.z + dz * s, undefined, list) < 1.5) return false;
    }
    return true;
  }

  /** Puts the ship and the camera where the flight says. */
  function place(dt) {
    const f = run.flight;
    const aspect = camera.aspect;
    const speedy = calm ? 0 : boostEase;
    const at = here(f, ship.group.position);
    at.y += Math.sin(clock * 1.3) * 0.18;
    // Flown a little nose-up, which shows the canopy and wings to a camera behind it.
    ship.group.rotation.set(f.pitch + 0.11, f.yaw, f.roll, 'YXZ');
    if (wreck) {
      ship.group.rotation.x -= wreck.t * 0.7;
      ship.group.rotation.z += wreck.spin * wreck.t * 5.2;
    }

    // The chase camera trails the ship and always knows a little less than it does.
    cam.yaw += angle(f.yaw - cam.yaw) * (dt ? damp(5.4, dt) : 1);
    cam.pitch += (f.pitch * 0.80 - cam.pitch) * (dt ? damp(4.6, dt) : 1);
    const lean = f.dash > 0 ? -f.turn * 1.12 : f.roll;
    cam.roll += (lean * 0.24 - cam.roll) * (dt ? damp(4, dt) : 1);
    axes(cam.yaw, cam.pitch);
    const back = 15.2 * clamp(1.25 / aspect, 1, 1.75) + speedy * 2.6;
    let clear = 1;
    for (; clear > 0.3; clear -= 0.14) {
      const [b, u] = [back * clear, (4.3 - speedy * 0.5) * clear];
      if (plan.distance(f.x - fwd.x * b + up.x * u, f.y - fwd.y * b + up.y * u, f.z - fwd.z * b + up.z * u) > 1.7) break;
    }
    cam.pull += (clear - cam.pull) * (dt ? damp(clear < cam.pull ? 16 : 3, dt) : 1);
    const chase = eyes[0];
    chase.at.copy(at).addScaledVector(fwd, -back * cam.pull).addScaledVector(up, (4.3 - speedy * 0.5) * cam.pull);
    chase.look.copy(at).addScaledVector(fwd, 78).addScaledVector(up, 1.2);
    chase.roll = cam.roll;
    chase.fov = 58 + speedy * 14;

    // The aerial camera leans over until nothing stands between it and the ship.
    cam.ayaw += angle(f.yaw - cam.ayaw) * (dt ? damp(1.7, dt) : 1);
    cam.far += (cam.zoom - cam.far) * (dt ? damp(5, dt) : 1);
    if (view === 1 && (tick % 9 === 0 || !dt)) cam.wantTilt = [0.86, 1.05, 1.22, 1.38].find((t) => seen(t, f)) ?? 1.5;
    cam.tilt += (cam.wantTilt - cam.tilt) * (dt ? damp(2.4, dt) : 1);
    const aerial = eyes[1];
    const flat = Math.cos(cam.tilt) * cam.far;
    aerial.at.set(at.x + Math.sin(cam.ayaw) * flat, at.y + Math.sin(cam.tilt) * cam.far, at.z + Math.cos(cam.ayaw) * flat);
    aerial.look.set(at.x - Math.sin(cam.ayaw) * cam.far * 0.13, at.y, at.z - Math.cos(cam.ayaw) * cam.far * 0.13);
    aerial.roll = 0;
    aerial.fov = 52 + speedy * 5;

    axes(f.yaw, f.pitch);
    const nose = eyes[2];
    nose.at.copy(at).addScaledVector(fwd, 5).addScaledVector(up, 0.4);
    nose.look.copy(nose.at).addScaledVector(fwd, 50);
    nose.roll = f.roll * 0.8;
    nose.fov = 68 + speedy * 14;

    let fov;
    let roll;
    let inside = 0;
    if (state === 'title' && shot) {
      if (shot === 1) {
        // High over the city, turning slowly.
        const a = cam.ayaw + 0.5 + clock * 0.02;
        camera.position.set(at.x + Math.sin(a) * 620, 560, at.z + Math.cos(a) * 620);
        look.set(at.x - Math.sin(a) * 420, 60, at.z - Math.cos(a) * 420);
      } else {
        // Looking back at the ship as it comes.
        camera.position.copy(at).addScaledVector(fwd, 21).addScaledVector(right, 8).addScaledVector(up, 1.6 + Math.sin(clock * 0.3) * 1.4);
        look.copy(at).addScaledVector(fwd, -18).addScaledVector(up, 2);
      }
      fov = 54;
      roll = 0;
    } else {
      turnover = Math.min(1, turnover + (dt || 1) / 0.75);
      const k = smoothstep(0, 1, turnover);
      const [a, b] = [eyes[lastView], eyes[view]];
      camera.position.lerpVectors(a.at, b.at, k);
      look.lerpVectors(a.look, b.look, k);
      fov = lerp(a.fov, b.fov, k);
      roll = lerp(a.roll, b.roll, k);
      inside = (view === 2 ? k : 0) + (lastView === 2 ? 1 - k : 0);
    }
    if (wreck && view !== 1) {
      const k = smoothstep(0, 0.35, wreck.t);
      here(wreck.eye, eye);
      camera.position.lerp(eye.setY(eye.y + wreck.t * 0.8), k);
      look.lerp(at, k);
      fov = 58;
      roll *= 1 - k;
      inside = 0;
    }
    const close = 1 - (view === 1 ? turnover : 0) * 0.8;
    const jolt = (calm ? 0.25 : 1) * (shake * shake * 1.5 + speedy * 0.05) * close;
    camera.position.x += Math.sin(clock * 71) * jolt;
    camera.position.y += Math.sin(clock * 83 + 1) * jolt;
    camera.up.set(0, 1, 0);
    camera.lookAt(look);
    camera.rotateZ(roll + Math.sin(clock * 59) * jolt * 0.02);
    // Far off the ship is drawn larger than life, or it would be a speck.
    const apart = camera.position.distanceTo(at);
    ship.model.scale.setScalar(ship.size * clamp(apart / 78, 1, 10));
    ship.ghost.visible = view === 1 && turnover > 0.5;
    const nearest = camera.position.y > 420 ? 6 : 1.4;
    if (Math.abs(camera.fov - fov) > 0.01 || camera.near !== nearest) {
      camera.fov = fov;
      camera.near = nearest;
      camera.updateProjectionMatrix();
    }
    // On the title screen the ship moves aside for the words.
    shift += ((state === 'title' && aspect > 1.1 && shot !== 1 ? 1 : 0) - shift) * (dt ? damp(3, dt) : 1);
    if (shift > 0.002) camera.setViewOffset(aspect * 1000, 1000, -165 * aspect * shift, -30 * shift, aspect * 1000, 1000); // also sets the aspect, so keep it true
    else if (camera.view?.enabled) camera.clearViewOffset();
    camera.updateMatrixWorld();
    ship.group.updateMatrixWorld(true);
    ship.group.visible = !wreck?.blown && inside < 0.55 && !(run.safe > 0 && (run.crashes || run.hull < 3) && state === 'play' && !run.dead && Math.sin(clock * 42) > 0.35);
    rim.target.position.copy(at);
    rim.position.copy(SUN).multiplyScalar(100).add(at).add(spot.set(0, 20, 0));
    fill.target.position.copy(at);
    fill.position.copy(at).addScaledVector(right, -40).addScaledVector(fwd, -60).add(spot.set(0, 70, 0));
  }

  /** Falls, burns and goes out, then you are back in the air. */
  function crash(dt) {
    const f = run.flight;
    wreck.t += dt;
    f.vy -= 24 * dt;
    f.x += f.vx * dt * 0.7;
    f.y = Math.max(1.5, f.y + f.vy * dt);
    f.z += f.vz * dt * 0.7;
    const d = plan.distance(f.x, f.y, f.z, side);
    if (d < 2.6 && side.mass) {
      const into = Math.min(0, f.vx * side.nx + f.vy * side.ny + f.vz * side.nz);
      f.x += side.nx * (2.6 - d);
      f.y += side.ny * (2.6 - d);
      f.z += side.nz * (2.6 - d);
      f.vx -= side.nx * into * 1.5;
      f.vy -= side.ny * into * 1.5;
      f.vz -= side.nz * into * 1.5;
    }
    const landed = f.y < 2.6 || (d < 2.6 && side.ny > 0.7);
    if (!wreck.blown && Math.random() < 0.6) fx.sparks.burst(ship.group.position, 2, { color: [2.4, 0.8, 0.2], speed: 8, size: 2.2, life: 0.8 });
    if (!wreck.blown && (wreck.t > 1.05 || (landed && wreck.t > 0.2))) {
      wreck.blown = true;
      f.vx = f.vy = f.vz = 0;
      shake = 1.2;
      fx.sparks.burst(ship.group.position, 170, { color: [4, 1.6, 0.5], speed: 55, size: 3.4, life: 1.4, drift: [0, 14, 0] });
      fx.sparks.burst(ship.group.position, 8, { color: [6, 3.2, 1.4], speed: 4, size: 22, life: 0.5 });
      audio.hit(true);
    }
    if (wreck.t > 2.3 && !afterFade) {
      cut(() => {
        run.respawn();
        wreck = null;
        settle();
        hud.call('Back in the air', 'near');
      });
    }
  }

  function step(raw) {
    const dt = raw * (slow > 0 ? 0.35 : 1);
    slow = Math.max(0, slow - raw);
    clock += dt;
    tick++;
    shared.uTime.value = clock;
    shake = Math.max(0, shake - raw * 1.7);
    hurt = Math.max(0, hurt - raw * 1.5);
    sparkGap -= raw;

    const f = run.flight;
    const lit = run.boosting;
    if (state === 'play') run.step(run.dead ? { x: 0, y: 0 } : input.read(), dt);
    else { run.safe = 1; run.step(cruise(run), dt); }
    if (run.dead && wreck) crash(dt);
    else if (run.boosting && !lit) audio.boost();
    boostEase += ((run.boosting && !run.dead ? 1 : 0) - boostEase) * damp(run.boosting ? 4 : 2.4, dt);

    if (state === 'title' && (shotLeft -= raw) < 0 && !afterFade && !params.has('manual')) {
      shotLeft = 13;
      cut(() => { shot = calm ? 0 : (shot + 1) % 3; post.cut(); });
    }

    // Keep the drawing centred near the player, so nothing loses precision however far they go.
    if (Math.max(Math.abs(f.x - origin.x), Math.abs(f.z - origin.z)) > 5200) {
      const [ox, oz] = [origin.x, origin.z];
      city.rebase(Math.round(f.x / PERIOD) * PERIOD, Math.round(f.z / PERIOD) * PERIOD);
      vehicles.rebase(ox - origin.x, oz - origin.z);
      fx.sparks.clear();
      fx.trails.clear();
      topo.forget();
      post.cut();
    }
    place(dt);
    velocity.set(f.vx, f.vy, f.vz);
    survey(state === 'title' ? 6 : 3);

    vehicles.update(SEED, run.time, f, origin, camera, dt);
    sky.update(camera);
    fx.goals.group.visible = state === 'play';
    fx.goals.update(run, origin, clock);
    ship.setPower(0.26 + boostEase * 0.74 - clamp((SPEED.cruise - f.speed) / 400, 0, 0.14) + Math.sin(clock * 47) * 0.015);
    fx.trails.update(ship.group, camera, run.dead ? 0 : clamp(smoothstep(0.6, 1, Math.abs(f.turn)) + boostEase * 0.75 + (f.dash > 0 ? 1 : 0), 0, 1));
    fx.flecks.update(camera, velocity, (0.8 + boostEase * 1.4) * smoothstep(900, 200, camera.position.y));
    fx.sparks.update(dt, camera);

    // The sun reaches the ship or it doesn't; neon washes over the hull as signs go by.
    if (tick % 10 === 0) sunny = plan.clear(f.x, f.y, f.z, SUN.x, SUN.y, SUN.z) ? 1 : 0;
    rim.intensity += (lerp(0.8, 4.6, sunny) - rim.intensity) * damp(3, dt);
    const beat = f.travelled / 46;
    const cell = Math.floor(beat);
    const h = Math.abs(Math.sin(cell * 127.1) * 43758.5) % 1;
    wash.color.setHex([0xff3a1c, 0xff8a30, 0x35d6e8, 0xff2f6e][Math.floor(h * 97) % 4]);
    wash.intensity = Math.sin((beat - cell) * Math.PI) ** 2 * 210 * smoothstep(320, 90, f.y);
    axes(f.yaw, 0);
    wash.position.copy(ship.group.position).addScaledVector(right, h < 0.5 ? -13 : 13).addScaledVector(fwd, lerp(14, -14, beat - cell));
    wash.position.y += 5;

    const pace = clamp((f.speed - SPEED.slow) / 300, 0, 1);
    audio.engine(pace, run.boosting, state === 'play' ? (run.dead ? 0.25 : 1) : 0.22, run.multiplier);
    if (tick % 6 === 0) {
      let d = 260;
      if (f.y < 320) vehiclesNear(SEED, run.time, f.x, f.y, f.z, 260, (c) => { if (c.police) d = Math.min(d, Math.hypot(c.x - f.x, c.y - f.y, c.z - f.z)); });
      siren = { near: 1 - d / 260, shift: clamp(1 + (siren.d - d) * 0.004, 0.9, 1.12), d };
    }
    audio.town(smoothstep(500, 15, f.y), siren.near, siren.shift);
    if (state === 'play') {
      hud.update(run);
      hud.marks((run.dead ? [] : run.job ? [run.job.to] : run.offers).map(mark), Boolean(run.job));
    }
  }

  /** Where a goal shows on screen, or which way it lies. */
  function mark(t) {
    here(t, spot);
    const m = Math.hypot(t.x - run.flight.x, t.y - run.flight.y, t.z - run.flight.z);
    spot.applyMatrix4(camera.matrixWorldInverse);
    const behind = spot.z > -1;
    spot.applyMatrix4(camera.projectionMatrix);
    let [x, y] = [spot.x, -spot.y];
    if (behind) { x = -x; y = Math.abs(y) + 1; }
    const wide = innerWidth < 560 ? 0.80 : 0.88;
    const off = behind || Math.abs(x) > wide + 0.02 || Math.abs(y) > 0.82;
    const a = Math.atan2(y, x);
    if (off) {
      const k = Math.min(wide / Math.max(Math.abs(Math.cos(a)), 1e-3), 0.70 / Math.max(Math.abs(Math.sin(a)), 1e-3));
      x = Math.cos(a) * k;
      y = Math.sin(a) * k;
    }
    return { x: x / 2 + 0.5, y: y / 2 + 0.5, off, angle: a + Math.PI / 2, m };
  }

  /** Builds more city and keeps the maps from above in step with it. */
  function survey(ms) {
    const f = run.flight;
    shared.uEdge.value += (TIERS[tier].edge - shared.uEdge.value) * 0.02;
    const done = city.update(f.x, f.y, f.z, ms);
    sinceTopo++;
    const moved = topo.stale(f.x - origin.x, f.z - origin.z);
    if (moved === Infinity || (moved > 260 && sinceTopo > 12) || (drawnCity !== city.version && sinceTopo > (done ? 12 : 45))) {
      sinceTopo = 0;
      drawnCity = city.version;
      topo.render(f.x - origin.x, f.z - origin.z);
    }
    return done;
  }

  // Resolution follows the frame rate, so a slow GPU gets softer, not jerkier.
  let quality = coarse ? 0.8 : 1;
  let frames = 0;
  let total = 0;
  let slowAt = 0; // average frame time that made us drop last time
  let settled = 0; // windows left before trying anything again
  function resize() {
    const w = canvas.clientWidth || innerWidth;
    const h = canvas.clientHeight || innerHeight;
    const ratio = Math.min(devicePixelRatio || 1, 1.5) * quality;
    renderer.setPixelRatio(1);
    renderer.setSize(Math.max(2, Math.round(w * ratio)), Math.max(2, Math.round(h * ratio)), false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    post.resize(renderer.domElement.width, renderer.domElement.height);
  }
  function tune(ms) {
    if (document.hidden || ms > 250) return;
    total += ms;
    if (++frames < 36) return;
    const mean = total / frames;
    frames = total = 0;
    if (settled > 0) { settled--; return; }
    if (mean > 21.5 && slowAt && mean > slowAt * 0.93) {
      // Fewer pixels didn't help, so pixels aren't the limit. Take them back and draw less city,
      // unless this is simply a display running at 30.
      quality = Math.min(1, quality / 0.84);
      slowAt = 0;
      if (Math.abs(mean - 33.3) > 1.2 && tier < 2) { setTier(tier + 1); settled = 5; } else settled = 40;
      resize();
    } else if (mean > 21.5 && quality > 0.45) {
      quality = Math.max(0.45, quality * 0.84);
      slowAt = mean;
      resize();
    } else if (mean > 24 && tier < 2) {
      setTier(tier + 1);
      settled = 5;
    } else {
      slowAt = 0;
      if (mean < 12.5 && quality < 1) { quality = Math.min(1, quality * 1.08); settled = 6; resize(); }
    }
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  function draw(dt) {
    const u = post.uniforms;
    u.uTime.value = clock;
    u.uHurt.value = hurt * 0.55;
    u.uFade.value = fade;
    u.uFringe.value = calm ? 0 : 0.003 + boostEase * 0.007 + shake * 0.016;
    // A 1/46 s exposure, whatever the frame rate.
    post.render(scene, camera, (calm ? 0.3 : 1) * clamp(1 / 46 / Math.max(dt, 1e-3), 0, 3));
  }

  begin();
  place(0);
  survey(params.has('manual') ? 1e9 : 900);
  await renderer.compileAsync(scene, camera);
  fly.textContent = 'Fly';
  fly.disabled = false;

  const manual = params.has('manual');
  if (manual || params.has('debug')) {
    window.game = {
      step(n = 1, dt = 1 / 60, frames = 2) {
        for (let i = 0; i < n; i++) {
          renderer.info.reset();
          step(dt);
          if (i >= n - frames) draw(dt); // two, so motion blur has a previous frame
        }
        const f = run.flight;
        return { x: f.x, y: f.y, z: f.z, hull: run.hull, credits: run.credits, state, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, regions: city.regions.size, blocks: city.blocks.size };
      },
      /** Moves the ship and builds everything round it. */
      warp(x, y, z, yaw = 0, pitch = 0) {
        Object.assign(run.flight, { x, y, z, yaw, pitch, turn: 0, climb: 0 });
        place(0);
        while (!survey(1e9));
        topo.forget();
        survey(1);
        settle();
      },
      start(v = 0) { state = 'play'; hud.state(state); begin(run.flight); setView(v); settle(); },
      shot(n) { shot = n; place(0); post.cut(); },
      cam, topo, city, scene, camera, renderer, ship, vehicles, setView, finish,
      get run() { return run; },
      /** Draws from wherever the camera has been put. */
      paint() { ship.group.visible = true; post.cut(); draw(1 / 60); draw(1 / 60); },
    };
  }
  if (manual) {
    // For screenshots and tests: nothing moves until told to.
    fade = 1;
    draw(1 / 60);
    return;
  }

  let then = performance.now();
  renderer.setAnimationLoop((now) => {
    const ms = now - then;
    then = now;
    const dt = clamp(ms / 1000, 0.001, 1 / 20);
    tune(ms);
    renderer.info.reset();
    fade += clamp(fadeTo - fade, -dt * 5, dt * 2.6);
    if (fade <= 0 && afterFade) {
      const f = afterFade;
      afterFade = null;
      f();
      fadeTo = 1;
    }
    if (state === 'pause') input.read();
    else step(dt);
    draw(dt);
  });
}

boot();
