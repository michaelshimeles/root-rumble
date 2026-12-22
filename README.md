# Root Rumble

A party platformer for the browser. 24 root vegetables stampede through a giant garden and farmhouse kitchen. Each round some get composted, and the last one standing is Top Crop.

Play solo against 23 bots, or online with up to 60 people in a garden, 24 at a time. The characters, levels, music and art are original, and all of it is generated in code, so there are no asset files.

## Play

    npm install
    npm run dev        # http://localhost:5190

| Action | Keyboard and mouse | Gamepad |
|---|---|---|
| Run | WASD or arrows | Left stick |
| Look | Click, then move the mouse | Right stick |
| Jump (hold to flutter) | Space | A |
| Dive (also tackles) | E, F or left click | X or B |
| Plant (shrugs off hits) | Shift or right click | RT or RB |
| Pause | Esc or P | Start |

Touch screens get an on-screen stick and buttons.

## Play online

    npm run online     # builds everything, then http://localhost:5192

Press "Play online", create a garden, and share the link or the 5-letter code. Bots fill the empty places. People who come late watch and play the next game. Streamer mode in the garden hides the code, and can swap strangers' names for made-up ones.

Friends need to reach your computer or a server you host. [server/README.md](server/README.md) covers hosting, settings and limits. While developing, run `npm run server` next to `npm run dev`.

| Online | Keyboard | Gamepad |
|---|---|---|
| Emotes | 1 to 6 | D-pad |
| Watch somebody else | Q and E | LB and RB |

## Levels

- Races: Sprinkler Sprint, Rolling Pin Alley, Windmill Heights, Pond Hoppers, Breakfast Blitz
- Survival: Salad Spinner, Whack Patch
- Points: Sunbeam Scramble
- Finals: Soup's On, Beanstalk Bolt

## Code

- `src/physics`: character controller, colliders, world step (fixed 60 Hz, deterministic)
- `src/kit`: level builder and obstacle parts
- `src/levels`: one file per level
- `src/bots`: bot AI
- `src/game`: tournament flow, rounds, camera, input
- `src/net`: online play on the player's side. [NET.md](NET.md) explains the design
- `server`: the game server, which runs every online match and decides the results
- `src/view`, `src/env`, `src/fx`, `src/audio`, `src/ui`: characters, scenery, particles, sound, interface

To add a level, copy a file in `src/levels`, then list it in `src/levels/index.ts`.

## Checks

    npm test                           # physics, rounds, netcode, server and abuse tests
    sh scripts/simall.sh --seeds 2     # bots play every level headless
    npm run build && npm run preview   # then, in another terminal:
    node scripts/e2e.mjs harvest       # or controls, screens, saves, win
    npx tsx scripts/netsim.ts pond --lag 120 --jitter 60   # online play with a bad connection
    PORT=5193 PACE=0.4 npm run server  # then, in another terminal:
    node scripts/e2e-online.mjs 5193   # two browsers play a match
    node scripts/e2e-online-rough.mjs 5193 kick   # or offline, podium, watch, pause, tabs

Handy URLs: `?level=pond` plays one level, `&bots=5` sets the crowd size, `&auto` lets a bot drive you.
