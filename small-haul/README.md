# Small Haul

A phone-first driving game in a tiny, procedurally generated garden. Drive a toy-sized saloon over
grass, dirt, sand and gravel, find lost household things, carry them home on the roof rack, and
spend the coins on upgrades. It has no build step: open `index.html`, or serve this folder.

| File | What it does |
| --- | --- |
| `world.js` | Grows a garden from a seed: eroded hills, dunes, pond, houses, lanes. Also simulates rain, puddles and storm streams. No rendering. |
| `car.js` | Sprung-wheel car physics, grip per surface, water drag, and the upgrade table. No rendering. |
| `models.js` | Every model, built in code: car, finds, houses, plants. |
| `scenery.js` | Ground, water, lawn, sky and rain rendering. |
| `sound.js` | Synthesised sound. |
| `game.js` | Game loop, touch controls, hauling, garage, weather and camera. |
| `three.min.js` | three.js 0.160.1 (MIT), vendored so the game runs offline. |

Controls: slide the left thumb to steer, pedals on the right. On a keyboard: arrows or WASD, space
to skid, G garage, R weather, T reset the car, M mute. Progress is saved in the browser.
