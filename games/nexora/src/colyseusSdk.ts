/**
 * Self-contained Colyseus 0.15 / 0.16 Client SDK implementation.
 *
 * Implements the official Colyseus MatchMake HTTP API and WebSocket binary
 * wire protocol (Protocol codes 9..17, MessagePack encoding/decoding, and
 * @colyseus/schema reflection state decoding). If a global `window.Colyseus`
 * SDK bundle is already loaded at runtime, `createColyseusClient()` delegates
 * to it automatically.
 */

export const Protocol = {
  HANDSHAKE: 9,
  JOIN_ROOM: 10,
  ERROR: 11,
  LEAVE_ROOM: 12,
  ROOM_DATA: 13,
  ROOM_STATE: 14,
  ROOM_STATE_PATCH: 15,
  ROOM_DATA_SCHEMA: 16,
  ROOM_DATA_BYTES: 17,
} as const;

/**
 * Colyseus deployments can return either the legacy nested `room` shape or
 * the flat seat-reservation shape (`name`, `roomId`, `processId`).
 * Keep both forms here and normalize before opening the WebSocket.
 */
export interface SeatReservation {
  room?: {
    clients?: number;
    createdAt?: string;
    maxClients?: number;
    name?: string;
    processId?: string;
    roomId?: string;
    publicAddress?: string;
  };
  name?: string;
  roomId?: string;
  processId?: string;
  publicAddress?: string;
  sessionId: string;
  devMode?: boolean;
}

export interface ColyseusRoomLike<TState = Record<string, unknown>> {
  id: string;
  roomId: string;
  sessionId: string;
  name: string;
  state: TState;
  reconnectionToken?: string;
  send(type: string | number, message?: unknown): void;
  onMessage<T = unknown>(type: string | number, callback: (message: T) => void): () => void;
  onStateChange(callback: (state: TState) => void): () => void;
  onLeave(callback: (code: number) => void): () => void;
  onError(callback: (code: number, message?: string) => void): () => void;
  leave(consented?: boolean): Promise<number>;
}

export interface ColyseusClientLike {
  joinOrCreate<TState = Record<string, unknown>>(
    roomName: string,
    options?: Record<string, unknown>
  ): Promise<ColyseusRoomLike<TState>>;
  create<TState = Record<string, unknown>>(
    roomName: string,
    options?: Record<string, unknown>
  ): Promise<ColyseusRoomLike<TState>>;
  joinById<TState = Record<string, unknown>>(
    roomId: string,
    options?: Record<string, unknown>
  ): Promise<ColyseusRoomLike<TState>>;
  join<TState = Record<string, unknown>>(
    roomName: string,
    options?: Record<string, unknown>
  ): Promise<ColyseusRoomLike<TState>>;
  reconnect<TState = Record<string, unknown>>(
    reconnectionToken: string
  ): Promise<ColyseusRoomLike<TState>>;
}

// ---------------------------------------------------------------------------
// Minimal standards-compliant MessagePack encoder & decoder
// ---------------------------------------------------------------------------

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function encodeMsgPackInto(value: unknown, out: number[]): void {
  if (value === null || value === undefined) {
    out.push(0xc0);
    return;
  }
  if (typeof value === 'boolean') {
    out.push(value ? 0xc3 : 0xc2);
    return;
  }
  if (typeof value === 'number') {
    if (Number.isInteger(value) && Number.isFinite(value)) {
      if (value >= 0 && value <= 0x7f) {
        out.push(value);
        return;
      }
      if (value < 0 && value >= -32) {
        out.push(0xe0 | (value + 32));
        return;
      }
      if (value >= 0 && value <= 0xff) {
        out.push(0xcc, value);
        return;
      }
      if (value >= 0 && value <= 0xffff) {
        out.push(0xcd, (value >>> 8) & 0xff, value & 0xff);
        return;
      }
      if (value >= 0 && value <= 0xffffffff) {
        out.push(0xce, (value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff);
        return;
      }
      if (value >= -128 && value <= 127) {
        out.push(0xd0, value & 0xff);
        return;
      }
      if (value >= -32768 && value <= 32767) {
        out.push(0xd1, (value >> 8) & 0xff, value & 0xff);
        return;
      }
      if (value >= -2147483648 && value <= 2147483647) {
        out.push(0xd2, (value >> 24) & 0xff, (value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff);
        return;
      }
    }
    // float64
    const buf = new ArrayBuffer(8);
    new DataView(buf).setFloat64(0, value, false);
    const bytes = new Uint8Array(buf);
    out.push(0xcb, bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7]);
    return;
  }
  if (typeof value === 'string') {
    const utf8 = textEncoder.encode(value);
    const len = utf8.length;
    if (len <= 31) {
      out.push(0xa0 | len);
    } else if (len <= 0xff) {
      out.push(0xd9, len);
    } else if (len <= 0xffff) {
      out.push(0xda, (len >>> 8) & 0xff, len & 0xff);
    } else {
      out.push(0xdb, (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff);
    }
    for (let i = 0; i < len; i++) out.push(utf8[i]);
    return;
  }
  if (value instanceof Uint8Array) {
    const len = value.length;
    if (len <= 0xff) {
      out.push(0xc4, len);
    } else if (len <= 0xffff) {
      out.push(0xc5, (len >>> 8) & 0xff, len & 0xff);
    } else {
      out.push(0xc6, (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff);
    }
    for (let i = 0; i < len; i++) out.push(value[i]);
    return;
  }
  if (Array.isArray(value)) {
    const len = value.length;
    if (len <= 15) {
      out.push(0x90 | len);
    } else if (len <= 0xffff) {
      out.push(0xdc, (len >>> 8) & 0xff, len & 0xff);
    } else {
      out.push(0xdd, (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff);
    }
    for (let i = 0; i < len; i++) encodeMsgPackInto(value[i], out);
    return;
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
    const len = entries.length;
    if (len <= 15) {
      out.push(0x80 | len);
    } else if (len <= 0xffff) {
      out.push(0xde, (len >>> 8) & 0xff, len & 0xff);
    } else {
      out.push(0xdf, (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff);
    }
    for (const [k, v] of entries) {
      encodeMsgPackInto(k, out);
      encodeMsgPackInto(v, out);
    }
  }
}

interface DecodeCursor {
  bytes: Uint8Array;
  view: DataView;
  offset: number;
}

function decodeMsgPack(cursor: DecodeCursor): unknown {
  if (cursor.offset >= cursor.bytes.length) return undefined;
  const b = cursor.bytes[cursor.offset++];

  // Positive fixint
  if (b <= 0x7f) return b;
  // Fixmap
  if (b >= 0x80 && b <= 0x8f) return decodeMap(cursor, b & 0x0f);
  // Fixarray
  if (b >= 0x90 && b <= 0x9f) return decodeArray(cursor, b & 0x0f);
  // Fixstr
  if (b >= 0xa0 && b <= 0xbf) return decodeStr(cursor, b & 0x1f);
  // Negative fixint
  if (b >= 0xe0) return b - 256;

  switch (b) {
    case 0xc0:
      return null;
    case 0xc2:
      return false;
    case 0xc3:
      return true;
    case 0xc4: {
      const len = cursor.bytes[cursor.offset++];
      const slice = cursor.bytes.slice(cursor.offset, cursor.offset + len);
      cursor.offset += len;
      return slice;
    }
    case 0xc5: {
      const len = cursor.view.getUint16(cursor.offset, false);
      cursor.offset += 2;
      const slice = cursor.bytes.slice(cursor.offset, cursor.offset + len);
      cursor.offset += len;
      return slice;
    }
    case 0xc6: {
      const len = cursor.view.getUint32(cursor.offset, false);
      cursor.offset += 4;
      const slice = cursor.bytes.slice(cursor.offset, cursor.offset + len);
      cursor.offset += len;
      return slice;
    }
    case 0xca: {
      const val = cursor.view.getFloat32(cursor.offset, false);
      cursor.offset += 4;
      return val;
    }
    case 0xcb: {
      const val = cursor.view.getFloat64(cursor.offset, false);
      cursor.offset += 8;
      return val;
    }
    case 0xcc:
      return cursor.bytes[cursor.offset++];
    case 0xcd: {
      const val = cursor.view.getUint16(cursor.offset, false);
      cursor.offset += 2;
      return val;
    }
    case 0xce: {
      const val = cursor.view.getUint32(cursor.offset, false);
      cursor.offset += 4;
      return val;
    }
    case 0xcf: {
      const hi = cursor.view.getUint32(cursor.offset, false);
      const lo = cursor.view.getUint32(cursor.offset + 4, false);
      cursor.offset += 8;
      return hi * 4294967296 + lo;
    }
    case 0xd0: {
      const val = cursor.view.getInt8(cursor.offset);
      cursor.offset += 1;
      return val;
    }
    case 0xd1: {
      const val = cursor.view.getInt16(cursor.offset, false);
      cursor.offset += 2;
      return val;
    }
    case 0xd2: {
      const val = cursor.view.getInt32(cursor.offset, false);
      cursor.offset += 4;
      return val;
    }
    case 0xd3: {
      const hi = cursor.view.getInt32(cursor.offset, false);
      const lo = cursor.view.getUint32(cursor.offset + 4, false);
      cursor.offset += 8;
      return hi * 4294967296 + lo;
    }
    case 0xd9:
      return decodeStr(cursor, cursor.bytes[cursor.offset++]);
    case 0xda: {
      const len = cursor.view.getUint16(cursor.offset, false);
      cursor.offset += 2;
      return decodeStr(cursor, len);
    }
    case 0xdb: {
      const len = cursor.view.getUint32(cursor.offset, false);
      cursor.offset += 4;
      return decodeStr(cursor, len);
    }
    case 0xdc: {
      const len = cursor.view.getUint16(cursor.offset, false);
      cursor.offset += 2;
      return decodeArray(cursor, len);
    }
    case 0xdd: {
      const len = cursor.view.getUint32(cursor.offset, false);
      cursor.offset += 4;
      return decodeArray(cursor, len);
    }
    case 0xde: {
      const len = cursor.view.getUint16(cursor.offset, false);
      cursor.offset += 2;
      return decodeMap(cursor, len);
    }
    case 0xdf: {
      const len = cursor.view.getUint32(cursor.offset, false);
      cursor.offset += 4;
      return decodeMap(cursor, len);
    }
    default:
      return undefined;
  }
}

function decodeStr(cursor: DecodeCursor, len: number): string {
  const slice = cursor.bytes.subarray(cursor.offset, cursor.offset + len);
  cursor.offset += len;
  return textDecoder.decode(slice);
}

function decodeArray(cursor: DecodeCursor, len: number): unknown[] {
  const arr: unknown[] = [];
  for (let i = 0; i < len; i++) arr.push(decodeMsgPack(cursor));
  return arr;
}

function decodeMap(cursor: DecodeCursor, len: number): Record<string, unknown> {
  const obj: Record<string, unknown> = {};
  for (let i = 0; i < len; i++) {
    const k = String(decodeMsgPack(cursor));
    obj[k] = decodeMsgPack(cursor);
  }
  return obj;
}

// ---------------------------------------------------------------------------
// Colyseus Schema (@colyseus/schema v2) primitive & reflection helpers
// ---------------------------------------------------------------------------

function readSchemaString(bytes: Uint8Array, it: { offset: number }): string {
  const prefix = bytes[it.offset++];
  let length = 0;
  if (prefix >= 0xa0 && prefix <= 0xbf) {
    length = prefix & 0x1f;
  } else if (prefix === 0xd9) {
    length = bytes[it.offset++];
  } else if (prefix === 0xda) {
    length = bytes[it.offset++] | (bytes[it.offset++] << 8);
  } else if (prefix === 0xdb) {
    length =
      (bytes[it.offset++] |
        (bytes[it.offset++] << 8) |
        (bytes[it.offset++] << 16) |
        (bytes[it.offset++] << 24)) >>> 0;
  }
  const str = textDecoder.decode(bytes.subarray(it.offset, it.offset + length));
  it.offset += length;
  return str;
}

function readSchemaNumber(bytes: Uint8Array, view: DataView, it: { offset: number }): number {
  const prefix = bytes[it.offset++];
  if (prefix < 0x80) return prefix;
  if (prefix >= 0xe0) return prefix - 256;
  switch (prefix) {
    case 0xca: {
      const v = view.getFloat32(it.offset, true);
      it.offset += 4;
      return v;
    }
    case 0xcb: {
      const v = view.getFloat64(it.offset, true);
      it.offset += 8;
      return v;
    }
    case 0xcc:
      return bytes[it.offset++];
    case 0xcd: {
      const v = view.getUint16(it.offset, true);
      it.offset += 2;
      return v;
    }
    case 0xce: {
      const v = view.getUint32(it.offset, true);
      it.offset += 4;
      return v;
    }
    case 0xd0: {
      const v = view.getInt8(it.offset);
      it.offset += 1;
      return v;
    }
    case 0xd1: {
      const v = view.getInt16(it.offset, true);
      it.offset += 2;
      return v;
    }
    case 0xd2: {
      const v = view.getInt32(it.offset, true);
      it.offset += 4;
      return v;
    }
    default:
      return 0;
  }
}

function readSchemaPrimitive(type: string, bytes: Uint8Array, view: DataView, it: { offset: number }): unknown {
  switch (type) {
    case 'string':
      return readSchemaString(bytes, it);
    case 'boolean':
      return bytes[it.offset++] > 0;
    case 'int8': {
      const v = view.getInt8(it.offset);
      it.offset += 1;
      return v;
    }
    case 'uint8':
      return bytes[it.offset++];
    case 'int16': {
      const v = view.getInt16(it.offset, true);
      it.offset += 2;
      return v;
    }
    case 'uint16': {
      const v = view.getUint16(it.offset, true);
      it.offset += 2;
      return v;
    }
    case 'int32': {
      const v = view.getInt32(it.offset, true);
      it.offset += 4;
      return v;
    }
    case 'uint32': {
      const v = view.getUint32(it.offset, true);
      it.offset += 4;
      return v;
    }
    case 'float32': {
      const v = view.getFloat32(it.offset, true);
      it.offset += 4;
      return v;
    }
    case 'float64': {
      const v = view.getFloat64(it.offset, true);
      it.offset += 8;
      return v;
    }
    case 'number':
      return readSchemaNumber(bytes, view, it);
    default:
      return readSchemaNumber(bytes, view, it);
  }
}

// @colyseus/schema v2 operation codes
const OP_ADD = 128;
const OP_REPLACE = 0;
const OP_DELETE = 64;
const OP_DELETE_AND_ADD = 192;
const OP_CLEAR = 10;
const SWITCH_TO_STRUCTURE = 255;

interface ReflectionFieldDef {
  name: string;
  type: string;
  referencedType?: number;
}

interface ReflectionTypeDef {
  id: number;
  extendsId: number;
  fields: ReflectionFieldDef[];
}

class SchemaDecoder {
  private types = new Map<number, ReflectionTypeDef>();
  private rootTypeId = 0;
  private refs = new Map<number, { obj: Record<string, unknown> | Map<string, unknown> | unknown[]; kind: 'struct' | 'map' | 'array'; typeId?: number; itemType?: string; itemRefType?: number }>();
  public state: Record<string, unknown> = {};
  private initialized = false;

  public handshake(bytes: Uint8Array, offset: number): void {
    try {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const it = { offset };
      // Built-in reflection schema:
      // Reflection: 0=types (array:ReflectionType), 1=rootType (number)
      // ReflectionType: 0=id (number), 1=extendsId (number), 2=fields (array:ReflectionField)
      // ReflectionField: 0=name (string), 1=type (string), 2=referencedType (number)
      const tempTypes = new Map<number, ReflectionTypeDef>();
      const refMap = new Map<number, unknown>();
      const rootObj: { types: ReflectionTypeDef[]; rootType: number } = { types: [], rootType: 0 };
      refMap.set(0, rootObj);

      let currentRefId = 0;
      let currentKind: 'root' | 'typesArr' | 'type' | 'fieldsArr' | 'field' = 'root';
      const refKinds = new Map<number, 'root' | 'typesArr' | 'type' | 'fieldsArr' | 'field'>();
      refKinds.set(0, 'root');

      while (it.offset < bytes.length) {
        const b = bytes[it.offset];
        if (b === SWITCH_TO_STRUCTURE) {
          it.offset++;
          currentRefId = readSchemaNumber(bytes, view, it);
          currentKind = refKinds.get(currentRefId) || 'root';
          continue;
        }

        const op = b & 0xc0;
        const fieldIndex = b & 0x3f;
        it.offset++;

        if (currentKind === 'root') {
          if (fieldIndex === 0) {
            const arrRefId = readSchemaNumber(bytes, view, it);
            refKinds.set(arrRefId, 'typesArr');
            refMap.set(arrRefId, rootObj.types);
          } else if (fieldIndex === 1) {
            rootObj.rootType = readSchemaNumber(bytes, view, it);
          }
        } else if (currentKind === 'typesArr') {
          if (op === OP_ADD || op === OP_REPLACE || op === OP_DELETE_AND_ADD) {
            const idx = readSchemaNumber(bytes, view, it);
            const childRefId = readSchemaNumber(bytes, view, it);
            const td: ReflectionTypeDef = { id: idx, extendsId: -1, fields: [] };
            rootObj.types[idx] = td;
            refMap.set(childRefId, td);
            refKinds.set(childRefId, 'type');
          }
        } else if (currentKind === 'type') {
          const td = refMap.get(currentRefId) as ReflectionTypeDef;
          if (!td) break;
          if (fieldIndex === 0) td.id = readSchemaNumber(bytes, view, it);
          else if (fieldIndex === 1) td.extendsId = readSchemaNumber(bytes, view, it);
          else if (fieldIndex === 2) {
            const arrRefId = readSchemaNumber(bytes, view, it);
            refMap.set(arrRefId, td.fields);
            refKinds.set(arrRefId, 'fieldsArr');
          }
        } else if (currentKind === 'fieldsArr') {
          const arr = refMap.get(currentRefId) as ReflectionFieldDef[];
          if (!arr) break;
          if (op === OP_ADD || op === OP_REPLACE || op === OP_DELETE_AND_ADD) {
            const idx = readSchemaNumber(bytes, view, it);
            const childRefId = readSchemaNumber(bytes, view, it);
            const fd: ReflectionFieldDef = { name: '', type: '' };
            arr[idx] = fd;
            refMap.set(childRefId, fd);
            refKinds.set(childRefId, 'field');
          }
        } else if (currentKind === 'field') {
          const fd = refMap.get(currentRefId) as ReflectionFieldDef;
          if (!fd) break;
          if (fieldIndex === 0) fd.name = readSchemaString(bytes, it);
          else if (fieldIndex === 1) fd.type = readSchemaString(bytes, it);
          else if (fieldIndex === 2) fd.referencedType = readSchemaNumber(bytes, view, it);
        }
      }

      for (const t of rootObj.types) {
        if (t) tempTypes.set(t.id, t);
      }
      if (tempTypes.size > 0) {
        this.types = tempTypes;
        this.rootTypeId = rootObj.rootType;
        this.refs.clear();
        this.state = {};
        this.refs.set(0, { obj: this.state, kind: 'struct', typeId: this.rootTypeId });
        this.initialized = true;
      }
    } catch {
      this.initialized = false;
    }
  }

  public decode(bytes: Uint8Array, offset: number): boolean {
    if (!this.initialized) return false;
    try {
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const it = { offset };
      let currentRefId = 0;

      while (it.offset < bytes.length) {
        const byte = bytes[it.offset];
        if (byte === SWITCH_TO_STRUCTURE) {
          it.offset++;
          currentRefId = readSchemaNumber(bytes, view, it);
          continue;
        }

        const entry = this.refs.get(currentRefId);
        if (!entry) break;

        if (entry.kind === 'struct') {
          const op = byte & 0xc0;
          const fieldIndex = byte & 0x3f;
          it.offset++;
          const typeDef = this.types.get(entry.typeId ?? 0);
          const field = typeDef?.fields[fieldIndex];
          if (!field) break;
          const obj = entry.obj as Record<string, unknown>;

          if (op === OP_DELETE) {
            delete obj[field.name];
            continue;
          }

          if (field.type === 'ref') {
            const childRefId = readSchemaNumber(bytes, view, it);
            if (!this.refs.has(childRefId)) {
              const childObj: Record<string, unknown> = {};
              this.refs.set(childRefId, { obj: childObj, kind: 'struct', typeId: field.referencedType });
            }
            obj[field.name] = this.refs.get(childRefId)!.obj;
          } else if (field.type.startsWith('map:')) {
            const childRefId = readSchemaNumber(bytes, view, it);
            const itemType = field.type.slice(4);
            if (!this.refs.has(childRefId)) {
              const mapObj = new Map<string, unknown>();
              this.refs.set(childRefId, {
                obj: mapObj,
                kind: 'map',
                itemType,
                itemRefType: field.referencedType,
              });
            }
            obj[field.name] = this.refs.get(childRefId)!.obj;
          } else if (field.type.startsWith('array:')) {
            const childRefId = readSchemaNumber(bytes, view, it);
            const itemType = field.type.slice(6);
            if (!this.refs.has(childRefId)) {
              const arrObj: unknown[] = [];
              this.refs.set(childRefId, {
                obj: arrObj,
                kind: 'array',
                itemType,
                itemRefType: field.referencedType,
              });
            }
            obj[field.name] = this.refs.get(childRefId)!.obj;
          } else {
            obj[field.name] = readSchemaPrimitive(field.type, bytes, view, it);
          }
        } else if (entry.kind === 'map') {
          const op = byte;
          it.offset++;
          const map = entry.obj as Map<string, unknown>;
          if (op === OP_CLEAR) {
            map.clear();
            continue;
          }
          const fieldIdx = readSchemaNumber(bytes, view, it);
          let key: string;
          if (op === OP_ADD || op === OP_DELETE_AND_ADD) {
            key = readSchemaString(bytes, it);
            (map as unknown as Record<string, string>)[`__k_${fieldIdx}`] = key;
          } else {
            key = (map as unknown as Record<string, string>)[`__k_${fieldIdx}`] ?? String(fieldIdx);
          }
          if (op === OP_DELETE) {
            map.delete(key);
            continue;
          }
          if (entry.itemType === 'ref') {
            const childRefId = readSchemaNumber(bytes, view, it);
            if (!this.refs.has(childRefId)) {
              const childObj: Record<string, unknown> = {};
              this.refs.set(childRefId, { obj: childObj, kind: 'struct', typeId: entry.itemRefType });
            }
            map.set(key, this.refs.get(childRefId)!.obj);
          } else {
            map.set(key, readSchemaPrimitive(entry.itemType || 'string', bytes, view, it));
          }
        } else if (entry.kind === 'array') {
          const op = byte;
          it.offset++;
          const arr = entry.obj as unknown[];
          if (op === OP_CLEAR) {
            arr.length = 0;
            continue;
          }
          const idx = readSchemaNumber(bytes, view, it);
          if (op === OP_DELETE) {
            arr.splice(idx, 1);
            continue;
          }
          if (entry.itemType === 'ref') {
            const childRefId = readSchemaNumber(bytes, view, it);
            if (!this.refs.has(childRefId)) {
              const childObj: Record<string, unknown> = {};
              this.refs.set(childRefId, { obj: childObj, kind: 'struct', typeId: entry.itemRefType });
            }
            arr[idx] = this.refs.get(childRefId)!.obj;
          } else {
            arr[idx] = readSchemaPrimitive(entry.itemType || 'string', bytes, view, it);
          }
        }
      }
      return true;
    } catch {
      return false;
    }
  }
}

// ---------------------------------------------------------------------------
// Colyseus Room & Client
// ---------------------------------------------------------------------------

export class ColyseusRoom<TState = Record<string, unknown>> implements ColyseusRoomLike<TState> {
  public id: string;
  public roomId: string;
  public sessionId: string;
  public name: string;
  public state: TState = {} as TState;
  public reconnectionToken = '';
  public serializerId = '';

  private ws: WebSocket | null = null;
  private schemaDecoder = new SchemaDecoder();
  private messageHandlers = new Map<string | number, Set<(msg: unknown) => void>>();
  private stateHandlers = new Set<(state: TState) => void>();
  private leaveHandlers = new Set<(code: number) => void>();
  private errorHandlers = new Set<(code: number, message?: string) => void>();
  private hasJoined = false;
  private leaving = false;

  constructor(name: string, roomId: string, sessionId: string) {
    this.name = name;
    this.id = roomId;
    this.roomId = roomId;
    this.sessionId = sessionId;
  }

  public connect(wsUrl: string): Promise<ColyseusRoom<TState>> {
    return new Promise((resolve, reject) => {
      let settled = false;
      const timeoutId = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          try {
            this.ws?.close();
          } catch {
            // ignore
          }
          reject(new Error('Connection timed out waiting for Colyseus room handshake.'));
        }
      }, 10000);

      try {
        this.ws = new WebSocket(wsUrl);
        this.ws.binaryType = 'arraybuffer';
      } catch (err) {
        window.clearTimeout(timeoutId);
        reject(err instanceof Error ? err : new Error(String(err)));
        return;
      }

      this.ws.onerror = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timeoutId);
          reject(new Error('WebSocket connection to Colyseus room failed.'));
        }
        if (!this.leaving) {
          this.errorHandlers.forEach((cb) => cb(1006, 'WebSocket connection error'));
        }
      };

      this.ws.onclose = (ev) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timeoutId);
          reject(new Error(`Room connection closed before join (code ${ev.code}).`));
        }
        this.leaveHandlers.forEach((cb) => cb(ev.code));
      };

      this.ws.onmessage = (ev) => {
        if (!(ev.data instanceof ArrayBuffer)) return;
        const bytes = new Uint8Array(ev.data);
        if (bytes.length === 0) return;

        const code = bytes[0];
        const it = { offset: 1 };

        if (code === Protocol.JOIN_ROOM) {
          try {
            if (it.offset < bytes.length) {
              const rawToken = readSchemaString(bytes, it);
              this.reconnectionToken = rawToken
                ? rawToken.includes(':')
                  ? rawToken
                  : `${this.roomId}:${rawToken}`
                : '';
            }
            if (it.offset < bytes.length) {
              this.serializerId = readSchemaString(bytes, it);
            }
            if (this.serializerId === 'schema' && it.offset < bytes.length) {
              this.schemaDecoder.handshake(bytes, it.offset);
            }
          } catch {
            // Continue join even if optional handshake metadata differs
          }

          // Acknowledge join to server
          this.sendRaw(new Uint8Array([Protocol.JOIN_ROOM]));
          this.hasJoined = true;

          if (!settled) {
            settled = true;
            window.clearTimeout(timeoutId);
            resolve(this);
          }
          return;
        }

        if (code === Protocol.HANDSHAKE) {
          if (it.offset < bytes.length) {
            this.schemaDecoder.handshake(bytes, it.offset);
          }
          return;
        }

        if (code === Protocol.ERROR) {
          const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
          const errCode = readSchemaNumber(bytes, view, it);
          const errMsg = it.offset < bytes.length ? readSchemaString(bytes, it) : 'Room error';
          this.errorHandlers.forEach((cb) => cb(errCode, errMsg));
          if (!settled) {
            settled = true;
            window.clearTimeout(timeoutId);
            reject(new Error(`Colyseus error ${errCode}: ${errMsg}`));
          }
          return;
        }

        if (code === Protocol.LEAVE_ROOM) {
          this.leaving = true;
          this.sendRaw(new Uint8Array([Protocol.LEAVE_ROOM]));
          this.ws?.close(1000, 'Consented leave');
          return;
        }

        if (code === Protocol.ROOM_STATE || code === Protocol.ROOM_STATE_PATCH) {
          if (this.serializerId === 'schema') {
            if (this.schemaDecoder.decode(bytes, it.offset)) {
              this.state = this.schemaDecoder.state as TState;
              this.stateHandlers.forEach((cb) => cb(this.state));
            }
          } else {
            try {
              const cursor: DecodeCursor = {
                bytes,
                view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
                offset: it.offset,
              };
              const decoded = decodeMsgPack(cursor);
              if (decoded && typeof decoded === 'object') {
                this.state = decoded as TState;
                this.stateHandlers.forEach((cb) => cb(this.state));
              }
            } catch {
              // Ignore unknown serializer format
            }
          }
          return;
        }

        if (code === Protocol.ROOM_DATA) {
          const cursor: DecodeCursor = {
            bytes,
            view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
            offset: 1,
          };
          const msgType = decodeMsgPack(cursor) as string | number;
          const payload = cursor.offset < bytes.length ? decodeMsgPack(cursor) : undefined;
          this.dispatchMessage(msgType, payload);
          return;
        }

        if (code === Protocol.ROOM_DATA_BYTES) {
          const cursor: DecodeCursor = {
            bytes,
            view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
            offset: 1,
          };
          const msgType = decodeMsgPack(cursor) as string | number;
          const payload = bytes.subarray(cursor.offset);
          this.dispatchMessage(msgType, payload);
        }
      };
    });
  }

  private dispatchMessage(type: string | number, payload: unknown): void {
    const handlers = this.messageHandlers.get(type);
    if (handlers) {
      handlers.forEach((cb) => cb(payload));
    }
    const wildcard = this.messageHandlers.get('*');
    if (wildcard) {
      wildcard.forEach((cb) => (cb as (t: string | number, m: unknown) => void)(type, payload));
    }
  }

  private sendRaw(data: Uint8Array): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(data);
    }
  }

  public send(type: string | number, message?: unknown): void {
    if (!this.hasJoined || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const out: number[] = [Protocol.ROOM_DATA];
    encodeMsgPackInto(type, out);
    if (message !== undefined) {
      encodeMsgPackInto(message, out);
    }
    this.sendRaw(new Uint8Array(out));
  }

  public onMessage<T = unknown>(type: string | number, callback: (message: T) => void): () => void {
    let set = this.messageHandlers.get(type);
    if (!set) {
      set = new Set();
      this.messageHandlers.set(type, set);
    }
    const wrapped = callback as (msg: unknown) => void;
    set.add(wrapped);
    return () => set?.delete(wrapped);
  }

  public onStateChange(callback: (state: TState) => void): () => void {
    this.stateHandlers.add(callback);
    return () => this.stateHandlers.delete(callback);
  }

  public onLeave(callback: (code: number) => void): () => void {
    this.leaveHandlers.add(callback);
    return () => this.leaveHandlers.delete(callback);
  }

  public onError(callback: (code: number, message?: string) => void): () => void {
    this.errorHandlers.add(callback);
    return () => this.errorHandlers.delete(callback);
  }

  public leave(consented = true): Promise<number> {
    return new Promise((resolve) => {
      if (!this.ws || this.ws.readyState === WebSocket.CLOSED) {
        resolve(1000);
        return;
      }
      this.leaving = true;
      const done = (code: number) => resolve(code);
      this.onLeave(done);
      if (consented && this.ws.readyState === WebSocket.OPEN) {
        this.sendRaw(new Uint8Array([Protocol.LEAVE_ROOM]));
      }
      try {
        this.ws.close(1000, consented ? 'Consented leave' : 'Leave');
      } catch {
        resolve(1000);
      }
    });
  }

  public isLeaving(): boolean {
    return this.leaving;
  }
}

export class ColyseusClient implements ColyseusClientLike {
  private httpEndpoint: string;
  private wsEndpoint: string;

  constructor(endpoint: string) {
    const clean = endpoint.replace(/\/+$/, '');
    if (clean.startsWith('ws://')) {
      this.wsEndpoint = clean;
      this.httpEndpoint = clean.replace(/^ws:\/\//, 'http://');
    } else if (clean.startsWith('wss://')) {
      this.wsEndpoint = clean;
      this.httpEndpoint = clean.replace(/^wss:\/\//, 'https://');
    } else if (clean.startsWith('http://')) {
      this.httpEndpoint = clean;
      this.wsEndpoint = clean.replace(/^http:\/\//, 'ws://');
    } else {
      this.httpEndpoint = clean.startsWith('https://') ? clean : `https://${clean}`;
      this.wsEndpoint = this.httpEndpoint.replace(/^https:\/\//, 'wss://');
    }
  }

  public joinOrCreate<TState = Record<string, unknown>>(
    roomName: string,
    options: Record<string, unknown> = {}
  ): Promise<ColyseusRoomLike<TState>> {
    return this.createMatchMakeRequest<TState>('joinOrCreate', roomName, options);
  }

  public create<TState = Record<string, unknown>>(
    roomName: string,
    options: Record<string, unknown> = {}
  ): Promise<ColyseusRoomLike<TState>> {
    return this.createMatchMakeRequest<TState>('create', roomName, options);
  }

  public joinById<TState = Record<string, unknown>>(
    roomId: string,
    options: Record<string, unknown> = {}
  ): Promise<ColyseusRoomLike<TState>> {
    return this.createMatchMakeRequest<TState>('joinById', roomId, options);
  }

  public join<TState = Record<string, unknown>>(
    roomName: string,
    options: Record<string, unknown> = {}
  ): Promise<ColyseusRoomLike<TState>> {
    return this.createMatchMakeRequest<TState>('join', roomName, options);
  }

  public reconnect<TState = Record<string, unknown>>(
    reconnectionToken: string
  ): Promise<ColyseusRoomLike<TState>> {
    const colonIdx = reconnectionToken.indexOf(':');
    if (colonIdx <= 0) {
      return Promise.reject(new Error('Invalid Colyseus reconnection token.'));
    }
    const roomId = reconnectionToken.slice(0, colonIdx);
    const token = reconnectionToken.slice(colonIdx + 1);
    return this.createMatchMakeRequest<TState>('reconnect', roomId, {
      reconnectionToken: token,
    });
  }

  private async createMatchMakeRequest<TState>(
    method: string,
    roomNameOrId: string,
    options: Record<string, unknown>
  ): Promise<ColyseusRoomLike<TState>> {
    const url = `${this.httpEndpoint}/matchmake/${method}/${encodeURIComponent(roomNameOrId)}`;
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 10000);
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        mode: 'cors',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(options),
        signal: controller.signal,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(`Connection timed out reaching ${this.httpEndpoint} (10s).`);
      }
      throw err;
    } finally {
      window.clearTimeout(timeoutId);
    }

    let data: SeatReservation & { error?: string; code?: number };
    const rawText = await res.text();
    try {
      data = JSON.parse(rawText) as SeatReservation & { error?: string; code?: number };
    } catch {
      throw new Error(
        `Matchmaking HTTP ${res.status}: ${res.statusText || 'Invalid server response'}${rawText ? ` (${rawText.slice(0, 80)})` : ''}`
      );
    }

    if (!res.ok || data.error) {
      const codeStr = typeof data.code === 'number' ? ` [code ${data.code}]` : '';
      throw new Error(`${data.error || `Matchmaking failed (HTTP ${res.status})`}${codeStr}`);
    }

    // Current Colyseus matchmaking responses are commonly flat:
    // { name, roomId, processId, sessionId }. Older deployments may wrap
    // room metadata in `room`. Normalize both formats before using them.
    const roomInfo = data.room ?? {
      name: data.name,
      roomId: data.roomId,
      processId: data.processId,
      publicAddress: data.publicAddress,
    };

    if (!roomInfo.roomId || !data.sessionId) {
      throw new Error(
        `Colyseus returned an incomplete seat reservation (roomId: ${String(roomInfo.roomId ?? 'missing')}, sessionId: ${data.sessionId ? 'present' : 'missing'}).`
      );
    }

    const reservation: SeatReservation = { room: roomInfo, sessionId: data.sessionId };
    const wsUrl = this.buildWsUrl(reservation);
    const room = new ColyseusRoom<TState>(roomInfo.name || roomNameOrId, roomInfo.roomId, data.sessionId);
    return room.connect(wsUrl);
  }

  private buildWsUrl(reservation: SeatReservation): string {
    const room = reservation.room!;
    const { sessionId } = reservation;
    const isSecure =
      this.wsEndpoint.startsWith('wss://') ||
      (typeof window !== 'undefined' && window.location?.protocol === 'https:');
    const protocol = isSecure ? 'wss://' : 'ws://';
    let base = this.wsEndpoint;
    if (room.publicAddress) {
      const stripped = room.publicAddress
        .replace(/^https?:\/\//, '')
        .replace(/^wss?:\/\//, '')
        .replace(/\/+$/, '');
      base = `${protocol}${stripped}`;
    } else if (isSecure && base.startsWith('ws://')) {
      base = base.replace(/^ws:\/\//, 'wss://');
    }
    const processSeg = room.processId ? `/${encodeURIComponent(room.processId)}` : '';
    return `${base}${processSeg}/${encodeURIComponent(room.roomId)}?sessionId=${encodeURIComponent(sessionId)}`;
  }
}

declare global {
  interface Window {
    Colyseus?: {
      Client: new (endpoint: string) => ColyseusClientLike;
    };
  }
}

/**
 * Returns a Colyseus Client connected to `endpoint`. Uses global `window.Colyseus.Client`
 * if an external Colyseus SDK script is present, otherwise uses the built-in Colyseus SDK.
 */
export function createColyseusClient(endpoint: string): ColyseusClientLike {
  if (typeof window !== 'undefined' && window.Colyseus?.Client) {
    return new window.Colyseus.Client(endpoint);
  }
  return new ColyseusClient(endpoint);
}
