# Running the Root Rumble server

One program serves the game page and runs every online match, all on one port.

    npm install
    npm run online        # builds the game and the server, then starts it on http://localhost:5192

While working on the code, `npm run server` starts it from source and serves whatever `npm run build` last put in `dist`.

With Docker:

    docker build -t root-rumble .
    docker run -p 8080:8080 root-rumble

The bundled server is one file, `dist-server/server.mjs`. To move it to another machine, copy that file and the `dist` folder, then run `node server.mjs` there with Node 22 or newer. It needs no `npm install`.

## Settings

All of these are environment variables, and all are optional.

| Name | Default | What it does |
|---|---|---|
| `PORT` | 5192, or 8080 in Docker | Port to listen on |
| `HOST` | 0.0.0.0 | Address to listen on. Use 127.0.0.1 if a proxy or tunnel runs on the same machine |
| `ALLOWED_ORIGINS` | the server's own address | Sites whose pages may connect, separated by commas, such as `https://play.example.com`. `*` lets every site in |
| `TRUST_PROXY` | off | How to find a visitor's real address behind a proxy. See below |
| `MAX_ROOMS` | from cores and memory | Gardens open at once. The default is 4 per core, or fewer if memory is short |
| `MAX_PEOPLE` | 60 per garden, 2000 at most | People connected at once |
| `MAX_PER_ADDRESS` | 40 | Connections from one address |
| `SEATS_PER_ADDRESS` | 12 | Seats one address may hold in one garden, people who dropped out included |
| `GARDENS_PER_ADDRESS` | 3 | Gardens one address may have open |
| `LATE_LIMIT` | 9 | Milliseconds. When a tenth of all snapshots go out this late, no new gardens open until things calm down. Shared cloud processors jitter, so use about 25 there |
| `DIST` | dist | Folder with the built game |
| `LOG` | on | `0` turns the log off |
| `SPARE_WORKERS` | 1 | Threads kept ready so a match starts at once |
| `WORKERS` | on | `0` runs every match in one thread, for debugging only |
| `PACE` | 1 | Length of the breaks between rounds. 0.3 is handy for testing |

## Putting it on the internet

Browsers need HTTPS on a public page, and this server speaks plain HTTP. Put a proxy or tunnel in front of it to add HTTPS.

Set `TRUST_PROXY` when you do. Otherwise every visitor seems to come from the proxy's address, and the server skips its per-address limits because it cannot tell people apart. Never set it when there is no proxy, because then visitors can make up their address.

- Caddy: `reverse_proxy 127.0.0.1:5192` is enough. Use `TRUST_PROXY=1`.
- Cloudflare Tunnel: use `TRUST_PROXY=cf-connecting-ip`.
- Railway: use `TRUST_PROXY=x-real-ip`.
- nginx: use `TRUST_PROXY=1` and these lines. Without the `Host` line the server refuses every player, because the page and the server seem to have different names.

      location / {
        proxy_pass http://127.0.0.1:5192;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
      }

A number means how many proxies stand in a row. A name means the header that carries the address.

If the page loads but nobody can connect, look for `"why":"origin"` in the log and add your site to `ALLOWED_ORIGINS`.

### Railway

People play the live game inside Console, at https://gameplane.dev/play/root-rumble/.

The game also has a Railway service of its own, `root-rumble`, which is switched off. It is not connected to this repo, so a push does not start it. To bring it back, run `npx @railway/cli up`, or add a `source` to `.railway/railway.ts` and apply it.

`.railway/railway.ts` holds the build and health check settings. After changing it, run `npx @railway/cli config plan`, then `npx @railway/cli config apply`. Limits such as `MAX_ROOMS` are variables on Railway.

Measured there with 10 full gardens (240 people): 850 MB of memory, 15 Mbit/s out, and brief hiccups when all ten matches start at once. It is set to `MAX_ROOMS=10` and `LATE_LIMIT=25`.

Run one copy. Gardens live in memory, so two copies behind one address would split friends up. A restart ends the running matches. Players see a message and their browsers reconnect by themselves, but they have to open or join a garden again. Restart between matches when you can.

## What size of machine

Each running match has its own thread, because building a level can block a thread for 0.2 seconds. Without that, one garden's new round makes every other garden stutter.

Measured with `scripts/loadtest.ts` on a fast desktop processor, 24 people per garden:

| Gardens | People | Snapshots late by, 99% under | Memory | Processor | Upload |
|---|---|---|---|---|---|
| 1 | 24 | 2.0 ms | 180 MB | 5% of a core | 1.6 Mbit/s |
| 5 | 120 | 1.9 ms | 516 MB | 19% | 7.8 Mbit/s |
| 10 | 240 | 1.8 ms | 839 MB | 36% | 15.5 Mbit/s |
| 20 | 480 | 2.0 ms | 1641 MB | 69% | 29.8 Mbit/s |

Held to a single core, 4 gardens stayed under 4.1 ms. Six on a core that was busy with other work reached 11 ms, so the default stops at 4 per core. Cheap cloud cores can be much slower than this one. Run the load test on yours before a big night:

    npx tsx scripts/loadtest.ts --rooms 4 --seconds 45

The server also protects itself. When snapshots start going out late (see `LATE_LIMIT`) or the socket thread is over 80% busy, it opens no new gardens until things calm down. Gardens that are already open carry on.

## Keeping an eye on it

`/healthz` returns the number of people, gardens and matches, how late snapshots are, and whether the server is full. It answers 503 while shutting down.

The log has one JSON object per line and a `stats` line every minute. It holds no names, addresses or garden codes. The lines worth an alert are `game_crash` and `uncaught`. A crashed match sends its garden back to the lobby and leaves the others alone. `corrected` counts positions the server overruled, by reason. A few are normal.

## House rules

- The person who opens a garden with a code is its host. If the host drops out, somebody else takes over after 15 seconds, and the host gets the job back on return.
- A dropped player keeps the seat for 60 seconds. A bot plays for them after 2.5 seconds of silence. In a garden without bots their
  vegetable stands still instead, and it is out after 20 seconds.
- Open gardens have no host and start by themselves after 20 seconds.
- A garden holds 60 people and 24 play at a time. Whoever has waited longest plays next.
- A person the host throws out cannot come back to that garden. The server also blocks other faces from the same address for 10 minutes, unless they sat in the garden before or somebody still in it shares the address.
- The person who opened a garden cannot be thrown out of it, even if somebody else minds it while they are away.
- When a garden is full, a newcomer gets the seat of whoever has been gone longest. When the server is full, a garden everybody has left makes room for a new one.
- Open gardens send people off who touched nothing for two games in a row.
- A modified client can still ignore knockbacks and stay in the air for a few seconds. It cannot win that way: checkpoints, falls and finishes are checked here.
