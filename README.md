# PeerServer

**Signaling service for hospital screen sharing built on [PeerJS](https://peerjs.com/).**

PeerServer is a small Node.js application that hosts the PeerJS signaling layer and exposes a minimal REST surface to gate screen-sharing sessions per hospital. Media flows peer-to-peer between browsers; this service does not terminate or record video—it only coordinates connection setup and enforces a configurable on/off switch per tenant.

---

## Table of contents

- [Why this exists](#why-this-exists)
- [Architecture](#architecture)
- [Requirements](#requirements)
- [Run locally](#run-locally)
- [Configuration](#configuration)
- [HTTP API](#http-api)
- [Client integration](#client-integration)
- [Deploy to Render](#deploy-to-render)
- [Production hardening](#production-hardening)
- [Operational notes](#operational-notes)
- [License](#license)

---

## Why this exists

Hospital workflows often need an admin or clinician to **view a reception or kiosk display** without installing desktop remote-desktop software. WebRTC screen capture plus PeerJS yields a browser-native path: one side publishes `getDisplayMedia`, the other subscribes via a `call`. That pattern still needs a **signaling server** so peers can exchange session descriptions and candidates.

PeerServer provides:

- A **PeerJS-compatible signaling endpoint** mounted at `/peerjs`.
- **Per-hospital streaming flags** so product or ops can disable sharing without redeploying clients.
- A **health-style root response** suitable for load balancers and platform health checks.

---

## Architecture

```mermaid
flowchart LR
  subgraph clients [Browsers]
    R[Reception / source]
    A[Admin / viewer]
  end
  subgraph peerserver [PeerServer]
    API[REST /hospital/...]
    PJS[PeerJS signaling /peerjs]
  end
  R <-->|WebSocket signaling| PJS
  A <-->|WebSocket signaling| PJS
  R <-->|WebRTC media P2P| A
  R --> API
  A --> API
```

| Path | Role |
|------|------|
| `/peerjs` | PeerJS WebSocket signaling (connection brokering). |
| `/hospital/:id/streaming` | JSON API to read/update whether streaming is allowed for that hospital ID. |
| `/` | Liveness: JSON payload confirming the process is up. |

Discovery of peer IDs is **disabled** server-side (`allow_discovery: false`) so connected peer identifiers are not enumerable from the public signaling surface.

---

## Requirements

- **Node.js** — LTS recommended (aligned with your deployment platform).
- **npm** — for installing dependencies defined in `package.json`.

Runtime dependencies: `express`, `peer` (Express PeerServer), `cors`.

---

## Run locally

```bash
npm install
npm start
```

By default the HTTP server listens on **port 9000** when `PORT` is unset. Override with environment variables (see below).

Verify:

```bash
curl -s http://localhost:9000/
# {"status":"PeerServer is running"}
```

---

## Configuration

| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | TCP port for HTTP and the attached PeerJS server. | `9000` |
| `NODE_ENV` | Conventional Node environment label; set to `production` in deployed environments. | _(unset)_ |

`render.yaml` in this repository sets `PORT=10000` for Render’s default layout; locally you may use any free port.

---

## HTTP API

All JSON responses use `Content-Type: application/json`.

### `GET /`

**Purpose:** Process liveness.

**Response:** `200 OK`

```json
{ "status": "PeerServer is running" }
```

---

### `GET /hospital/:id/streaming`

**Purpose:** Return whether streaming is enabled for the hospital identified by `:id` (opaque string; typically your tenant or facility key).

**Response:** `200 OK`

```json
{
  "hospitalId": "hospital_123",
  "streaming": true
}
```

**Semantics:** If no flag has ever been stored for `:id`, the server treats streaming as **enabled** (`true`). After a `POST`, the stored value is returned.

---

### `POST /hospital/:id/streaming`

**Purpose:** Set streaming on or off for `:id`.

**Request body:**

```json
{ "enabled": true }
```

**Response:** `200 OK`

```json
{
  "hospitalId": "hospital_123",
  "streaming": true
}
```

**Note:** The reference implementation persists flags in an in-memory object. **Process restarts clear toggles** until you back this with a database (see [Production hardening](#production-hardening)).

---

## Client integration

### Peer ID convention

For predictable routing between panels, this repository’s examples use a **fixed reception peer ID**:

```text
reception-{hospitalId}
```

The admin (or viewer) client uses an **ephemeral** PeerJS id (default random id) and initiates the call to `reception-{hospitalId}`.

### Reception panel (publishes screen)

```js
import Peer from "peerjs";

const PEER_SERVER = "peerserver-xxxx.onrender.com";
const HOSPITAL_ID = "hospital_123";

const peer = new Peer(`reception-${HOSPITAL_ID}`, {
  host: PEER_SERVER,
  port: 443,
  path: "/peerjs",
  secure: true,
});

async function startStreaming() {
  const res = await fetch(`https://${PEER_SERVER}/hospital/${HOSPITAL_ID}/streaming`);
  const { streaming } = await res.json();
  if (!streaming) return console.log("Streaming disabled for this hospital");

  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { ideal: 15, max: 30 }, cursor: "always" },
    audio: false,
  });

  peer.on("call", (call) => {
    call.answer(stream);
  });
}
```

### Admin panel (subscribes to stream)

```js
import Peer from "peerjs";

const PEER_SERVER = "peerserver-xxxx.onrender.com";
const HOSPITAL_ID = "hospital_123";

const peer = new Peer({
  host: PEER_SERVER,
  port: 443,
  path: "/peerjs",
  secure: true,
});

async function viewReceptionScreen() {
  const res = await fetch(`https://${PEER_SERVER}/hospital/${HOSPITAL_ID}/streaming`);
  const { streaming } = await res.json();
  if (!streaming) return alert("Streaming is disabled for this hospital");

  const call = peer.call(`reception-${HOSPITAL_ID}`, null);

  call.on("stream", (remoteStream) => {
    const video = document.getElementById("reception-video");
    video.srcObject = remoteStream;
    video.play();
  });
}

async function toggleStreaming(hospitalId, enabled) {
  await fetch(`https://${PEER_SERVER}/hospital/${hospitalId}/streaming`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
}
```

### Video element (viewer)

```html
<video id="reception-video" autoplay playsinline style="width:100%"></video>
```

Replace hostnames, TLS settings, and frame-rate policies to match your environment and compliance posture.

---

## Deploy to Render

### Option A — Blueprint (`render.yaml`)

1. Push this repository to GitHub (or another Git provider Render supports).
2. In Render: **New → Blueprint**, select the repo, and apply the blueprint so `render.yaml` provisions the web service.

### Option B — Manual web service

| Setting | Value |
|--------|--------|
| Environment | Node |
| Build command | `npm install` |
| Start command | `npm start` |

The free tier is often sufficient for **signaling-only** traffic; media does not traverse this service.

After deploy, note the public URL, e.g. `https://peerserver-xxxx.onrender.com`, and use it as `PEER_SERVER` in clients (scheme `https`, port `443`, path `/peerjs`).

---

## Production hardening

The stock `index.js` is intentionally small. Before exposing this to untrusted networks or strict compliance regimes, consider:

1. **Authorize `POST /hospital/:id/streaming`**  
   Any caller who can reach the endpoint can flip flags. Protect it with your identity stack (session cookies, JWT, mTLS, or private network-only access).

2. **Persist toggles**  
   Replace the in-memory `hospitalStreamingEnabled` map with reads/writes to your hospital or tenant store, e.g.:

   ```js
   app.get("/hospital/:id/streaming", async (req, res) => {
     const hospital = await db.hospital.findById(req.params.id);
     res.json({ hospitalId: req.params.id, streaming: hospital.streamingEnabled });
   });
   ```

3. **CORS**  
   `cors()` is applied broadly. Restrict `origin` to known admin and reception web origins when you have stable hostnames.

4. **Rate limiting and abuse controls**  
   Apply gateway- or middleware-level limits on REST and WebSocket connection rates.

5. **WebRTC connectivity**  
   Strict corporate NATs may require TURN relays. PeerServer does not provide TURN; plan STUN/TURN infrastructure if symmetric NAT or UDP blocking is common for your users.

6. **Observability**  
   Ship structured logs, metrics on connection churn, and alerts on error rates from your reverse proxy.

---

## Operational notes

- **Health checks:** `GET /` returns a small JSON payload suitable for synthetic monitoring.
- **Peer lifecycle:** The server logs PeerJS connect/disconnect events to stdout; aggregate these in your log platform.
- **Restarts:** In-memory streaming flags reset on redeploy or crash until backed by durable storage.

---

## License

ISC — see `package.json`.
