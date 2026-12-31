import { Room, Client, CloseCode } from "colyseus";
import { MyRoomState, Player, MoveInput } from "./schema/MyRoomState.js";

const clamp = (v: unknown, min: number, max: number, fallback = 0) =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
const str = (v: unknown, fallback: string) => typeof v === "string" && v.length ? v.slice(0, 40) : fallback;
const validTeam = (v: unknown) => v === "blue" || v === "red" || v === "ffa" || v === "coop" ? v : "blue";
const validHero = (v: unknown) => ["volt", "phantom", "titan", "nova", "pyro", "frost"].includes(String(v)) ? String(v) : "volt";

export class MyRoom extends Room<{ state: MyRoomState, input: MoveInput }> {
  maxClients = 8;
  state = new MyRoomState();
  inputs = this.defineInput(MoveInput, { bufferMaxSize: 64, sanitize: { moveX: [-1, 1], moveY: [-1, 1] } });

  onCreate(options: any) {
    const requested = Number(options?.maxClients);
    this.maxClients = Number.isFinite(requested) ? Math.max(1, Math.min(8, requested)) : 8;
    this.state.hostId = "";
    this.state.category = options?.category === "coop" ? "coop" : "pvp";
    this.state.format = str(options?.format, "1v1");
    this.state.maxClients = this.maxClients;
    this.state.phase = "lobby";
    this.state.timeRemaining = 0;
    this.state.targetKills = 20;
    console.log(`[NEXORA] room created ${this.roomId}`);
    this.registerMessages();
  }

  onJoin(client: Client, options: any) {
    if (!this.state.hostId) this.state.hostId = client.sessionId;
    const hero = validHero(options?.hero);
    const player = new Player();
    player.name = str(options?.name, "OPERATIVE");
    player.hero = hero;
    player.team = validTeam(options?.team);
    player.ready = false;
    player.x = 0; player.y = 0; player.z = 26;
    player.vx = 0; player.vy = 0; player.vz = 0;
    player.yaw = 0; player.pitch = 0; player.grounded = true;
    player.hp = 100; player.maxHp = 100; player.shield = 0;
    player.alive = true; player.downed = false; player.stealth = false;
    player.kills = 0; player.deaths = 0; player.score = 0;
    this.state.players.set(client.sessionId, player);
    console.log(`[NEXORA] ${client.sessionId} joined ${this.roomId}; players=${this.clients.length}`);
    this.broadcastLobby();
  }

  onLeave(client: Client, code: CloseCode) {
    this.state.players.delete(client.sessionId);
    if (this.state.hostId === client.sessionId) {
      this.state.hostId = this.state.players.keys().next().value ?? "";
    }
    this.broadcast("player_leave", { sessionId: client.sessionId });
    this.broadcastLobby();
    console.log(`[NEXORA] ${client.sessionId} left ${this.roomId}; code=${code}`);
  }

  private broadcastLobby() {
    this.broadcast("lobby_state", {
      hostId: this.state.hostId,
      category: this.state.category,
      format: this.state.format,
      maxClients: this.maxClients,
      phase: this.state.phase,
      players: Object.fromEntries(Array.from(this.state.players.entries()).map(([id, p]) => [id, {
        name: p.name, hero: p.hero, team: p.team, ready: p.ready,
        x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz,
        yaw: p.yaw, pitch: p.pitch, grounded: p.grounded,
        hp: p.hp, maxHp: p.maxHp, shield: p.shield, alive: p.alive,
        downed: p.downed, stealth: p.stealth, kills: p.kills, deaths: p.deaths, score: p.score,
        isHost: id === this.state.hostId,
      }]))
    });
  }

  private updateProfile(client: Client, data: any) {
    const p = this.state.players.get(client.sessionId); if (!p || this.state.phase !== "lobby") return;
    p.hero = validHero(data?.hero);
    p.name = str(data?.name, p.name);
    if (data?.team) p.team = validTeam(data.team);
    this.broadcastLobby();
  }

  private registerMessages() {
  this.onMessage("set_mode", (client, data: any) => {
    if (client.sessionId !== this.state.hostId || this.state.phase !== "lobby") return;
    this.state.category = data?.category === "coop" ? "coop" : "pvp";
    this.state.format = str(data?.format, this.state.format);
    const max = Number(data?.maxClients);
    if (Number.isFinite(max)) this.maxClients = Math.max(1, Math.min(8, max));
    this.state.maxClients = this.maxClients;
    this.broadcastLobby();
  });

  this.onMessage("select_team", (client, data: any) => {
    const p = this.state.players.get(client.sessionId); if (!p || this.state.phase !== "lobby") return;
    p.team = validTeam(data?.team); this.broadcastLobby();
  });

  this.onMessage("select_hero", (client, data: any) => this.updateProfile(client, data));
  this.onMessage("hero", (client, data: any) => this.updateProfile(client, data));

  this.onMessage("ready", (client, data: any) => {
    const p = this.state.players.get(client.sessionId); if (!p || this.state.phase !== "lobby") return;
    p.ready = Boolean(data?.ready); this.broadcastLobby();
  });

  this.onMessage("start_match", (client, data: any) => {
    if (client.sessionId !== this.state.hostId || this.state.phase !== "lobby") return;
    this.state.category = data?.category === "coop" ? "coop" : this.state.category;
    this.state.format = str(data?.format, this.state.format);
    this.state.phase = "playing";
    this.state.timeRemaining = 600;
    this.broadcast("match_start", {
      category: this.state.category, format: this.state.format,
      timeRemaining: this.state.timeRemaining, targetKills: this.state.targetKills,
    });
    this.broadcastLobby();
  });

  this.onMessage("move", (client, data: any) => {
    const p = this.state.players.get(client.sessionId); if (!p) return;
    p.name = str(data?.name, p.name); p.hero = validHero(data?.hero);
    p.team = validTeam(data?.team);
    p.x = clamp(data?.x, -10000, 10000, p.x); p.y = clamp(data?.y, -10000, 10000, p.y); p.z = clamp(data?.z, -10000, 10000, p.z);
    p.vx = clamp(data?.vx, -2000, 2000, 0); p.vy = clamp(data?.vy, -2000, 2000, 0); p.vz = clamp(data?.vz, -2000, 2000, 0);
    p.yaw = clamp(data?.yaw, -1000, 1000, 0); p.pitch = clamp(data?.pitch, -1000, 1000, 0);
    p.grounded = Boolean(data?.grounded); p.hp = clamp(data?.hp, 0, 10000, p.hp); p.maxHp = clamp(data?.maxHp, 1, 10000, p.maxHp);
    p.shield = clamp(data?.shield, 0, 10000, p.shield); p.alive = Boolean(data?.alive); p.downed = Boolean(data?.downed);
    p.stealth = Boolean(data?.stealth); p.kills = clamp(data?.kills, 0, 100000, p.kills); p.deaths = clamp(data?.deaths, 0, 100000, p.deaths); p.score = clamp(data?.score, 0, 10000000, p.score);
    this.broadcast("move", { ...data, sessionId: client.sessionId, name: p.name, hero: p.hero, team: p.team });
  });

  this.onMessage("shoot", (client, data: any) => this.broadcast("shoot", { ...data, sessionId: client.sessionId }));
  this.onMessage("fire", (client, data: any) => this.broadcast("shoot", { ...data, sessionId: client.sessionId }));
  this.onMessage("ability", (client, data: any) => this.broadcast("ability", { ...data, sessionId: client.sessionId }));
  this.onMessage("damage", (client, data: any) => this.broadcast("damage", { ...data, attackerId: client.sessionId }));
  this.onMessage("hit", (client, data: any) => this.broadcast("damage", { ...data, attackerId: client.sessionId }));
  this.onMessage("revive", (client, data: any) => this.broadcast("revive", { ...data, reviverId: client.sessionId }));
  this.onMessage("coop_sync", (client, data: any) => this.broadcast("coop_sync", data));

  this.onMessage("respawn", (client, data: any) => {
    const p = this.state.players.get(client.sessionId); if (!p) return;
    p.x = clamp(data?.x, -10000, 10000, p.x); p.y = clamp(data?.y, -10000, 10000, p.y); p.z = clamp(data?.z, -10000, 10000, p.z);
    p.hp = clamp(data?.hp, 0, p.maxHp, p.maxHp); p.alive = true; p.downed = false;
    this.broadcast("move", { sessionId: client.sessionId, name: p.name, hero: p.hero, team: p.team,
      x:p.x,y:p.y,z:p.z,vx:0,vy:0,vz:0,yaw:p.yaw,pitch:p.pitch,grounded:true,hp:p.hp,maxHp:p.maxHp,
      shield:p.shield,alive:true,downed:false,stealth:p.stealth,kills:p.kills,deaths:p.deaths,score:p.score });
  });
  }

}
