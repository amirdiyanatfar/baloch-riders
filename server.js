
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*" }
});

app.use(express.static("public"));

const rooms = new Map();

function makeCode() {
  return crypto.randomBytes(3).toString("hex").toUpperCase();
}

function roomInfo(room) {
  return {
    code: room.code,
    players: [...room.players.values()].map(p => ({
      id: p.id,
      name: p.name,
      host: p.host
    })),
    hostId: room.hostId
  };
}

io.on("connection", socket => {
  socket.on("create-room", ({ name }, callback) => {
    const code = makeCode();

    const room = {
      code,
      hostId: socket.id,
      players: new Map()
    };

    room.players.set(socket.id, {
      id: socket.id,
      name: String(name || "بازیکن").slice(0, 20),
      host: true
    });

    rooms.set(code, room);
    socket.join(code);
    socket.data.roomCode = code;

    callback?.({ ok: true, room: roomInfo(room) });
    io.to(code).emit("room-update", roomInfo(room));
    console.log("Room created:", code);
  });

  socket.on("join-room", ({ code, name }, callback) => {
    code = String(code || "").trim().toUpperCase();
    const room = rooms.get(code);

    if (!room) {
      callback?.({ ok: false, message: "اتاق پیدا نشد." });
      return;
    }

    if (room.players.size >= 4) {
      callback?.({ ok: false, message: "ظرفیت اتاق تکمیل است." });
      return;
    }

    room.players.set(socket.id, {
      id: socket.id,
      name: String(name || "بازیکن").slice(0, 20),
      host: false
    });

    socket.join(code);
    socket.data.roomCode = code;

    callback?.({ ok: true, room: roomInfo(room) });
    io.to(code).emit("room-update", roomInfo(room));
    io.to(code).emit("system-message", {
      text: "یک بازیکن جدید وارد اتاق شد."
    });
  });

  socket.on("room-chat", message => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room || !room.players.has(socket.id)) return;

    const player = room.players.get(socket.id);
    const text = String(message || "").trim().slice(0, 300);
    if (!text) return;

    io.to(code).emit("room-chat", {
      name: player.name,
      text,
      time: new Date().toLocaleTimeString("fa-IR", {
        hour: "2-digit",
        minute: "2-digit"
      })
    });
  });

  // رله اطلاعات بازی برای همگام‌سازی کلاینت‌ها
  socket.on("game-update", state => {
    const code = socket.data.roomCode;
    const room = rooms.get(code);
    if (!room || !room.players.has(socket.id)) return;
    if (room.hostId !== socket.id) return;

    io.to(code).emit("game-update", state);
  });

  socket.on("leave-room", () => leaveRoom(socket));

  socket.on("disconnect", () => leaveRoom(socket));
});

function leaveRoom(socket) {
  const code = socket.data.roomCode;
  const room = rooms.get(code);
  if (!room) return;

  room.players.delete(socket.id);
  socket.leave(code);
  socket.data.roomCode = null;

  if (room.players.size === 0) {
    rooms.delete(code);
    return;
  }

  if (room.hostId === socket.id) {
    const next = room.players.keys().next().value;
    room.hostId = next;
    room.players.get(next).host = true;
  }

  io.to(code).emit("room-update", roomInfo(room));
  io.to(code).emit("system-message", {
    text: "یک بازیکن از اتاق خارج شد."
  });
}

app.get("/health", (req, res) => {
  res.json({ status: "online", rooms: rooms.size });
});

const PORT = process.env.PORT || 10000;
server.listen(PORT, "0.0.0.0", () => {
  console.log("MIM LUDO server running on port", PORT);
});
