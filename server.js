const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const app = express(), server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });
const PORT = process.env.PORT || 3000;
app.use(express.static("public"));

const players = new Map();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function publicState(p) {
  return { id:p.id, name:p.name, x:p.x, z:p.z, rot:p.rot, color:p.color, hp:p.hp, score:p.score, blocking:p.blocking };
}
io.on("connection", socket => {
  const p = {
    id:socket.id, name:"سوار "+socket.id.slice(0,4),
    x:(Math.random()-.5)*12, z:(Math.random()-.5)*12, rot:0,
    color:["#d8cbb3","#805032","#28221e","#a76d3e"][Math.floor(Math.random()*4)],
    hp:100, score:0, blocking:false, lastMove:0, lastAttack:0
  };
  players.set(socket.id,p);
  socket.emit("welcome",{id:p.id,players:[...players.values()].map(publicState)});
  socket.broadcast.emit("playerJoined",publicState(p));

  socket.on("move",d=>{
    const now=Date.now();
    if(!d || now-p.lastMove<35) return;
    const x=Number(d.x),z=Number(d.z),rot=Number(d.rot);
    if(![x,z,rot].every(Number.isFinite)) return;
    // Basic sanity bounds. A production release should use authoritative movement simulation.
    if(Math.abs(x-p.x)>2.5 || Math.abs(z-p.z)>2.5) return;
    p.x=clamp(x,-48,48); p.z=clamp(z,-48,48); p.rot=rot; p.lastMove=now;
    socket.broadcast.emit("playerMoved",publicState(p));
  });
  socket.on("block",v=>{p.blocking=!!v;io.emit("playerUpdated",publicState(p));});
  socket.on("attack",()=>{
    const now=Date.now();
    if(now-p.lastAttack<650) return;
    p.lastAttack=now;
    let hitId=null;
    for(const target of players.values()){
      if(target.id===p.id || target.hp<=0) continue;
      const dx=target.x-p.x,dz=target.z-p.z,dist=Math.hypot(dx,dz);
      if(dist<2.8){
        const facing=Math.atan2(dx,dz);
        let diff=Math.atan2(Math.sin(facing-p.rot),Math.cos(facing-p.rot));
        if(Math.abs(diff)<1.15){
          target.hp=Math.max(0,target.hp-(target.blocking?8:25));
          if(target.hp===0)p.score+=100;
          hitId=target.id;
          io.emit("combatResult",{attacker:p.id,target:target.id,damage:target.blocking?8:25,hp:target.hp,score:p.score});
          io.emit("playerUpdated",publicState(target));
          break;
        }
      }
    }
    socket.emit("attackResult",{hit:!!hitId,target:hitId,score:p.score});
  });
  socket.on("respawn",()=>{p.hp=100;p.x=(Math.random()-.5)*10;p.z=(Math.random()-.5)*10;io.emit("playerUpdated",publicState(p));});
  socket.on("disconnect",()=>{players.delete(socket.id);io.emit("playerLeft",socket.id);});
});
server.listen(PORT,()=>console.log("Baloch Riders stage 2 listening on "+PORT));
