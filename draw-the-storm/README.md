# Draw the storm

A phone-first game, separate from Aeolus. Build a storm out of blocks on a small 3D prairie,
smooth it into a real one, then watch it arrive from a house or a car.

Everything is in `index.html`: plain WebGL 2 and Web Audio, no build step. Open the file to play.

- **Blocks**: a 16 x 10 x 10 grid of cloud, rain, lightning and twister blocks, drawn by a grid walk in `buildFS`.
- **Smoothing**: `build()` turns the blocks into a blurred signed distance volume; `cloudFS` marches
  through it and carves it with tiling 3D noise.
- **Watching**: `sceneFS` draws the landscape, rain on the glass, and the room or car painted by `interior()`.
