# PeerServer – Hospital Screen Sharing Signaling Server

## Deploy to Render

### Step 1 — Push to GitHub
```bash
git init
git add .
git commit -m "initial peerserver"
git remote add origin https://github.com/YOUR_USERNAME/peerserver.git
git push -u origin main
```

### Step 2 — Create a new Web Service on Render
1. Go to https://render.com and log in
2. Click **New → Web Service**
3. Connect your GitHub repo
4. Render auto-detects `render.yaml` — just click **Deploy**

Or fill manually:
| Field | Value |
|---|---|
| Environment | Node |
| Build Command | `npm install` |
| Start Command | `npm start` |
| Plan | Free (sufficient for signaling only) |

### Step 3 — Note your URL
After deploy, Render gives you a URL like:
```
https://peerserver-xxxx.onrender.com
```

---

## Usage in your frontend

### Reception panel (starts the stream)
```js
import Peer from "peerjs";

const PEER_SERVER = "peerserver-xxxx.onrender.com";
const HOSPITAL_ID = "hospital_123"; // unique per hospital

// Reception peer ID is always: reception-{hospitalId}
const peer = new Peer(`reception-${HOSPITAL_ID}`, {
  host: PEER_SERVER,
  port: 443,
  path: "/peerjs",
  secure: true,
});

async function startStreaming() {
  // Check if streaming is enabled for this hospital
  const res = await fetch(`https://${PEER_SERVER}/hospital/${HOSPITAL_ID}/streaming`);
  const { streaming } = await res.json();
  if (!streaming) return console.log("Streaming disabled for this hospital");

  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: { ideal: 15, max: 30 }, cursor: "always" },
    audio: false,
  });

  // Admin will call us — answer with the stream
  peer.on("call", (call) => {
    call.answer(stream);
  });
}
```

### Admin panel (views the stream)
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
  // Check if streaming is enabled for this hospital
  const res = await fetch(`https://${PEER_SERVER}/hospital/${HOSPITAL_ID}/streaming`);
  const { streaming } = await res.json();
  if (!streaming) return alert("Streaming is disabled for this hospital");

  // Call the reception peer
  const call = peer.call(`reception-${HOSPITAL_ID}`, null);

  call.on("stream", (remoteStream) => {
    const video = document.getElementById("reception-video");
    video.srcObject = remoteStream;
    video.play();
  });
}

// Admin toggle: enable or disable streaming for a hospital
async function toggleStreaming(hospitalId, enabled) {
  await fetch(`https://${PEER_SERVER}/hospital/${hospitalId}/streaming`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
}
```

### HTML video element (admin side)
```html
<video id="reception-video" autoplay playsinline style="width:100%"></video>
```

---

## Per-hospital toggle (production)
In `index.js`, replace the in-memory `hospitalStreamingEnabled` object
with a real DB query to your existing hospital table:

```js
app.get("/hospital/:id/streaming", async (req, res) => {
  const hospital = await db.hospital.findById(req.params.id);
  res.json({ streaming: hospital.streamingEnabled });
});
```
