<p align="center"><img src="docs/images/logo.png" alt="Root Rumble" width="440"></p>

<p align="center">A party platformer for the browser.<br>24 root vegetables go in. One Top Crop comes out.</p>

<p align="center">
  <a href="https://gameplane.dev/play/root-rumble/"><b>Play it now</b></a> |
  <a href="#levels">Levels</a> |
  <a href="#controls">Controls</a> |
  <a href="#run-it-yourself">Run it yourself</a>
</p>

<p align="center"><img src="docs/images/play.gif" alt="Hopping lily pads, bouncing up pancakes and fighting over a sunbeam" width="720"></p>

You are a root vegetable in a giant garden and farmhouse kitchen. A tournament has four rounds, and the field shrinks from 24 to 16, 9, 5 and then 1. Everybody who falls behind gets composted.

Play solo against 23 bots, or online with friends. It runs in a browser tab with a keyboard and mouse, a gamepad or a touch screen.

## Levels

<table>
<tr>
<td width="50%" valign="top"><img src="docs/images/sprinkler.jpg" alt="Sprinkler Sprint"><br><b>Sprinkler Sprint</b> (Race)<br>Flowerpots, water jets and melons rolling downhill.</td>
<td width="50%" valign="top"><img src="docs/images/rollingpin.jpg" alt="Rolling Pin Alley"><br><b>Rolling Pin Alley</b> (Race)<br>Run along the rolling pins. Butter is fast, jam is slow.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/windmill.jpg" alt="Windmill Heights"><br><b>Windmill Heights</b> (Race)<br>A 47 m climb over grain belts, gears and turning sails.</td>
<td width="50%" valign="top"><img src="docs/images/pond.jpg" alt="Pond Hoppers"><br><b>Pond Hoppers</b> (Race)<br>Lily pads sink under a crowd. The frogs have long tongues.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/breakfast.jpg" alt="Breakfast Blitz"><br><b>Breakfast Blitz</b> (Race)<br>Toasters throw you across the table. Pancakes bounce.</td>
<td width="50%" valign="top"><img src="docs/images/salad.jpg" alt="Salad Spinner"><br><b>Salad Spinner</b> (Survival)<br>The floor spins, then drops away piece by piece.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/whack.jpg" alt="Whack Patch"><br><b>Whack Patch</b> (Survival)<br>You are the mole. Watch for the shadows of the spades.</td>
<td width="50%" valign="top"><img src="docs/images/sunbeam.jpg" alt="Sunbeam Scramble"><br><b>Sunbeam Scramble</b> (Points)<br>Stand in the light to score. Push others out of it.</td>
</tr>
<tr>
<td width="50%" valign="top"><img src="docs/images/soup.jpg" alt="Soup's On"><br><b>Soup's On</b> (Final)<br>Crackers go soggy while the soup rises.</td>
<td width="50%" valign="top"><img src="docs/images/beanstalk.jpg" alt="Beanstalk Bolt"><br><b>Beanstalk Bolt</b> (Final)<br>A 54 m climb. The first to the golden watering can wins.</td>
</tr>
</table>

## Play online

<img src="docs/images/online.jpg" alt="An online race with name tags and emotes">

Press "Play online", create a garden, and share the link or the 5-letter code. A garden holds 60 people and 24 play at a time. The rest watch and get the next turn.

Bots fill the empty places. Switch them off with the Bots switch, before Quick play or in your garden, and only real people play. It then takes two to start.

If your connection drops, your seat is kept for a minute. A bot plays for you until you are back. Without bots your vegetable stands still, and it is out after 20 seconds.

| Your garden | Your vegetable |
|---|---|
| <img src="docs/images/garden.jpg" alt="The garden lobby with a code to share"> | <img src="docs/images/wardrobe.jpg" alt="The wardrobe with eight vegetables"> |

Streaming? Turn on streamer mode in the garden. It hides the code, and it can swap strangers' names for made-up ones.

## Controls

| Action | Keyboard and mouse | Gamepad |
|---|---|---|
| Run | WASD or arrows | Left stick |
| Look | Click, then move the mouse | Right stick |
| Look straight ahead | Q | Click the right stick |
| Jump | Space. Hold it to flutter down | A |
| Dive, which also tackles | E, F or left click | X or B |
| Plant, which shrugs off hits | Shift or right click | RT or RB |
| Emotes (online) | 1 to 6 | D-pad |
| Watch somebody else | Q and E | LB and RB |
| Pause | Esc or P | Start |

Touch screens get a stick and buttons, and you drag to look around. In a race the view also comes round by itself to where you are running. Phones show more of the course on their side. On Android the game hides the browser's bars, and you can switch that off in Settings.

## Run it yourself

You need Node 22 or newer.

```sh
npm install
npm run dev       # solo, on http://localhost:5190
npm run online    # solo and online, on http://localhost:5192
```

To work on online play, run `npm run server` next to `npm run dev`. The server hands out whatever `npm run build` last produced.

These addresses save time while building levels:

- `?level=pond` starts one level.
- `?level=pond&bots=5` sets the size of the crowd.
- `?level=pond&auto` lets a bot drive.

The live game runs inside Console. [server/README.md](server/README.md) covers hosting, settings and limits.

## How it is built

TypeScript and three.js, with a Node server. Code generates all the art, music and sound. The only image files in the repo are the ones on this page.

| Folder | What is in it |
|---|---|
| `src/physics` | Character controller and collisions, at a fixed 60 steps a second |
| `src/kit` | Level builder and obstacle parts |
| `src/levels` | One file per level |
| `src/bots` | Bot AI |
| `src/game` | Tournaments, rounds, camera and input |
| `src/net` | Online play on the player's side. [NET.md](NET.md) explains the design |
| `src/view`, `src/env`, `src/art`, `src/fx` | Characters, scenery, props and particles |
| `src/audio`, `src/ui` | Sound and menus |
| `server` | Runs every online match and decides the results |

To add a level, copy a file in `src/levels` and list it in `src/levels/index.ts`.

## Checks

```sh
npm test                          # physics, rounds, netcode, server and cheating
sh scripts/simall.sh --seeds 2    # bots play every level, without graphics
npx tsx scripts/netsim.ts pond --lag 120 --jitter 60    # online play on a bad connection
```

The browser checks need Chromium once (`npx playwright install chromium`) and a running server:

```sh
npm run build && npm run preview          # in one terminal
node scripts/e2e.mjs harvest              # in another. Also: controls, screens, saves, win

PORT=5193 PACE=0.4 npm run server         # in one terminal
node scripts/e2e-online.mjs 5193          # in another: two browsers play a match
node scripts/e2e-online-rough.mjs 5193 kick    # Also: offline, podium, watch, pause, tabs
node scripts/e2e-people.mjs 5193               # bots switched off, and a refresh in the middle of a race
```
