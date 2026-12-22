# Small Haul

A first-person trucking game for phones and desktops. You sit in the cab of a six-wheeled truck in a wilderness that never ends and is never the same twice. Open `index.html` in a browser; there is nothing to build or install.

## What you do

- **Haul freight.** Park at your yard, a sawmill, quarry, farm, logging camp or drill site and take a job. Long hauls, heavy loads and fragile loads pay more. Knocks and rollovers damage the freight, and you are paid for what arrives.
- **Get through.** Rain turns the tracks to mud, storms fill streams, floods raise the lakes. A wheel that spins digs itself in. Low gear gives slow, strong, steady pull.
- **Winch yourself out.** With a winch fitted, hook on to a tree or boulder and hold *Reel in*. The best one carries its own ground anchor.
- **Sleep in the truck.** Days and nights pass and you get tired. Park, press *Sleep*, and climb into the bunk behind the seats. Drive on too long and your eyes close by themselves.
- **Watch the fuel.** Pumps are free at your own yard and cost a few coins elsewhere.
- **Upgrade.** Winch, tyres, differential locks, engine, intake, exhaust, suspension, wheels, cargo bed, bunk, tank, snorkel and lights. Every one changes how the truck drives and how it looks.

## Controls

| | Phone | Keyboard |
|---|---|---|
| Steer | Slide left thumb | A / D or arrows |
| Go, brake and reverse | Pedals | W / S or arrows |
| Look around | Drag the view | Drag with the mouse |
| Low gear | *Low gear* | Q |
| Winch, unhook | *Winch*, hold *Reel in*, *Unhook* | E (hold), X |
| Sleep | *Sleep* | Z |
| Jobs and workshop | Button when parked | G |
| See or abandon your freight | Tap the freight icons | J |
| Cab or outside view | Camera button | V |
| Change the weather | Sky button | R |

Progress is kept in the browser.

## Files

- `world.js` grows the land in tiles, in background workers: hills worn by rain, tracks, streams, lakes, forest and places. It also runs the water.
- `truck.js` is the driving: springs, load, mud, differentials, the winch cable, rolling over.
- `models.js` builds every model from code: truck, cab interior, freight, buildings, trees.
- `scenery.js` has the ground, water, forest, sky, rain and windscreen shaders.
- `game.js` ties it together: jobs, sleep, day and night, weather, camera, controls.
- `sound.js` makes all the sound.
- `three.min.js` is [three.js](https://threejs.org) r160 (MIT).

An earlier version of this game, with a small car in a garden, is in the history at commit `27006f6`.
