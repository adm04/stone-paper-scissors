# Stone Paper Scissors

Two-player stone paper scissors with 3D hands (Babylon.js). One player creates a room and sends the link; the other opens it and plays.

## Run it

```bash
npm install
npm run dev
```

To try both players on one computer, open the invite link in a second browser window.

## Deploy to Vercel

1. Push this folder to a GitHub repository.
2. In Vercel, choose **Add New > Project** and import the repository. It detects Vite; leave the settings as they are.
3. Press **Deploy**.

Or, from this folder, run `npx vercel --prod`.

## How multiplayer works

The browsers talk directly to each other over WebRTC, so there is no backend or database. PeerJS's free public server introduces the two players, and relays traffic if a direct connection is impossible. That service has no uptime guarantee. To use your own [PeerServer](https://github.com/peers/peerjs-server), set these in Vercel and redeploy:

| Variable | Example |
| --- | --- |
| `VITE_PEER_HOST` | `peer.example.com` |
| `VITE_PEER_PORT` | `443` |
| `VITE_PEER_PATH` | `/` |
| `VITE_PEER_SECURE` | `true` |

Each browser sends a hash of its move first, and the real move only after both hashes have arrived, so neither player can peek.

The page must be served over HTTPS (Vercel does this) or from `localhost`.

## Files

- `src/main.js`: screens and game flow
- `src/net.js`: rooms, reconnecting, computer opponent
- `src/stage.js`: 3D hands, poses and animation
- `src/rules.js`: who beats what

The hand model is from [WebXR Input Profiles](https://github.com/immersive-web/webxr-input-profiles) (MIT, licence in `public/models`).
