# TurboTrack

A lightweight GT + F1 browser racing game inspired by low-poly racers like Polytrack.

Built to run smoothly on very low-end computers:
- Plain Canvas 2D (no WebGL, no heavy engine)
- No external dependencies
- Small codebase
- Fixed-step simulation

## Features
- GT car (balanced) and F1 car (fast/harder)
- Solo race vs bots
- Party multiplayer rooms (WebSocket) with room codes
- 3-lap race, lap times, standings
- Keyboard + touch controls

## Run locally
1. Install Node.js (18+)
2. In this folder:

```bash
node server.js
```

3. Open http://localhost:8787

## Play with friends (same Wi-Fi)
1. Run `node server.js` on your PC
2. Find your local IP (example: 192.168.1.50)
3. Friends open: `http://YOUR-IP:8787`
4. Host creates a room code, friends join with the code

## Deploy (real website)
This app needs a Node.js server for multiplayer (WebSockets).

Good free option: **Render** (free web service)
- Supports Node.js + WebSockets
- Free `https://yourname.onrender.com` URL
- Deploy from GitHub

Steps (Render):
1. Put this folder in a GitHub repo
2. On Render, create a new **Web Service** from the repo
3. Build command: *(leave empty)*
4. Start command: `npm start`
5. Deploy. Your game will be live at an `onrender.com` URL.

Note: Render free services may spin down after idle time and wake on the next request (usually ~1 minute).

## Controls
- Drive: Arrow keys or WASD
- Mobile: on-screen buttons
- Goal: finish 3 laps first
