# Cyberpunked

Fly a weathered twin-engine ship anywhere you like over an endless neon city at sunset. It runs in the browser on Three.js.

![The ship above an expressway, with neon signs and ad screens on dark towers, and traffic below](docs/screenshot.jpg)

![The same city from the aerial view, with lit streets full of cars between the towers](docs/aerial.jpg)

There is no route and no edge. Dive between the towers, follow the traffic, skim the river, or climb and look down on all of it. The city is busy without you: road and air traffic, trains, police chases, airships, crowds with umbrellas, birds, fireworks, giant ad screens and hologram fish.

The city, ship, music and sound effects are generated in code. The ads for things nobody sells are made from public-domain art and NASA pictures, listed in [CREDITS.md](CREDITS.md).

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
| Slow down | Hold F or X | Slow button | B or left trigger |
| Change view: chase, aerial, nose | V or C | View button | Y |
| Zoom the aerial view | Mouse wheel | | |
| Barrel roll | Q and E, or right-click | Double-tap a side | Bumpers |
| Pause | P or Esc | Pause button | Start |

- Jobs are optional. Fly through an amber beacon to pick up a package, then reach the teal one before the clock runs out.
- Each delivery in a row raises the pay, up to eight times. Being late or losing the ship ends the streak.
- Flying fast and close to buildings or traffic pays a little and charges the boost.
- Shallow scrapes only slow you down. Three hard hits lose the ship, and you start again in clear air nearby.

Add `?seed=42` to the address for a different city. The same number always builds the same one.

## How it fits together

| File | What it does |
|---|---|
| `src/plan.js` | The city plan: streets, river, districts and every solid, worked out from the seed one block at a time |
| `src/flight.js`, `src/rules.js` | Ship handling, collisions, jobs and scoring |
| `src/traffic.js` | Where every vehicle is at any moment |
| `src/city.js`, `src/batch.js` | Builds the blocks around you, in three levels of detail |
| `src/materials.js`, `src/facade.js`, `src/signs.js`, `src/ads.js` | Building, street, neon and ad-screen shaders and their textures |
| `src/vehicles.js`, `src/ship.js`, `src/effects.js` | Traffic, trains, airships, people, birds, the ship, sparks and beacons |
| `src/sky.js`, `src/topo.js`, `src/env.js`, `src/post.js` | Sky, sun shafts, haze, motion blur, bloom and colour grade |
| `src/main.js` | The loop, the cameras and the menus |

The first three rows have no rendering code, so the tests can fly the real city:

```bash
npm test
```

The game picks a level of detail from the graphics card, then adjusts resolution and view distance to hold the frame rate. It also honours the system's reduced-motion setting.

For screenshots and debugging, `?manual=1` freezes the clock and exposes `window.game`. `?debug=1` exposes it while the game runs.
