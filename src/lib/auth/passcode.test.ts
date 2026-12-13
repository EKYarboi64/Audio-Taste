import { describe, expect, it } from "vitest";
import { passcodeConfig, passcodeMatches } from "./passcode";

const CODE = "correct-horse-battery-staple";
const NOW = new Date("2026-12-13T12:00:00Z");

describe("passcodeConfig", () => {
  it("is off when PASSCODE is unset or blank", () => {
    expect(passcodeConfig({}, NOW)).toBeNull();
    expect(passcodeConfig({ PASSCODE: "   " }, NOW)).toBeNull();
  });

  it("is off when PASSCODE is shorter than 16 characters", () => {
    expect(passcodeConfig({ PASSCODE: "short-code-1234" }, NOW)).toBeNull();
  });

  it("is on with a long enough PASSCODE and no expiry", () => {
    expect(passcodeConfig({ PASSCODE: ` ${CODE} ` }, NOW)).toEqual({ passcode: CODE });
  });

  it("is on before PASSCODE_EXPIRES and off at or after it", () => {
    expect(passcodeConfig({ PASSCODE: CODE, PASSCODE_EXPIRES: "2027-01-31" }, NOW)).toEqual({ passcode: CODE });
    expect(passcodeConfig({ PASSCODE: CODE, PASSCODE_EXPIRES: "2026-12-13T12:00:00Z" }, NOW)).toBeNull();
    expect(passcodeConfig({ PASSCODE: CODE, PASSCODE_EXPIRES: "2026-12-01" }, NOW)).toBeNull();
  });

  it("is off when PASSCODE_EXPIRES can't be parsed", () => {
    expect(passcodeConfig({ PASSCODE: CODE, PASSCODE_EXPIRES: "next week" }, NOW)).toBeNull();
  });
});

describe("passcodeMatches", () => {
  it("accepts the exact passcode", () => {
    expect(passcodeMatches(CODE, CODE)).toBe(true);
  });

  it("rejects anything else, including different lengths", () => {
    expect(passcodeMatches("", CODE)).toBe(false);
    expect(passcodeMatches(CODE.toUpperCase(), CODE)).toBe(false);
    expect(passcodeMatches(`${CODE}x`, CODE)).toBe(false);
  });
});
