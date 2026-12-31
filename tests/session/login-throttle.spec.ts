import { describe, expect, it } from "vitest";
import {
  clearLoginFailures,
  getLoginBlockSeconds,
  recordLoginFailure,
} from "@/lib/auth/login-throttle";

describe("login throttle", () => {
  it("blocks one device after 8 failures, then lets it try again", () => {
    for (let i = 0; i < 7; i += 1) recordLoginFailure("kasir", "10.0.0.1", 1_000);
    expect(getLoginBlockSeconds("kasir", "10.0.0.1", 1_000)).toBe(0);
    recordLoginFailure("Kasir", "10.0.0.1", 1_000);
    expect(getLoginBlockSeconds("kasir", "10.0.0.1", 1_000)).toBe(600);
    expect(getLoginBlockSeconds("kasir", "10.0.0.2", 1_000)).toBe(0);
    expect(getLoginBlockSeconds("kasir", "10.0.0.1", 601_001)).toBe(0);
  });

  it("starts from zero after a successful login", () => {
    for (let i = 0; i < 7; i += 1) recordLoginFailure("owner", "a", 1_000);
    clearLoginFailures("owner", "a");
    recordLoginFailure("owner", "a", 1_000);
    expect(getLoginBlockSeconds("owner", "a", 1_000)).toBe(0);
  });
});
