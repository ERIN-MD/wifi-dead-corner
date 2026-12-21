# The Dead Corner — Why Your Wi-Fi Dies in One Room

An interactive explorable about Wi-Fi propagation. Drag a router around a floor plan, change the walls, and watch one corner of the house fall into a dead zone — then work out why, and fix it.

## What it is

A single-page, dependency-free explorable in five stages:

1. **Place the router** — drag it around the floor plan and watch the coverage map update in real time.
2. **Build walls** — add drywall, brick, and concrete segments and see the shadow each one carves out of the signal.
3. **Switch bands** — compare 2.4 GHz and 5 GHz coverage, and see why the faster band dies first.
4. **See multipath** — overlay the interference ripple that creates pockets of weak signal even without walls.
5. **Meet the neighbors** — place routers on channels 1, 6, and 11 and watch overlapping channels eat into your usable coverage.

## Run it

No build step, no dependencies. Serve it with any static server, e.g. `python3 -m http.server`, or just open `index.html` directly in a browser.

## How the model works

Received signal strength at any point is computed as:

`dBm = tx_power − 20·log10(distance) − wall_loss`

- **Distance loss**: the distance term of the free-space path loss formula, `20·log10(d)`.
- **Wall losses**: each wall crossed by the straight ray subtracts a fixed amount — drywall 3 dB, brick 8 dB, concrete 15 dB.
- **5 GHz penalty**: the 5 GHz band takes extra loss per meter and per wall, which is why it's fast in the same room and gone two rooms away.
- **Multipath ripple**: a sinusoidal term simulates constructive and destructive interference from reflections. The wavelength is scaled up well beyond the real ~12.5 cm (2.4 GHz) / ~6 cm (5 GHz) so the pattern is actually visible on screen.
- **Neighbors**: 2.4 GHz channels overlap each other; only 1, 6, and 11 are mutually non-overlapping. A neighbor on (or near) your channel raises the noise floor and shrinks usable coverage.

## Simplifications

- Everything happens on a 2D floor plan — no ceilings, no upstairs.
- Rays travel in straight lines; reflections are only suggested by the ripple overlay, not actually traced.
- Wall losses are flat per-material numbers, not frequency- or angle-dependent.
- Real homes vary — furniture, appliances, antenna orientation, and construction all matter. Treat the map as a qualitative sketch, not a site survey.

## Files

- `index.html` — page structure and stage layout
- `styles.css` — layout and theming
- `app.js` — simulation, rendering, and interaction

## Status

**DRAFT prototype.** Copy and code still need to be reviewed and edited by the author before submission. The numbers are illustrative; the model is a teaching aid, not an engineering tool.
