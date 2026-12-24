
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] }
});

const PORT = process.env.PORT || 3000;

app.use(express.static("public"));

app.get("/", (req, res) => {
  res.sendFile(__dirname + "/public/index.html");
});

const players = new Map();
const villagers = new Map();
const enemies = new Map();

const clamp = (v, min, max) =>
  Math.max(min, Math.min(max, v));

const distance = (a, b) =>
  Math.hypot(a.x - b.x, a.z - b.z);

const colors = ["#d8cbb3", "#805032", "#28221e", "#a76d3e"];

// ساخت مردم روستا
const villagersData = [
  ["مادر", -12, -8],
  ["کودک", -10, -7],
  ["کودک", -8, -9],
  ["مرد بازار", 10, -5],
  ["زن روستا", 12, -7],
  ["پیرمرد", 5, 12],
  ["کشاورز", -15, 14],
  ["زن", -13, 12],
  ["کودک", 15, 13],
  ["نگهبان", 2, -15],
  ["مرد", 18, 4],
  ["کودک", -18, 3]
];

villagersData.forEach((v, i) => {
  villagers.set("v" + i, {
    id: "v" + i,
    name: v[0],
    x: v[1],
    z: v[2],
    hp: 100,
    rescued: false,
    safe: false
  });
});

// ساخت دشمنان
for (let i = 0; i < 7; i++) {
  enemies.set("e" + i, {
    id: "e" + i,
    name: "دشمن",
    x: -35 + Math.random() * 70,
    z: -35 + Math.random() * 70,
    hp: 100,
    alive: true,
    attackTime: 0
  });
}

function publicState(p) {
  return {
    id: p.id,
    name: p.name,
    x: p.x,
    z: p.z,
    rot: p.rot,
    color: p.color,
    hp: p.hp,
    score: p.score,
    blocking: p.blocking
  };
}

function worldState() {
  return {
    villagers: [...villagers.values()],
    enemies: [...enemies.values()]
  };
}

function missionState() {
  const rescued = [...villagers.values()]
    .filter(v => v.rescued).length;

  const defeated = [...enemies.values()]
    .filter(e => !e.alive).length;

  return {
    rescued,
    totalVillagers: villagers.size,
    defeated,
    totalEnemies: enemies.size,
    completed: rescued === villagers.size && defeated === enemies.size
  };
}

function broadcastWorld() {
  io.emit("worldUpdate", worldState());
  io.emit("missionUpdate", missionState());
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
    lastAttack: 0,
    lastRescue: 0
  };

  players.set(socket.id, player);

  socket.emit("welcome", {
    id: player.id,
    players: [...players.values()].map(publicState),
    world: worldState(),
    mission: missionState()
  });

  socket.broadcast.emit("playerJoined", publicState(player));

  // حرکت بازیکن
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

    socket.broadcast.emit("playerMoved", publicState(player));
  });

  // دفاع
  socket.on("block", value => {
    player.blocking = Boolean(value);
    io.emit("playerUpdated", publicState(player));
  });

  // حمله با شمشیر
  socket.on("attack", () => {
    const now = Date.now();

    if (now - player.lastAttack < 650) return;
    if (player.hp <= 0) return;

    player.lastAttack = now;

    let hit = false;

    // حمله به دشمنان
    for (const enemy of enemies.values()) {
      if (!enemy.alive) continue;

      if (distance(player, enemy) > 3) continue;

      const facing = Math.atan2(
        enemy.x - player.x,
        enemy.z - player.z
      );

      const diff = Math.atan2(
        Math.sin(facing - player.rot),
        Math.cos(facing - player.rot)
      );

      if (Math.abs(diff) > 1.2) continue;

      enemy.hp = Math.max(0, enemy.hp - 35);

      if (enemy.hp === 0) {
        enemy.alive = false;
        player.score += 100;
        io.emit("reward", {
          player: player.id,
          points: 100,
          message: "دشمن شکست خورد!"
        });
      }

      hit = true;

      io.emit("enemyHit", {
        enemyId: enemy.id,
        hp: enemy.hp,
        alive: enemy.alive
      });

      break;
    }

    // حمله به بازیکن دیگر
    if (!hit) {
      for (const target of players.values()) {
        if (target.id === player.id || target.hp <= 0) continue;
        if (distance(player, target) > 2.8) continue;

        const damage = target.blocking ? 8 : 25;
        target.hp = Math.max(0, target.hp - damage);

        if (target.hp === 0) player.score += 100;

        io.emit("combatResult", {
          attacker: player.id,
          target: target.id,
          damage,
          hp: target.hp,
          score: player.score
        });

        io.emit("playerUpdated", publicState(target));
        io.emit("playerUpdated", publicState(player));

        hit = true;
        break;
      }
    }

    socket.emit("attackResult", {
      hit,
      score: player.score
    });
  });

  // نجات مردم روستا
  socket.on("rescueVillager", villagerId => {
    const now = Date.now();

    if (now - player.lastRescue < 1000) return;
    player.lastRescue = now;

    const villager = villagers.get(villagerId);

    if (!villager || villager.rescued || villager.hp <= 0) return;
    if (distance(player, villager) > 3) return;

    villager.rescued = true;
    player.score += 50;

    io.emit("villagerRescued", {
      villagerId,
      player: player.id,
      message: "یک نفر از مردم نجات پیدا کرد!"
    });

    io.emit("reward", {
      player: player.id,
      points: 50,
      message: "پاداش نجات مردم"
    });

    io.emit("playerUpdated", publicState(player));

    broadcastWorld();
  });

  // انتقال مردم نجات‌یافته به پناهگاه
  socket.on("safeShelter", () => {
    for (const villager of villagers.values()) {
      if (villager.rescued && !villager.safe &&
          distance(player, villager) < 4) {
        villager.safe = true;
        player.score += 25;

        io.emit("shelterUpdate", {
          villagerId: villager.id,
          safe: true,
          player: player.id
        });

        io.emit("playerUpdated", publicState(player));
      }
    }

    broadcastWorld();
  });

  // تغییر نام
  socket.on("changeName", name => {
    if (typeof name !== "string") return;

    const clean = name.trim().slice(0, 20);
    if (clean.length < 2) return;

    player.name = clean;
    io.emit("playerUpdated", publicState(player));
  });

  // تولد دوباره
  socket.on("respawn", () => {
    player.hp = 100;
    player.blocking = false;
    player.x = (Math.random() - 0.5) * 10;
    player.z = (Math.random() - 0.5) * 10;

    io.emit("playerUpdated", publicState(player));
  });

  socket.on("disconnect", () => {
    players.delete(socket.id);
    io.emit("playerLeft", socket.id);
  });

});

// هوش مصنوعی دشمنان
setInterval(() => {
  const now = Date.now();
  let changed = false;

  for (const enemy of enemies.values()) {
    if (!enemy.alive) continue;

    // پیدا کردن نزدیک‌ترین فرد نجات‌نیافته
    let target = null;
    let bestDistance = Infinity;

    for (const villager of villagers.values()) {
      if (villager.rescued || villager.hp <= 0) continue;

      const d = distance(enemy, villager);

      if (d < bestDistance) {
        bestDistance = d;
        target = villager;
      }
    }

    if (!target) continue;

    if (bestDistance > 1.5) {
      const dx = target.x - enemy.x;
      const dz = target.z - enemy.z;
      const len = Math.hypot(dx, dz) || 1;

      enemy.x += (dx / len) * 0.18;
      enemy.z += (dz / len) * 0.18;

      changed = true;
    } else if (now - enemy.attackTime > 1800) {
      enemy.attackTime = now;
      target.hp = Math.max(0, target.hp - 10);

      io.emit("villagerAttacked", {
        villagerId: target.id,
        hp: target.hp
      });

      changed = true;
    }
  }

  if (changed) broadcastWorld();

}, 500);

// شروع سرور
server.listen(PORT, "0.0.0.0", () => {
  console.log("================================");
  console.log("BALOCH RIDERS ONLINE");
  console.log("Village Defense Server Started");
  console.log("Created by Amir Diyanatfar");
  console.log("Port: " + PORT);
  console.log("================================");
});
