import { schema, t, type SchemaType } from "@colyseus/schema";

/** Input schema retained for the bundled Colyseus prediction demo. */
export const MoveInput = schema({ moveX: t.int8<-1 | 0 | 1>(), moveY: t.int8<-1 | 0 | 1>() });
export type MoveInput = SchemaType<typeof MoveInput>;

/** State shape consumed by the Nexora Arena browser client and demo. */
export const Player = schema({
  name: t.string(),
  hero: t.string(),
  team: t.string(),
  ready: t.boolean(),
  x: t.number(), y: t.number(), z: t.number(),
  vx: t.number(), vy: t.number(), vz: t.number(),
  yaw: t.number(), pitch: t.number(),
  grounded: t.boolean(),
  hp: t.number(), maxHp: t.number(), shield: t.number(),
  alive: t.boolean(), downed: t.boolean(), stealth: t.boolean(),
  kills: t.number(), deaths: t.number(), score: t.number(),
});
export type Player = SchemaType<typeof Player>;

export const MyRoomState = schema({
  hostId: t.string(),
  category: t.string(),
  format: t.string(),
  maxClients: t.number(),
  phase: t.string(),
  timeRemaining: t.number(),
  targetKills: t.number(),
  players: t.map(Player),
});
export type MyRoomState = SchemaType<typeof MyRoomState>;
