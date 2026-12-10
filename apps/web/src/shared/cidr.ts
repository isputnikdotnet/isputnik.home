// Address ranges for forms that list networks (phone backup's allowed networks).
// The browser's copy of the server's rule in core/cidr.ts: a range "covers" another
// when every address of the second is in the first, so "192.168.2.7/24" covers
// "192.168.2.0/24" and "192.168.0.0/16" covers both. The server checks again on save.

interface Span {
  bits: 32 | 128;
  prefix: number;
  start: bigint;
}

function parseV4(text: string): bigint | null {
  const parts = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text);
  if (!parts) return null;
  let value = 0n;
  for (const part of parts.slice(1)) {
    const n = Number(part);
    if (n > 255) return null;
    value = (value << 8n) | BigInt(n);
  }
  return value;
}

function parseV6(text: string): bigint | null {
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  if (halves.length === 1 ? head.length !== 8 : head.length + tail.length > 7) return null;
  const groups = [...head, ...Array(halves.length === 2 ? 8 - head.length - tail.length : 0).fill("0"), ...tail];
  let value = 0n;
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(group)) return null;
    value = (value << 16n) | BigInt(parseInt(group, 16));
  }
  return value;
}

function spanOf(cidr: string): Span | null {
  const [address, size, extra] = cidr.trim().split("/");
  if (extra !== undefined || !address) return null;
  const v4 = parseV4(address);
  const value = v4 ?? parseV6(address.toLowerCase());
  if (value === null) return null;
  const bits = v4 !== null ? 32 : 128;
  const prefix = size === undefined ? bits : /^\d{1,3}$/.test(size) ? Number(size) : NaN;
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > bits) return null;
  const host = BigInt(bits - prefix);
  return { bits, prefix, start: (value >> host) << host };
}

/** A range written with its size: "192.168.1.0/24", "fd00::/64". */
export function isRange(cidr: string): boolean {
  return cidr.includes("/") && spanOf(cidr) !== null;
}

/** Does `outer` hold every address of `inner`? The same range counts. */
export function rangeCovers(outer: string, inner: string): boolean {
  const a = spanOf(outer);
  const b = spanOf(inner);
  if (!a || !b || a.bits !== b.bits || a.prefix > b.prefix) return false;
  const host = BigInt(a.bits - a.prefix);
  return (b.start >> host) === (a.start >> host);
}
