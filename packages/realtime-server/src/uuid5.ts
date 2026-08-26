import { createHash } from "node:crypto";

const UUID_PATTERN =
  /^([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})$/i;

function uuidToBytes(uuid: string): Buffer {
  const match = UUID_PATTERN.exec(uuid);
  if (!match) throw new TypeError(`Invalid UUID namespace: ${uuid}`);
  return Buffer.from(match.slice(1).join(""), "hex");
}

/**
 * Deterministic RFC 4122 UUIDv5 (namespace + name, SHA-1 based). Node's
 * built-in `crypto.randomUUID` only produces v4 (random) UUIDs, so this
 * module implements v5 directly rather than pulling in the `uuid` package
 * for a single well-understood algorithm. Used to derive
 * `eventId = UUIDv5('event', commandId + ':' + ordinal)` per the frozen
 * decision log convention: a replay of the same command never mints new
 * event ids, so acceptance oracles can predict them without observing the DB.
 */
export function uuidv5(namespace: string, name: string): string {
  const namespaceBytes = uuidToBytes(namespace);
  const hash = createHash("sha1").update(namespaceBytes).update(name, "utf8").digest();

  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50; // version 5
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variant RFC4122

  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Fixed namespace for domain event ids, frozen for this epic. */
export const EVENT_ID_NAMESPACE = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";

export function deriveEventId(commandId: string, ordinal: number): string {
  return uuidv5(EVENT_ID_NAMESPACE, `${commandId}:${ordinal}`);
}
