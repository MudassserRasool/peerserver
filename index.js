const express = require("express");
const { ExpressPeerServer } = require("peer");
const cors = require("cors");

const app = express();

app.use(cors());
app.use(express.json());

// Health check endpoint (Render uses this to confirm the server is up)
app.get("/", (req, res) => {
  res.json({ status: "PeerServer is running" });
});

const server = app.listen(process.env.PORT || 9000, () => {
  console.log(`Server running on port ${process.env.PORT || 9000}`);
});

// Mount PeerJS on /peerjs path
const peerServer = ExpressPeerServer(server, {
  path: "/",
  allow_discovery: false, // don't expose list of connected peers publicly
});

app.use("/peerjs", peerServer);

// Per-hospital enable/disable enforcement
const hospitalStreamingEnabled = {}; // in production, fetch this from your DB

// You can call this endpoint from your admin panel to toggle streaming
app.post("/hospital/:id/streaming", (req, res) => {
  const { id } = req.params;
  const { enabled } = req.body;
  hospitalStreamingEnabled[id] = enabled;
  console.log(`Hospital ${id} streaming set to: ${enabled}`);
  res.json({ hospitalId: id, streaming: enabled });
});

app.get("/hospital/:id/streaming", (req, res) => {
  const { id } = req.params;
  const enabled = hospitalStreamingEnabled[id] ?? true; // default enabled
  res.json({ hospitalId: id, streaming: enabled });
});

// PeerServer events
peerServer.on("connection", (client) => {
  console.log("Peer connected:", client.getId());
});

peerServer.on("disconnect", (client) => {
  console.log("Peer disconnected:", client.getId());
});
