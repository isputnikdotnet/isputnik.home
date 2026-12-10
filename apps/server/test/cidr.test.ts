import { describe, expect, it } from "vitest";
import { cidrCovers, ipInCidr, ipInAnyCidr, isPrivateIp, isValidCidr, ipNetworkKey } from "../src/core/cidr.js";

describe("ipInCidr (IPv4)", () => {
  it("matches an address inside the range", () => {
    expect(ipInCidr("192.168.1.50", "192.168.0.0/16")).toBe(true);
    expect(ipInCidr("10.1.2.3", "10.0.0.0/8")).toBe(true);
    expect(ipInCidr("127.0.0.1", "127.0.0.0/8")).toBe(true);
  });

  it("rejects an address outside the range", () => {
    expect(ipInCidr("192.168.1.50", "192.168.2.0/24")).toBe(false);
    expect(ipInCidr("8.8.8.8", "10.0.0.0/8")).toBe(false);
  });

  it("treats a bare address as a single host", () => {
    expect(ipInCidr("192.168.1.5", "192.168.1.5")).toBe(true);
    expect(ipInCidr("192.168.1.6", "192.168.1.5")).toBe(false);
  });

  it("handles /32 and the whole space", () => {
    expect(ipInCidr("1.2.3.4", "1.2.3.4/32")).toBe(true);
    expect(ipInCidr("1.2.3.4", "0.0.0.0/0")).toBe(true);
  });
});

describe("ipInCidr (IPv6 & mapped)", () => {
  it("matches loopback, link-local, and ULA", () => {
    expect(ipInCidr("::1", "::1/128")).toBe(true);
    expect(ipInCidr("fe80::abcd", "fe80::/10")).toBe(true);
    expect(ipInCidr("fc00::1", "fc00::/7")).toBe(true);
  });

  it("does not match across ranges", () => {
    expect(ipInCidr("2001:db8::1", "fe80::/10")).toBe(false);
  });

  it("treats ::ffff: mapped addresses as IPv4", () => {
    expect(ipInCidr("::ffff:192.168.1.10", "192.168.0.0/16")).toBe(true);
  });

  it("never matches across IP versions", () => {
    expect(ipInCidr("192.168.1.1", "fe80::/10")).toBe(false);
    expect(ipInCidr("::1", "10.0.0.0/8")).toBe(false);
  });
});

describe("ipInAnyCidr / isValidCidr", () => {
  it("matches if any range contains the ip", () => {
    expect(ipInAnyCidr("10.0.0.5", ["192.168.0.0/16", "10.0.0.0/8"])).toBe(true);
    expect(ipInAnyCidr("8.8.8.8", ["192.168.0.0/16", "10.0.0.0/8"])).toBe(false);
  });

  it("validates address and CIDR forms", () => {
    expect(isValidCidr("192.168.0.0/16")).toBe(true);
    expect(isValidCidr("192.168.0.1")).toBe(true);
    expect(isValidCidr("fe80::/10")).toBe(true);
    expect(isValidCidr("192.168.0.0/33")).toBe(false);
    expect(isValidCidr("999.1.1.1")).toBe(false);
    expect(isValidCidr("not-an-ip")).toBe(false);
  });
});

describe("isPrivateIp", () => {
  it("accepts the ranges that cannot cross the open internet", () => {
    expect(isPrivateIp("192.168.1.50")).toBe(true);
    expect(isPrivateIp("10.1.2.3")).toBe(true);
    expect(isPrivateIp("172.16.0.1")).toBe(true);
    expect(isPrivateIp("172.31.255.254")).toBe(true);
    expect(isPrivateIp("127.0.0.1")).toBe(true);
    expect(isPrivateIp("169.254.10.1")).toBe(true);
    expect(isPrivateIp("::1")).toBe(true);
    expect(isPrivateIp("fd00::1")).toBe(true);
    expect(isPrivateIp("fe80::abcd")).toBe(true);
  });

  it("rejects public addresses, including the ones that look close to a private range", () => {
    expect(isPrivateIp("8.8.8.8")).toBe(false);
    expect(isPrivateIp("203.0.113.10")).toBe(false);
    // 172.16/12 covers 172.16–172.31 only; the neighbours either side are public.
    expect(isPrivateIp("172.15.0.1")).toBe(false);
    expect(isPrivateIp("172.32.0.1")).toBe(false);
    expect(isPrivateIp("2001:db8::1")).toBe(false);
  });

  it("sees through an IPv4-mapped address, which is what a dual-stack socket reports", () => {
    expect(isPrivateIp("::ffff:192.168.1.10")).toBe(true);
    expect(isPrivateIp("::ffff:8.8.8.8")).toBe(false);
  });

  it("says no rather than throwing on missing or unparsable input", () => {
    expect(isPrivateIp(null)).toBe(false);
    expect(isPrivateIp(undefined)).toBe(false);
    expect(isPrivateIp("")).toBe(false);
    expect(isPrivateIp("not-an-ip")).toBe(false);
  });
});

describe("ipNetworkKey", () => {
  it("collapses an IPv4 address to its /24", () => {
    expect(ipNetworkKey("203.0.113.10")).toBe("203.0.113.0/24");
    expect(ipNetworkKey("203.0.113.250")).toBe("203.0.113.0/24");
    expect(ipNetworkKey("203.0.114.10")).toBe("203.0.114.0/24");
  });

  it("collapses an IPv6 address to its /64", () => {
    expect(ipNetworkKey("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2::/64");
    expect(ipNetworkKey("2001:db8:1:2::ffff")).toBe("2001:db8:1:2::/64");
    expect(ipNetworkKey("2001:db8:1:3::1")).toBe("2001:db8:1:3::/64");
  });

  it("keys a mapped address as IPv4 and reports unparsable input", () => {
    expect(ipNetworkKey("::ffff:203.0.113.10")).toBe("203.0.113.0/24");
    expect(ipNetworkKey("not-an-ip")).toBeNull();
  });
});

describe("cidrCovers", () => {
  it("holds the same range however it is written", () => {
    expect(cidrCovers("192.168.2.0/24", "192.168.2.7/24")).toBe(true);
    expect(cidrCovers("192.168.2.7/24", "192.168.2.0/24")).toBe(true);
  });

  it("holds narrower ranges and single addresses inside it, not wider ones", () => {
    expect(cidrCovers("192.168.0.0/16", "192.168.2.0/24")).toBe(true);
    expect(cidrCovers("192.168.2.0/24", "192.168.2.9")).toBe(true);
    expect(cidrCovers("192.168.2.0/24", "192.168.0.0/16")).toBe(false);
    expect(cidrCovers("192.168.2.0/24", "192.168.3.0/24")).toBe(false);
  });

  it("works for IPv6 and never across families", () => {
    expect(cidrCovers("fd00::/8", "fd12:3456::/64")).toBe(true);
    expect(cidrCovers("fd00::/64", "fd00:0:0:1::/64")).toBe(false);
    expect(cidrCovers("0.0.0.0/0", "::/0")).toBe(false);
    expect(cidrCovers("nonsense", "10.0.0.0/8")).toBe(false);
  });
});
