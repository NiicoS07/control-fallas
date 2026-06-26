require("dotenv").config();
const { createServer } = require("http");
const { Server } = require("socket.io");

const PORT = process.env.WS_PORT || 3001;
const NEXT_URL = process.env.NEXTAUTH_URL || "http://localhost:3000";

const httpServer = createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok", timestamp: new Date().toISOString() }));
    return;
  }
  res.writeHead(404);
  res.end();
});

const io = new Server(httpServer, {
  cors: {
    origin: [NEXT_URL, /localhost:\d+/],
    methods: ["GET", "POST"],
    credentials: true,
  },
  transports: ["websocket", "polling"],
});

// ─── Namespaces ───────────────────────────────────────────────────────────────
// Main namespace for ticket / equipment real-time events
const tickets = io.of("/tickets");

tickets.on("connection", (socket) => {
  console.log(`[tickets] client connected: ${socket.id}`);

  // Join a room scoped to a specific ticket
  socket.on("join:ticket", (ticketId) => {
    socket.join(`ticket:${ticketId}`);
    console.log(`[tickets] ${socket.id} joined ticket:${ticketId}`);
  });

  socket.on("leave:ticket", (ticketId) => {
    socket.leave(`ticket:${ticketId}`);
  });

  // Join a room scoped to a lab/aula (for dashboard updates)
  socket.on("join:room", (room) => {
    socket.join(room);
    console.log(`[tickets] ${socket.id} joined room: ${room}`);
  });

  socket.on("disconnect", () => {
    console.log(`[tickets] client disconnected: ${socket.id}`);
  });
});

// ─── Helpers exported for future use from Next.js API routes ─────────────────
// To emit from Next.js: POST /api/ws/emit  { namespace, room, event, data }
const emitToRoom = (namespace, room, event, data) => {
  io.of(namespace).to(room).emit(event, data);
};

// ─── Start ────────────────────────────────────────────────────────────────────
httpServer.listen(PORT, () => {
  console.log(`WebSocket server running on port ${PORT}`);
  console.log(`CORS origin: ${NEXT_URL}`);
  console.log(`Health check: http://localhost:${PORT}/health`);
});

module.exports = { io, emitToRoom };
