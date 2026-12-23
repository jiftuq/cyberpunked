import * as THREE from 'three';
import '@fontsource/michroma/latin-400.css';
import '@fontsource/saira-semi-condensed/latin-500.css';
import '@fontsource/saira-semi-condensed/latin-600.css';
import '@fontsource/saira-semi-condensed/latin-700.css';
import './style.css';
import { shared, SUN } from './env.js';
import { createSky } from './sky.js';
import { createSignAtlas } from './signs.js';
import { createCity } from './city.js';
import { createShip } from './ship.js';
import { createTraffic, carGeometry } from './cars.js';
import { carMaterial } from './materials.js';
import { createObstacles } from './obstacles.js';
import { createEffects } from './effects.js';
import { createPost } from './post.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { createHud } from './hud.js';
import { Run } from './rules.js';
import { autopilot } from './course.js';
import { DASH_TIME, LATERAL, VERTICAL } from './flight.js';
import { toWorld, yawAt, pitchAt, pathDX } from './path.js';
import { clamp, damp, lerp, smoothstep } from './rng.js';

const params = new URLSearchParams(location.search);
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;
const TITLE_SEED = 1982;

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
    document.fonts.load('700 66px "Saira Semi Condensed"').catch(() => {}),
    new Promise((r) => setTimeout(r, 1500)),
  ]);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 1.5, 7000);
  const post = createPost(renderer, coarse ? 2 : 4);
  const sky = createSky(renderer);
  const atlas = createSignAtlas();
  const city = createCity(atlas, TITLE_SEED);
  const ship = createShip();
  const carGeo = carGeometry();
  const carMat = carMaterial();
  const traffic = createTraffic(carGeo, carMat);
  const obstacles = createObstacles(city.mats, atlas, carGeo, carMat);
  const fx = createEffects();
  scene.environment = sky.environment;
  scene.environmentIntensity = 0.62;

  // Only the ship uses real lights; the city carries its lighting in its shaders.
  const rim = new THREE.DirectionalLight('#ffb673', 3.4);
  rim.position.copy(SUN).multiplyScalar(100).add(new THREE.Vector3(0, 30, 0));
  const fill = new THREE.DirectionalLight('#ffe6c4', 1.25);
  fill.position.set(-40, 70, 60);
  const wash = new THREE.PointLight('#ff3a20', 0, 60, 1.6);
  scene.add(sky.group, city.group, ship.group, traffic.group, obstacles.group, fx.group, rim, fill, wash);

  const hud = createHud();
  const audio = createAudio();

  let state = 'title';
  let run = null;
  let stamp = '';
  let clock = 0;
  let slow = 0;
  let shake = 0;
  let hurt = 0;
  let fade = 0;
  let fadeTo = 1;
  let afterFade = null;
  let deadFor = 0;
  let wreck = null;
  let boostEase = 0;
  let sparkGap = 0;
  let shift = 0;
  const cam = { x: 0, y: 0, roll: 0, vx: 0 };
  const velocity = new THREE.Vector3();
  const before = new THREE.Vector3();
  const spot = new THREE.Vector3();
  const look = new THREE.Vector3();
  const origin = new THREE.Vector3();

  const at = (d, x, y) => toWorld(d, x, y, new THREE.Vector3());
  const onEvent = (type, data) => {
    if (state === 'title') return;
    if (type === 'near') {
      hud.call(data.combo > 2 ? `Close! +${data.points}` : `Close +${data.points}`, 'near');
      audio.near();
    } else if (type === 'cell') {
      fx.sparks.burst(at(data.d + 4, data.x, data.y), 9, { color: [0.3, 2.4, 2.2], speed: 11, size: 1.1, life: 0.45, drift: [0, 4, -run.flight.speed] });
      audio.cell(run.combo);
    } else if (type === 'repair') {
      hud.call('Hull patched', 'repair');
      fx.sparks.burst(at(data.d + 4, data.x, data.y), 26, { color: [0.8, 3, 1.2], speed: 16, size: 1.3, life: 0.7, drift: [0, 4, -run.flight.speed] });
      audio.repair();
    } else if (type === 'scrape') {
      shake = Math.max(shake, 0.25);
      if (sparkGap <= 0) {
        sparkGap = 0.03;
        fx.sparks.burst(at(run.flight.d, run.flight.x + data.side * 5.6, run.flight.y), 4, { speed: 16, size: 0.7, life: 0.5, drift: [-data.side * 12, 6, -run.flight.speed * 0.5] });
      }
    } else if (type === 'hit') {
      const f = run.flight;
      shake = 1;
      hurt = 1;
      slow = 0.32;
      fx.sparks.burst(at(f.d, f.x, f.y), 60, { speed: 42, size: 1.5, life: 0.9, drift: [0, 8, -f.speed * 0.6] });
      audio.hit(data.hull <= 0);
      if (data.hull === 1) hud.call('Last plate', 'hit');
    } else if (type === 'dead') {
      deadFor = 0;
      wreck = { spin: Math.random() < 0.5 ? -1 : 1, blown: false };
    }
  };

  function newRun(seed, title) {
    run = new Run(seed, onEvent);
    city.seed = seed;
    Object.assign(cam, { x: 0, y: 0, roll: 0, vx: 0 });
    wreck = null;
    ship.group.visible = true;
    shake = hurt = slow = boostEase = 0;
    fx.sparks.clear();
    fx.trails.clear();
    if (title) run.flight.d = 40;
    place(0);
    city.rebuild(run.flight.d, camera);
    stamp = '';
    post.cut();
  }

  const cut = (then) => { fadeTo = 0; afterFade = then; };

  function play() {
    if (afterFade || state === 'play' || state === 'pause') return;
    audio.start();
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    cut(() => {
      state = 'play';
      hud.state(state);
      input.reset();
      newRun(params.has('seed') ? Number(params.get('seed')) : (Math.random() * 2 ** 31) | 0, false);
    });
  }
  function pause(force) {
    if (state === 'play' && !run.dead) {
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
  function finish(ended) {
    state = 'over';
    hud.results(run, ended);
    hud.state(state);
    if (ended) audio.resume();
  }
  const setMuted = (v) => {
    audio.setMuted(v);
    hud.muted(v);
    try { localStorage.setItem('cyberpunked.muted', v ? '1' : ''); } catch { /* private window */ }
  };

  const input = createInput(canvas, {
    playing: () => state === 'play',
    roll: (dir) => { if (state === 'play' && run.dash(dir)) audio.roll(); },
    pause: () => pause(false),
    mute: () => setMuted(!audio.muted),
    go: () => { if (state === 'pause') pause(false); else play(); },
  });
  input.boostButton(document.getElementById('boost'));
  for (const b of document.querySelectorAll('[data-go]')) b.addEventListener('click', play);
  document.querySelector('[data-resume]').addEventListener('click', () => pause(false));
  document.querySelector('[data-quit]').addEventListener('click', () => { if (state === 'pause') finish(true); });
  document.getElementById('pause').addEventListener('click', () => pause(false));
  document.getElementById('mute').addEventListener('click', (e) => { setMuted(!audio.muted); e.currentTarget.blur(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { pause(true); audio.suspend(); } else if (state !== 'pause') audio.resume();
  });
  try { if (localStorage.getItem('cyberpunked.muted')) setMuted(true); } catch { /* private window */ }

  /** Puts the ship and the chase camera where the flight state says. */
  function place(dt) {
    const f = run.flight;
    const aspect = camera.aspect;
    const speedy = calm ? 0 : boostEase;

    toWorld(f.d, f.x, f.y + Math.sin(clock * 1.3) * 0.18, ship.group.position);
    const turning = ((pathDX(f.d + 6) - pathDX(f.d - 6)) / 12) * f.speed;
    let roll = -(f.vx / LATERAL) * 0.70 - turning * 1.35;
    if (f.dash > 0) {
      const t = 1 - f.dash / DASH_TIME;
      roll -= f.dashDir * Math.PI * 2 * t * t * (3 - 2 * t);
    }
    // Flown a little nose-up, which shows the canopy and wings to a camera behind it.
    ship.group.rotation.set(pitchAt(f.d) + 0.11 + (f.vy / VERTICAL) * 0.34, yawAt(f.d) - (f.vx / LATERAL) * 0.20, roll, 'YXZ');
    if (wreck) {
      const t = deadFor;
      ship.group.position.y -= t * t * 13;
      ship.group.rotation.x -= t * 0.7;
      ship.group.rotation.z += wreck.spin * t * 5.2;
    }

    // The camera trails the ship and always knows a little less than it does.
    const k = dt ? damp(6.4, dt) : 1;
    cam.x += (f.x * 0.88 - cam.x) * k;
    cam.y += (f.y * 0.94 - cam.y) * k;
    cam.roll += (roll * 0.20 * (f.dash > 0 ? 0.15 : 1) - cam.roll) * (dt ? damp(4, dt) : 1);
    const back = 15.2 * clamp(1.25 / aspect, 1, 1.75) + speedy * 2.4;
    toWorld(f.d - back, cam.x, cam.y + 4.3 - speedy * 0.5, camera.position);
    toWorld(f.d + 78, lerp(cam.x, f.x, 0.35) * 0.62, cam.y * 0.80 - 1.6, look);
    const jolt = (calm ? 0.25 : 1) * (shake * shake * 1.5 + speedy * 0.05);
    camera.position.x += Math.sin(clock * 71) * jolt;
    camera.position.y += Math.sin(clock * 83 + 1) * jolt;
    camera.up.set(0, 1, 0);
    camera.lookAt(look);
    camera.rotateZ(cam.roll + Math.sin(clock * 59) * jolt * 0.02);
    const fov = 58 + speedy * 13;
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    // On the title screen the ship moves aside for the words.
    shift += ((state === 'title' && aspect > 1.1 ? 1 : 0) - shift) * (dt ? damp(3, dt) : 1);
    if (shift > 0.002) camera.setViewOffset(aspect * 1000, 1000, -165 * aspect * shift, -30 * shift, aspect * 1000, 1000); // also sets the aspect, so keep it true
    else if (camera.view?.enabled) camera.clearViewOffset();
    camera.updateMatrixWorld();
    ship.group.updateMatrixWorld(true);
  }

  function step(raw) {
    const dt = raw * (slow > 0 ? 0.35 : 1);
    slow = Math.max(0, slow - raw);
    clock += dt;
    shared.uTime.value = clock;
    shake = Math.max(0, shake - raw * 1.7);
    hurt = Math.max(0, hurt - raw * 1.5);
    sparkGap -= raw;

    const f = run.flight;
    if (run.dead) {
      deadFor += dt;
      f.speed *= 1 - damp(0.7, dt);
      f.d += f.speed * dt;
      if (!wreck.blown && Math.random() < 0.6) fx.sparks.burst(ship.group.position, 2, { color: [2.4, 0.8, 0.2], speed: 8, size: 2.2, life: 0.8 });
      if (!wreck.blown && deadFor > 1.05) {
        wreck.blown = true;
        shake = 1.2;
        ship.group.visible = false;
        fx.sparks.burst(ship.group.position, 170, { color: [4, 1.6, 0.5], speed: 55, size: 3.4, life: 1.4, drift: [0, 10, -f.speed * 0.5] });
        fx.sparks.burst(ship.group.position, 8, { color: [6, 3.2, 1.4], speed: 4, size: 22, life: 0.5, drift: [0, 0, -f.speed * 0.5] });
        audio.hit(true);
      }
      if (deadFor > 2.5 && state === 'play') finish(false);
    } else if (state === 'over') {
      stepDemo(dt);
    } else {
      const stick = state === 'title' ? autopilot(f, run.course) : input.read();
      const lit = run.boosting;
      run.step(stick, dt);
      if (run.boosting && !lit) audio.boost();
    }
    boostEase += ((run.boosting && !run.dead ? 1 : 0) - boostEase) * damp(run.boosting ? 4 : 2.4, dt);

    before.copy(ship.group.position);
    place(dt);
    velocity.copy(ship.group.position).sub(before).divideScalar(Math.max(dt, 1e-4));

    run.course.trim(f.d - 90);
    const now = `${run.course.id}:${run.course.obstacles[0]?.id}`;
    if (now !== stamp) {
      stamp = now;
      obstacles.rebuild(run.course, f.d);
    }
    city.update(f.d, camera);
    toWorld(f.d, 0, 0, origin);
    traffic.update(f.d, dt, origin);
    obstacles.update(run.course, f.d, clock);
    sky.update(camera);

    // Blink while the hull is shielded after a hit.
    if (!wreck?.blown) ship.group.visible = !(run.safe > 0 && !run.dead && Math.sin(clock * 42) > 0.35);
    ship.setPower(0.26 + boostEase * 0.74 + Math.sin(clock * 47) * 0.015);
    const pull = Math.abs(f.vx) / LATERAL;
    fx.trails.update(ship.group, camera, run.dead ? 0 : clamp(smoothstep(0.55, 1, pull) + boostEase * 0.75 + (f.dash > 0 ? 1 : 0), 0, 1));
    fx.flecks.update(camera, velocity, 0.8 + boostEase * 1.4);
    fx.sparks.update(dt, camera);

    // Neon washes over the hull as signs go by.
    const beat = f.d / 46;
    const cell = Math.floor(beat);
    const h = Math.abs(Math.sin(cell * 127.1) * 43758.5) % 1;
    const side = h < 0.5 ? -1 : 1;
    wash.color.setHex([0xff3a1c, 0xff8a30, 0x35d6e8, 0xff2f6e][Math.floor(h * 97) % 4]);
    wash.intensity = Math.sin((beat - cell) * Math.PI) ** 2 * 210;
    spot.set(side * 13, 5, lerp(-14, 14, beat - cell)).applyAxisAngle(THREE.Object3D.DEFAULT_UP, yawAt(f.d)).add(ship.group.position);
    wash.position.copy(spot);

    const pace = clamp((f.speed - 80) / 150, 0, 1);
    audio.engine(pace, run.boosting, state === 'play' ? (run.dead ? 0.25 : 1) : 0.22, run.combo);
    if (state === 'play') hud.update(run);
  }

  /** After "End run" the ship keeps flying itself behind the results. */
  function stepDemo(dt) {
    run.safe = 1e9;
    run.step(autopilot(run.flight, run.course), dt);
    run.safe = 0;
  }

  // Resolution follows the frame rate, so a slow GPU gets softer, not jerkier.
  let quality = coarse ? 0.85 : 1;
  let frames = 0;
  let total = 0;
  let slowAt = 0; // average frame time that made us drop last time
  let settled = 0; // windows left before trying anything again
  function resize() {
    const w = canvas.clientWidth || innerWidth;
    const h = canvas.clientHeight || innerHeight;
    const ratio = Math.min(devicePixelRatio || 1, coarse ? 1.75 : 1.5) * quality;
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
      // Fewer pixels didn't help, so pixels aren't the limit (a 30 fps cap, say). Take them back.
      quality = Math.min(1, quality / 0.84);
      slowAt = 0;
      settled = 40;
      resize();
    } else if (mean > 21.5 && quality > 0.5) {
      quality = Math.max(0.5, quality * 0.84);
      slowAt = mean;
      resize();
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

  newRun(TITLE_SEED, true);

  if (params.has('manual')) {
    // For screenshots and tests: nothing moves until told to.
    fade = 1;
    quality = 1;
    window.game = {
      step(n = 1, dt = 1 / 60) {
        for (let i = 0; i < n; i++) {
          step(dt);
          if (i >= n - 2) draw(dt); // two, so motion blur has a previous frame
        }
        return { d: run.flight.d, hull: run.hull, score: run.score, state, calls: renderer.info.render.calls, tris: renderer.info.render.triangles };
      },
      warp(d) { run.flight.d = d; run.course.next = d + 260; run.course.obstacles = []; run.course.pickups = []; run.course.prev = { x: 0, y: 0, d, end: d }; run.course.extend(d + 1800); place(0); city.rebuild(d, camera); stamp = ''; post.cut(); },
      start(seed) { state = 'play'; hud.state(state); newRun(seed, false); },
      get run() { return run; },
      finish, renderer, scene, camera, ship,
    };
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
