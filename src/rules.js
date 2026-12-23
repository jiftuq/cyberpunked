/** One run: flight, collisions, scoring. No rendering, no DOM. */
import { Course, clearance, obstacleD } from './course.js';
import { newFlight, stepFlight, startDash, SHIP } from './flight.js';

export const HULL = 3;
const COMBO_TIME = 7;
const MAX_COMBO = 8;
const NEAR = 4.2;

export class Run {
  /** @param on called with (event, data) for near, cell, repair, hit, scrape and dead */
  constructor(seed, on = () => {}) {
    this.course = new Course(seed);
    this.flight = newFlight(0);
    this.on = on;
    this.score = 0;
    this.combo = 1;
    this.comboLeft = 0;
    this.charge = 0.35;
    this.hull = HULL;
    this.safe = 0;
    this.near = 0;
    this.cells = 0;
    this.topCombo = 1;
    this.scrapeFor = 0;
    this.boosting = false;
    this.dead = false;
    this.course.extend(1800);
  }

  step(input, dt) {
    if (this.dead) return;
    const f = this.flight;
    const from = f.d;

    // Boost needs a little charge to light, then runs until the tank is dry.
    this.boosting = Boolean(input.boost) && this.charge > (this.boosting ? 0 : 0.08);
    if (this.boosting) this.charge = Math.max(0, this.charge - dt * 0.26);

    stepFlight(f, { x: input.x, y: input.y, boost: this.boosting }, dt);
    this.score += (f.d - from) * 0.1 * this.combo * (this.boosting ? 2 : 1);

    if (this.comboLeft > 0) {
      this.comboLeft -= dt;
      if (this.comboLeft <= 0) this.combo = 1;
    }
    this.safe = Math.max(0, this.safe - dt);

    this.#scrape(dt);
    this.#collide(from);
    this.#collect(from);
    this.course.extend(f.d + 1800);
  }

  dash(dir) {
    return !this.dead && startDash(this.flight, dir);
  }

  get comboFraction() {
    return this.combo > 1 ? this.comboLeft / COMBO_TIME : 0;
  }

  #raise() {
    this.combo = Math.min(MAX_COMBO, this.combo + 1);
    this.topCombo = Math.max(this.topCombo, this.combo);
    this.comboLeft = COMBO_TIME;
  }

  #scrape(dt) {
    if (!this.flight.scraping) {
      this.scrapeFor = Math.max(0, this.scrapeFor - dt);
      return;
    }
    this.on('scrape', { side: this.flight.scraping });
    this.scrapeFor += dt;
    if (this.scrapeFor > 1.1) {
      this.scrapeFor = 0;
      this.#damage('wall', { x: this.flight.scraping });
    }
  }

  #collide(from) {
    const f = this.flight;
    for (const o of this.course.obstacles) {
      if (o.passed) continue;
      let past = true;
      let closest = Infinity;
      for (const b of o.boxes) {
        const dz = b.dz ?? 0;
        // Relative to the ship before and after this step, so nothing tunnels through.
        const a0 = obstacleD(o, from) + dz - from;
        const a1 = obstacleD(o, f.d) + dz - f.d;
        const reach = o.hz + SHIP.hz;
        if (a1 > -reach) past = false;
        if (a0 >= -reach && a1 <= reach) {
          const c = clearance(b, f.x, f.y);
          b.closest = Math.min(b.closest ?? Infinity, c);
          if (c < 0 && !o.hit) {
            // A roll slips a wing past a laser.
            if (o.kind === 'laser' && f.dash > 0) continue;
            o.hit = true;
            this.#damage(o.kind, b);
          }
        }
        closest = Math.min(closest, b.closest ?? Infinity);
      }
      if (past) {
        o.passed = true;
        if (!o.hit && closest < NEAR) {
          this.near++;
          this.#raise();
          const points = 100 * this.combo;
          this.score += points;
          this.charge = Math.min(1, this.charge + 0.12);
          this.on('near', { points, combo: this.combo });
        }
      }
    }
  }

  #collect(from) {
    const f = this.flight;
    for (const p of this.course.pickups) {
      if (p.taken || p.d > f.d + 3 || p.d < from - 6) continue;
      if (Math.abs(p.x - f.x) > 8 || Math.abs(p.y - f.y) > 5.5) continue;
      p.taken = true;
      if (p.kind === 'repair') {
        this.hull = Math.min(HULL, this.hull + 1);
        this.score += 250;
      } else {
        this.cells++;
        this.score += 25 * this.combo;
        this.charge = Math.min(1, this.charge + 0.045);
        if (this.combo > 1) this.comboLeft = Math.min(COMBO_TIME, this.comboLeft + 0.8);
      }
      this.on(p.kind, p);
    }
  }

  #damage(cause, box) {
    if (this.safe > 0) return;
    this.hull--;
    this.combo = 1;
    this.comboLeft = 0;
    this.safe = 1.9;
    this.flight.speed *= 0.62;
    this.dead = this.hull <= 0;
    this.on('hit', { cause, box, hull: this.hull });
    if (this.dead) this.on('dead', { cause });
  }
}
