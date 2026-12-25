# Online play: how it works

- `server/` runs every match headless with the same `Round`, levels and bots as single player. It alone decides who is safe or out.
- A client simulates only its own rootling (`MirrorRound`, `src/net/mirror.ts`), so input has no lag, and reports it 30 times a second.
  The server sanity-checks reports (`server/apply.ts`). Everyone else, bots included, is `remote`: projected from 20 Hz snapshots to the present.
- Obstacles run from a shared clock. Both sides build the level from the same seed and step the same ticks. Only state that depends on
  who stood where must be sent: register it with `b.sync(get, set)` (see `src/kit/level.ts`, examples in `src/kit/parts.ts`).
- Dives are judged by whoever simulates the diver (`World.onTackle`), then sent through the server to the victim.
- A silent or departed player is played by a bot until it returns. Late joiners fast-forward the level and watch.
- With `fill: 0` there are no bots at all: a silent player's body stands still (`Round.toIdle`), and whoever leaves or stays away for
  20 s is out (`Round.leave`). Such a garden needs two people to start, and quick play keeps the two kinds of open garden apart.
- A page that is refreshed during a race builds it from the start line, so it asks the server where it is (`where`) before it reports.

| File | Job |
|---|---|
| `src/net/protocol.ts` | messages and binary layout; bump `VERSION` on change |
| `src/net/client.ts` | socket, session resume, clock sync, `?lag=80&jitter=30` for testing |
| `src/net/match.ts`, `mirror.ts`, `ghost.ts` | one online round on a client; ghosts are everyone simulated elsewhere |
| `src/net/online.ts` | glue: lobby state, `OnlineView`, `OnlineHooks` |
| `server/hub.ts`, `room.ts` | people, rooms, sockets |
| `server/pool.ts`, `worker.ts`, `game.ts`, `apply.ts` | each match in its own worker thread; tournaments and report validation |
| `server/http.ts`, `config.ts`, `stats.ts` | static files, settings, health; see `server/README.md` |

Test: `npx tsx scripts/netsim.ts <level|harvest> --lag 60 --jitter 20` (virtual time, seconds to run) and
`PORT=5193 PACE=0.4 npx tsx server/index.ts` plus `node scripts/e2e-online.mjs 5193` (real browsers, needs `npm run build`).

## Rules for agents (on top of SWARM.md, which still applies: original game, own files only, no git)
- This machine is busy with other people's work. Keep each command to about a minute, run independent checks side by side, at most
  8 processes. Only stop processes you started. Use your own port for a server (listed in your task) and stop it when done.
- Single player must keep working exactly as before.
