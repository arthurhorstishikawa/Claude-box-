# Small Haul

A phone-first driving game in tiny, procedurally generated gardens that go on for ever. Drive a toy-sized saloon over
grass, dirt, sand and gravel, find lost household things, carry them home on the roof rack, and
spend the coins on upgrades, including a diesel engine, intakes and exhausts. Storms can turn into
floods that rise out of the ponds, cover the low ground and drain away again. Watch the fuel: pumps are
marked on the map, home fills up for free, and running dry costs a tow. It has no build step: open `index.html`, or serve this folder.

| File | What it does |
| --- | --- |
| `world.js` | Grows one garden at a time from a seed: eroded hills, dunes, pond, houses, lanes, streams. Neighbours meet at their edges, and nine are kept around the car. Runs in background workers. Also simulates puddles, streams and floods. No rendering. |
| `car.js` | Sprung-wheel car physics, grip per surface, water drag, and the upgrade table. No rendering. |
| `models.js` | Every model, built in code: car, finds, houses, plants. |
| `scenery.js` | Ground that follows the camera, water, lawn, smoke, sky and rain, and what stands in each garden. |
| `sound.js` | Synthesised sound. |
| `game.js` | Game loop, touch controls, hauling, fuel, garage, weather and camera. |
| `three.min.js` | three.js 0.160.1 (MIT), vendored so the game runs offline. |

Controls: slide the left thumb to steer, pedals on the right. On a keyboard: arrows or WASD, space
to drift (or hold both pedals), G garage, R weather, T reset the car, M mute. Progress is saved in the browser.
