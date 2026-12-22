# ROOT RUMBLE: build brief for every agent

An ORIGINAL browser party-platformer. 24 squishy root vegetables ("rootlings") stampede through a giant garden and farmhouse
kitchen. Each round some get "composted"; the last one is Top Crop. Single player with bots.

## Originality (hard rule)
Do not copy any existing game: no names, characters, costumes, level layouts, logos, UI layouts, sounds or tunes from Fall Guys or
anything else. No bean/pill people with a face window, no crowns, no pink/cyan inflatable look, no hexagon-tile floors, no
"which door is real" walls, no tail stealing. Everything comes from OUR world: vegetables, garden tools, farmhouse kitchen, golden hour.

## Look
Warm golden-hour light, chunky rounded toy shapes, earthy saturated colours from `src/art/palette.ts`. Scale: rootlings are 1.4 m tall
and the world is GIANT around them (a rolling pin is a 14 m log). Everything is procedural three.js. No downloaded assets, no network.

## Hard constraints
- Edit ONLY the files you own (listed in your task). Everybody works in this one directory at the same time. No git commands.
- Need something changed in a file you do not own? Work around it and put it in your final report.
- Keep exported names and signatures that other files use. Adding optional things is fine.
- `src/physics`, `src/kit`, `src/levels`, `src/bots`, `src/game/round.ts` must run headless in Node: no DOM or canvas at import or build
  time (guard with `typeof document !== 'undefined'`), no Math.random (use `b.rng`), motion is a function of level time.
- Comments: short and only where the reason is not obvious.

## Units and movement (see TUNE in src/physics/character.ts)
Metres, y up, races run toward -z. Run 8 m/s. Jump rises 2.2 m and clears 6 m flat; holding jump while falling "flutters" (leaf
helicopter) for another 0.5 s, up to ~9 m. Dive lunges. Plant (hold) = 1.2 s immune to knocks. Comfortable gap 3.5-4.5 m, hard 5.5 m,
over 6.5 m needs flutter. Steps up to 1.6 m are fine. Ramps under 35 degrees. Lanes 8-16 m wide so 24 can fit; pinch points are fun
but give two routes.

## Tools (run from the root-rumble directory)
- `npx tsc --noEmit 2>&1 | grep <yourfile>`: others may be mid-edit; only your files must be clean.
- `npx tsx scripts/sim.ts <level> --seeds 3 [--trace]`: headless playtest with 24 bots, prints finish times and fall hot spots.
- Dev server is ALREADY running on http://localhost:5190 . Do not start or kill servers on that port.
- `node scripts/shot.mjs "level=<id>&fast&auto" .artifacts/<you>/x.png --at 3,8,15` then Read the PNGs and look hard at them. URL params:
  `level=`, `fast` (skip intro), `auto` (a bot drives the player), `bots=0..23`, `seed=`, `speed=`. `window.__app` is the App for --eval.
  This box renders in software, so ignore low fps; judge cost by draw calls and triangles.
- Budget at 1080p on a laptop: under 350 draw calls and 700k triangles for a whole scene with 24 rootlings.

## Done means
You ran it, you looked at screenshots from several angles (or sim output), fixed what looked bad, and your files typecheck.
Final report under 150 words: what you built, evidence (numbers), known problems, requests for other files.
