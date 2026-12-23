/** One flight: collisions, close passes, courier jobs, money. No rendering, no DOM. */
import { City, avenue, blockIndex } from './plan.js';
import { newFlight, stepFlight, startDash, onShip, HULL_POINTS, FLOOR_Y } from './flight.js';
import { vehiclesNear } from './traffic.js';
import { makeRng, clamp } from './rng.js';

export const HULL = 3;
export const RING = 30;
const MAX_STREAK = 8;
const p = {};
const n = {};

export class Run {
  /** @param on called with (event, data): near, offer, pickup, deliver, late, hit, scrape, mended, dead */
  constructor(seed, on = () => {}, { city = new City(seed), flight = newFlight(0, 92, 160), luck = seed, time = 0 } = {}) {
    this.city = city;
    this.rng = makeRng(luck ^ 0x5bd1e995);
    this.on = on;
    this.flight = flight;
    this.clear = { x: this.flight.x, y: this.flight.y, z: this.flight.z };
    /** The city's clock: traffic runs on it. */
    this.time = time;
    this.began = time;
    this.from = flight.travelled;
    this.credits = 0;
    this.charge = 0.7;
    this.hull = HULL;
    this.safe = 0;
    this.heal = 0;
    this.close = 0;
    this.nearest = Infinity;
    this.streak = 0;
    this.topStreak = 0;
    this.delivered = 0;
    this.near = 0;
    this.crashes = 0;
    this.peak = 0;
    this.boosting = false;
    this.dead = false;
    this.offers = [];
    this.job = null;
    this.#offer();
  }

  get multiplier() { return Math.min(MAX_STREAK, 1 + this.streak); }

  step(input, dt) {
    this.time += dt;
    if (this.dead) return;
    const f = this.flight;
    this.boosting = Boolean(input.boost) && this.charge > (this.boosting ? 0 : 0.06);
    this.charge = clamp(this.charge + (this.boosting ? -0.13 : 0.07) * dt, 0, 1);

    // Short enough that nothing slips between two steps.
    const parts = Math.max(1, Math.ceil((Math.max(f.speed, 60) * dt) / 2.4));
    for (let i = 0; i < parts && !this.dead; i++) {
      stepFlight(f, { ...input, boost: this.boosting }, dt / parts);
      this.#touch(dt / parts);
    }
    if (this.dead) return;
    this.peak = Math.max(this.peak, f.y);
    this.safe = Math.max(0, this.safe - dt);
    this.#traffic();
    this.#brush(dt);
    this.#work(dt);

    if (this.hull < HULL && (this.heal += dt) > 14) {
      this.heal = 0;
      this.hull++;
      this.on('mended', { hull: this.hull });
    }
  }

  dash(dir) { return !this.dead && startDash(this.flight, dir); }

  /** Solid things: slide along at a shallow angle, take damage head on. */
  #touch(dt) {
    const f = this.flight;
    let first = null;
    let into = 0;
    // A few rounds, because backing out of one wall can mean backing into another.
    for (let round = 0; round < 4; round++) {
      const hit = this.#deepest(round === 0);
      if (!hit) break;
      f.x -= hit.x * (hit.d - 0.02);
      f.y = Math.max(f.y - hit.y * (hit.d - 0.02), FLOOR_Y * 0.6);
      f.z -= hit.z * (hit.d - 0.02);
      if (!first) {
        first = hit;
        into = -(f.vx * hit.x + f.vy * hit.y + f.vz * hit.z);
      }
    }
    if (!first) {
      Object.assign(this.clear, { x: f.x, y: f.y, z: f.z });
      return;
    }
    if (this.#deepest(false)?.d < -0.4) {
      // Wedged in a gap too narrow for the hull: back out the way it came.
      Object.assign(f, this.clear);
      first = { ...first, x: Math.sin(f.yaw), y: 0, z: Math.cos(f.yaw) };
      into = f.speed;
    }
    if (into <= 0) return;
    this.close = 0;
    this.#deflect(first, into);
    if (into > 34) this.#damage(first.mass ? 'wall' : 'street', first);
    else {
      f.speed *= 1 - 0.5 * dt;
      this.on('scrape', first);
    }
  }

  #deepest(measure) {
    const f = this.flight;
    let hit = null;
    for (const [r, u, b, size] of HULL_POINTS) {
      onShip(f, r, u, b, p);
      const d = this.city.distance(f.x + p.x, f.y + p.y, f.z + p.z, n) - size;
      if (measure && r === 0 && b === 0) this.nearest = d;
      if (d < (hit?.d ?? 0)) hit = { d, x: n.nx, y: n.ny, z: n.nz, px: f.x + p.x, py: f.y + p.y, pz: f.z + p.z, mass: n.mass };
    }
    if (f.y - FLOOR_Y < (hit?.d ?? 0)) return { d: f.y - FLOOR_Y, x: 0, y: 1, z: 0, px: f.x, py: 0, pz: f.z, mass: null };
    // Pushed out from under something must not mean pushed through the street.
    if (hit && hit.y < -0.5 && f.y < FLOOR_Y * 2) Object.assign(hit, { x: Math.sin(f.yaw), y: 0, z: Math.cos(f.yaw) });
    return hit;
  }

  /** Turns the ship along whatever it met, toward the clearer side. */
  #deflect(hit, into) {
    const f = this.flight;
    let x = f.vx + hit.x * into * 1.12;
    let z = f.vz + hit.z * into * 1.12;
    const y = f.vy + hit.y * into * 1.12;
    if (Math.hypot(x, z) < f.speed * 0.3) {
      if (Math.abs(hit.y) > 0.7) { x = -Math.sin(f.yaw); z = -Math.cos(f.yaw); } else {
        const at = (s) => this.city.distance(f.x + hit.x * 8 - hit.z * 30 * s, f.y, f.z + hit.z * 8 + hit.x * 30 * s);
        const s = at(1) > at(-1) ? 1 : -1;
        x = -hit.z * s + hit.x * 0.25;
        z = hit.x * s + hit.z * 0.25;
      }
    }
    const flat = Math.hypot(x, z) || 1;
    f.swing = { yaw: Math.atan2(-x, -z), pitch: clamp(Math.atan2(y, Math.max(flat, 1)), -0.5, 0.5) * (Math.abs(hit.y) > 0.7 ? 0.4 : 1), left: into > 34 ? 0.45 : 0.12 };
    f.speed *= 1 - 0.55 * clamp(into / Math.max(f.speed, 1), 0, 1);
  }

  #traffic() {
    const f = this.flight;
    this.passing = Infinity;
    vehiclesNear(this.city.seed, this.time, f.x, f.y, f.z, 26, (c) => {
      // In the vehicle's own frame.
      const [cs, sn] = [Math.cos(c.yaw), Math.sin(c.yaw)];
      const dx = f.x - c.x;
      const dz = f.z - c.z;
      const a = Math.abs(dx * cs - dz * sn) - c.wide * c.size;
      const b = Math.abs(dx * sn + dz * cs) - c.long * c.size;
      const h = Math.abs(f.y - c.y) - c.tall * c.size;
      const d = Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(h, 0));
      this.passing = Math.min(this.passing, d);
      if (d < 2.4 && this.safe <= 0) {
        const l = Math.hypot(dx, f.y - c.y, dz) || 1;
        const hit = { x: dx / l, y: (f.y - c.y) / l, z: dz / l, px: c.x, py: c.y, pz: c.z };
        f.swing = { yaw: f.yaw + (Math.sign(dx * Math.cos(f.yaw) - dz * Math.sin(f.yaw)) || 1) * -0.35, pitch: hit.y > 0 ? 0.25 : -0.12, left: 0.4 };
        f.speed *= 0.6;
        this.#damage('traffic', hit);
      }
    });
  }

  /** Close passes: hold your nerve near something at speed. */
  #brush(dt) {
    const f = this.flight;
    const d = Math.min(this.nearest - 2, this.passing - 1);
    if (d < 9 && f.speed > 74 && this.safe <= 0) {
      this.close += dt * (1.2 + (9 - Math.max(d, 0)) / 4);
      if (this.close > 1.15) {
        this.close = 0;
        this.near++;
        const pay = 10 * this.multiplier;
        this.credits += pay;
        this.charge = Math.min(1, this.charge + 0.16);
        this.on('near', { pay });
      }
    } else this.close = Math.max(0, this.close - dt * 0.7);
  }

  /** A clear place in the air over a crossing, some way off in a given direction. */
  #spot(x, z, dist, angle, height) {
    const { city, rng } = this;
    for (let k = 0; k < 8; k++) {
      const a = angle + (k ? rng.range(-0.7, 0.7) : 0);
      // The crossing nearest to that point.
      const [i, j] = [x + Math.sin(a) * dist, z - Math.cos(a) * dist].map((v, axis) => {
        const q = blockIndex(city.seed, axis, v);
        return v - avenue(city.seed, axis, q).c < avenue(city.seed, axis, q + 1).c - v ? q : q + 1;
      });
      const at = { x: avenue(city.seed, 0, i).c, z: avenue(city.seed, 1, j).c, y: height ?? rng.pick([28, 82, 90, 140, 220, 330]) };
      if (Math.hypot(at.x - x, at.z - z) < dist * 0.4) continue;
      if (city.distance(at.x, at.y, at.z) > RING * 0.62) return at;
    }
    return { x: avenue(city.seed, 0, blockIndex(city.seed, 0, x)).c, z: avenue(city.seed, 1, blockIndex(city.seed, 1, z - dist)).c, y: 88 };
  }

  #offer() {
    const f = this.flight;
    const start = this.rng.range(0, 6.28);
    this.offers = [0, 1, 2].map((k) => this.#spot(f.x, f.z, this.rng.range(500, 1100), start + k * 2.1));
    // The first job of a flight is dead ahead.
    if (this.time === this.began) this.offers[0] = this.#spot(f.x, f.z, 620, -f.yaw, 88);
    this.on('offer', {});
  }

  #work(dt) {
    const f = this.flight;
    const reached = (t) => Math.hypot(t.x - f.x, t.y - f.y, t.z - f.z) < RING;
    if (!this.job) {
      const got = this.offers.find(reached);
      if (got) {
        const to = this.#spot(f.x, f.z, this.rng.range(1000, 1700) + this.streak * 120, this.rng.range(0, 6.28));
        const dist = Math.hypot(to.x - f.x, to.z - f.z);
        const time = dist / 88 + 16;
        this.job = { to, dist, time, left: time, pay: Math.round(dist / 50) * 10 };
        this.offers = [];
        this.on('pickup', this.job);
      } else if (this.offers.every((o) => Math.hypot(o.x - f.x, o.z - f.z) > 2600)) this.#offer();
      return;
    }
    this.job.left -= dt;
    if (reached(this.job.to)) {
      const pay = Math.round(this.job.pay * this.multiplier + Math.max(0, this.job.left) * 10);
      this.credits += pay;
      this.delivered++;
      this.streak++;
      this.topStreak = Math.max(this.topStreak, this.streak);
      this.charge = 1;
      this.job = null;
      this.on('deliver', { pay, streak: this.streak });
      this.#offer();
    } else if (this.job.left <= 0) {
      this.job = null;
      this.streak = 0;
      this.on('late', {});
      this.#offer();
    }
  }

  #damage(cause, at) {
    if (this.safe > 0) return;
    this.hull--;
    this.heal = 0;
    this.close = 0;
    this.safe = 1.6;
    this.dead = this.hull <= 0;
    this.on('hit', { cause, at, hull: this.hull });
    if (this.dead) {
      this.crashes++;
      this.on('dead', { cause });
    }
  }

  /** Back in the air above the crash, same heading. A lost ship costs the job and the streak. */
  respawn() {
    const f = this.flight;
    const x = avenue(this.city.seed, 0, blockIndex(this.city.seed, 0, f.x)).c;
    this.flight = Object.assign(newFlight(x, 90, f.z, Math.cos(f.yaw) < 0 ? Math.PI : 0), { travelled: f.travelled });
    let y = 90;
    while (this.city.distance(x, y, f.z) < 14 && y < 900) y += 10;
    this.flight.y = y;
    this.clear = { x, y, z: f.z };
    this.hull = HULL;
    this.safe = 2.5;
    this.dead = false;
    this.charge = Math.max(this.charge, 0.5);
    if (this.streak || this.job) this.on('late', { crash: true });
    this.streak = 0;
    this.job = null;
    this.#offer();
  }
}

/** Hands-off flying down an avenue, for the title screen and the tests. */
export function cruise(run) {
  const f = run.flight;
  const { seed } = run.city;
  const i = blockIndex(seed, 0, f.x + PITCH_HALF);
  const road = avenue(seed, 0, i);
  const t = f.travelled;
  const x = road.c + Math.sin(t / 260) * 7;
  const y = 86 + Math.sin(t / 410) * 7;
  const dir = Math.cos(f.yaw) >= 0 ? 0 : Math.PI;
  const off = (x - f.x) * (dir ? -1 : 1);
  const heading = Math.atan2(Math.sin(f.yaw - dir), Math.cos(f.yaw - dir));
  return { x: clamp(heading * 2.2 + clamp(off / 40, -0.5, 0.5), -1, 1), y: clamp((y - f.y) / 34 - f.pitch * 0.4, -0.6, 0.6), boost: false, brake: false };
}
const PITCH_HALF = 160;
