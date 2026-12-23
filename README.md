# Cyberpunked

Fly a weathered twin-engine ship through an endless neon city at sunset. It runs in the browser on Three.js.

![The ship banking over a highway between neon towers, with the sun behind the skyline](docs/screenshot.jpg)

The city, ship, signs, music and sound effects are all generated in code. There are no model, image or audio files.

## Run it

```bash
npm install
```

```bash
npm run dev
```

`npm run build` writes a static site to `dist/`. `npm run build:single` writes the whole game to one file, `dist-single/index.html`, which opens with a double-click.

## Play

| | Keyboard and mouse | Touch | Gamepad |
|---|---|---|---|
| Steer | WASD, arrows or mouse | Drag | Left stick |
| Boost | Hold Space, Shift or click | Boost button | A or right trigger |
| Roll | Q and E, or right-click | Double-tap a side | Bumpers |
| Pause | P or Esc | Pause button | Start |

- Anything edged in red light and warning stripes can hit you, and so can traffic and lasers. Three hits end the run.
- Pass close to a hazard to raise your multiplier, up to x8, and to charge the boost. The multiplier runs out if you play safe.
- Teal cells charge the boost and mark a line to the next gap. Green crosses repair the hull.
- Boosting doubles the points you earn for distance. A roll slips past a laser.

Add `?seed=42` to the address to fly the same course every time.

## How it fits together

| File | What it does |
|---|---|
| `src/path.js` | The corridor: a fixed curve that everything is placed along |
| `src/course.js` | Lays obstacles and pickups, and guarantees a reachable gap |
| `src/flight.js`, `src/rules.js` | Ship handling, collisions and scoring |
| `src/city.js`, `src/signs.js`, `src/materials.js` | Buildings, neon and their shaders |
| `src/ship.js`, `src/cars.js`, `src/obstacles.js` | Models |
| `src/sky.js`, `src/env.js`, `src/post.js` | Sky, haze, motion blur, bloom and colour grade |
| `src/main.js` | The loop, the camera and the menus |

The first three rows have no rendering code, so the tests can fly the real course. One of them sends an autopilot, limited to the player's own controls, 30 km down each of 25 seeds and fails if it is ever hit:

```bash
npm test
```

Resolution adjusts itself to hold the frame rate. The game also honours the system's reduced-motion setting.
