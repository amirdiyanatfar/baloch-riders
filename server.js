
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

const PORT = process.env.PORT || 3000;

app.use(express.static("public"));

app.get("/", (req, res) => {
  res.sendFile(__dirname + "/public/index.html");
});

const players = new Map();

const clamp = (v, min, max) =>
  Math.max(min, Math.min(max, v));

const colors = [
  "#d8cbb3",
  "#805032",
  "#28221e",
  "#a76d3e"
];

function publicState(player) {
  return {
    id: player.id,
    name: player.name,
    x: player.x,
    z: player.z,
    rot: player.rot,
    color: player.color,
    hp: player.hp,
    score: player.score,
    blocking: player.blocking
  };
}

io.on("connection", socket => {

  const player = {
    id: socket.id,
    name: "سوار " + socket.id.slice(0, 4),
    x: (Math.random() - 0.5) * 12,
    z: (Math.random() - 0.5) * 12,
    rot: 0,
    color: colors[Math.floor(Math.random() * colors.length)],
    hp: 100,
    score: 0,
    blocking: false,
    lastMove: 0,
    lastAttack: 0
  };

  players.set(socket.id, player);

  socket.emit("welcome", {
    id: player.id,
    players: [...players.values()].map(publicState)
  });

  socket.broadcast.emit("playerJoined", publicState(player));

  socket.on("move", data => {
    const now = Date.now();

    if (!data || now - player.lastMove < 35) return;

    const x = Number(data.x);
    const z = Number(data.z);
    const rot = Number(data.rot);

    if (![x, z, rot].every(Number.isFinite)) return;

    if (
      Math.abs(x - player.x) > 2.5 ||
      Math.abs(z - player.z) > 2.5
    ) return;

    player.x = clamp(x, -48, 48);
    player.z = clamp(z, -48, 48);
    player.rot = rot;
    player.lastMove = now;

    socket.broadcast.emit(
      "playerMoved",
      publicState(player)
    );
  });

  socket.on("block", value => {
    player.blocking = Boolean(value);

    io.emit("playerUpdated", publicState(player));
  });

  socket.on("attack", () => {
    const now = Date.now();

    if (now - player.lastAttack < 650) return;
    if (player.hp <= 0) return;

    player.lastAttack = now;

    let hitId = null;

    for (const target of players.values()) {

      if (target.id === player.id || target.hp <= 0) {
        continue;
      }

      const dx = target.x - player.x;
      const dz = target.z - player.z;
      const distance = Math.hypot(dx, dz);

      if (distance < 2.8) {

        const facing = Math.atan2(dx, dz);

        const difference = Math.atan2(
          Math.sin(facing - player.rot),
          Math.cos(facing - player.rot)
        );

        if (Math.abs(difference) < 1.15) {

          const damage = target.blocking ? 8 : 25;

          target.hp = Math.max(0, target.hp - damage);

          if (target.hp === 0) {
            player.score += 100;
          }

          hitId = target.id;

          io.emit("combatResult", {
            attacker: player.id,
            target: target.id,
            damage,
            hp: target.hp,
            score: player.score
          });

          io.emit(
            "playerUpdated",
            publicState(target)
          );

          io.emit(
            "playerUpdated",
            publicState(player)
          );

          break;
        }
      }
    }

    socket.emit("attackResult", {
      hit: Boolean(hitId),
      target: hitId,
      score: player.score
    });
  });

  socket.on("respawn", () => {

    player.hp = 100;
    player.blocking = false;

    player.x = (Math.random() - 0.5) * 10;
    player.z = (Math.random() - 0.5) * 10;

    io.emit("playerUpdated", publicState(player));
  });

  socket.on("changeName", name => {

    if (typeof name !== "string") return;

    const cleanName = name.trim().slice(0, 20);

    if (cleanName.length < 2) return;

    player.name = cleanName;

    io.emit("playerUpdated", publicState(player));
  });

  socket.on("disconnect", () => {

    players.delete(socket.id);

    io.emit("playerLeft", socket.id);

  });

});

server.listen(PORT, "0.0.0.0", () => {
  console.log(
    "Baloch Riders Online Server running on port " + PORT
  );
});
