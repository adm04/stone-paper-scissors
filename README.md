# Stone Paper Scissors

Stone paper scissors for 2 to 10 friends, with soft opal hands in Three.js. One player creates a room and sends the link; everyone else opens it and plays.

**Play it:** https://stone-paper-scissors-adm.vercel.app

- **Two players:** a face-off, one point per win.
- **Three to ten:** hands in a circle, one point for every player you beat. Each round has a 20 second timer, and a tie for first plays on.
- **Practise:** play against the computer.
- **Quick rounds:** once the hands are shown, tap a move to lock it in for the next round, or tap the screen after the result to move on. In a room, the next round starts at once when everyone taps; otherwise it waits until the finish has had time to play.
- **Quick messages:** ggs, ggwp, lol, sed :'( and emoji during a match.
- **Finishing moves:** scissors slice the whole page, paper swallows it, wraps up the stone and goes in the dustbin, stone shatters the other hand and the screen with it.
- **Home:** swipe between the cards, tap one to open it. The ring of dots shows which card you're on. The 3D hand leans towards the mouse, spins when dragged and changes pose when tapped.
- **Backgrounds:** Moon garden, Flower garden, Volcano, Underwater, Beach, Cave and Crowd. Each player picks their own. A rough picture shows first and sharpens in place, and the last few stay ready.
- **Monthly competition:** join by name from the Competition card. From then on your matches with friends count, medals go to the top three, and a new competition starts every month (UTC). The trophy on the home screen shows the leaderboard. The first competition opens on 27 December 2026 at 11:30 UTC: the card counts down to it, and people can join before then (`START` in `src/board.js`).

## Run it

```bash
npm install
npm run dev
```

To try several players on one computer, open the invite link in more windows. `npm test` checks the rules.

## Deploy to Vercel

Import the repository in Vercel (**Add New > Project**), leave the settings as they are and press **Deploy**. Every push to `main` then updates the site.

### Switch on the leaderboard

It needs a small Redis database. In the Vercel project open **Storage**, create an **Upstash for Redis** database (the free plan is enough) and connect it to this project. That sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Then redeploy. Without it the game works as usual and the leaderboard says it is off, and nobody can join the competition.

Players report their own results, so it is meant for friends, not for prizes.

## How multiplayer works

The room runs in its creator's browser and the others connect to it over WebRTC, so the match itself needs no backend or database. If the creator closes or reloads the page, the room ends; anyone else can drop out and rejoin with their score.

PeerJS's free public server introduces the players, and relays traffic if a direct connection is impossible. It has no uptime guarantee. To use your own [PeerServer](https://github.com/peers/peerjs-server), set these in Vercel and redeploy:

| Variable | Example |
| --- | --- |
| `VITE_PEER_HOST` | `peer.example.com` |
| `VITE_PEER_PORT` | `443` |
| `VITE_PEER_PATH` | `/` |
| `VITE_PEER_SECURE` | `true` |

Everyone sends a hash of their move first. The real moves are sent only once all the hashes are in, and every browser checks them, so nobody can peek or switch.

The page must be served over HTTPS (Vercel does this) or from `localhost`.

## Credits

Designed and developed by ADM. Third-party work is listed in `THIRD_PARTY_NOTICES.md`.

## Files

- `api/leaderboard.js`, `src/board.js`: the leaderboard, on the server and on the page
- `src/main.js`: screens and what each player sees
- `src/home.js`: the home screen's dot ring and card carousel
- `src/room.js`: the match itself: rounds, scores, timers
- `src/net.js`: connections, reconnecting, computer opponent
- `src/stage.js`: hands, poses, throws and finishing moves
- `src/handshape.js`, `src/materials.js`: the hand model and its opal, stone, paper and steel looks
- `src/environments.js`: the list of backgrounds, with the moon garden, cave and crowd
- `src/scenes/`: the realistic backgrounds. `painting.js` ray-marches a landscape once per screen size, then animates it cheaply
- `src/quality.js`: how much detail this device gets
- `src/loader.js`, `src/loader.worker.js`, `src/loaderart.js`: the loading picture
- `src/flow.js`, `src/shader.js`: the moving light in the home cards, and the canvas it shares with the buttons
- `src/clasp.js`: the hands that slap and grip before a match
- `src/bin.js`: the wrapping paper and the dustbin
- `src/fx.js`: full-page finishing moves
- `src/surge.js`: the fluid, power-up and scan light effects
- `src/warp.js`, `src/metal.js`: the jump into a match and the liquid metal buttons, adapted from [ThreeUI](https://github.com/MengTo/threeui) (see `THIRD_PARTY_NOTICES.md`)
