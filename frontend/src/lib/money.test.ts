import { describe, expect, it } from "vitest";
import { formatUSDC, parseUSDC, previewRound, formatBps, toInputValue, UNIT } from "./money";

const U = (n: number) => BigInt(n) * UNIT;

describe("previewRound mirrors the contract", () => {
  it("README worked example, to the unit", () => {
    const p = previewRound({
      memberCount: 5,
      contributionAmount: U(1000),
      discount: U(500),
      commissionBps: 500,
      winnerRetentionBps: 2000,
    });
    expect(p.pot).toBe(U(5000));
    expect(p.commission).toBe(U(25));
    expect(p.dividendPerMember).toBe(U(95));
    expect(p.grossPayout).toBe(U(4500));
    expect(p.retained).toBe(U(900));
    expect(p.claimable).toBe(U(3600));
    expect(p.nextContribution).toBe(U(905));
  });

  it("dust and final round", () => {
    const p = previewRound({ memberCount: 3, contributionAmount: 1000n, discount: 10n, commissionBps: 0, winnerRetentionBps: 0 });
    expect(p.dividendPerMember).toBe(3n);
    expect(p.dust).toBe(1n);
    const f = previewRound({ memberCount: 3, contributionAmount: 1000n, discount: 0n, commissionBps: 500, winnerRetentionBps: 2000, isFinal: true });
    expect(f.retained).toBe(0n);
    expect(f.claimable).toBe(3000n);
  });

  it("shortfall larger than pot minus discount", () => {
    const p = previewRound({ memberCount: 5, contributionAmount: U(100), discount: U(250), commissionBps: 1000, winnerRetentionBps: 2000, shortfall: U(300) });
    expect(p.grossPayout).toBe(0n);
    expect(p.commission).toBe(U(20));
    expect(p.dividendPerMember).toBe(U(36));
  });
});

describe("formatting and parsing", () => {
  it("formats without floating point", () => {
    expect(formatUSDC(1_234_567_891n)).toBe("1,234.56");
    expect(formatUSDC(14_333_333n, { digits: 6 })).toBe("14.333333");
    expect(formatUSDC(U(12_500), { compact: true })).toBe("12.5K");
    expect(formatUSDC(-U(5), { symbol: true })).toBe("−5.00 mUSDC");
    expect(formatUSDC(U(5), { signed: true, digits: 0 })).toBe("+5");
    expect(formatUSDC(2n ** 128n - 1n)).toMatch(/^[\d,]+\.\d{2}$/);
  });
  it("round-trips input values", () => {
    for (const v of [0n, 1n, 25_500_000n, 1_000_000_000n, 20_000_000n]) expect(parseUSDC(toInputValue(v))).toBe(v);
    expect(toInputValue(20_000_000n)).toBe("20");
    expect(toInputValue(25_500_000n)).toBe("25.5");
  });
  it("parses strictly", () => {
    expect(parseUSDC("1,000.5")).toBe(1_000_500_000n);
    expect(parseUSDC(".25")).toBe(250_000n);
    expect(parseUSDC("0.0000001")).toBeNull();
    expect(parseUSDC("-1")).toBeNull();
    expect(parseUSDC("1e5")).toBeNull();
    expect(parseUSDC("")).toBeNull();
  });
  it("formats basis points", () => {
    expect(formatBps(500)).toBe("5%");
    expect(formatBps(2050)).toBe("20.5%");
    expect(formatBps(1)).toBe("0.01%");
    expect(formatBps(2000)).toBe("20%");
    expect(formatBps(10000)).toBe("100%");
    expect(formatBps(5000)).toBe("50%");
    expect(formatBps(1005)).toBe("10.05%");
    expect(formatBps(0)).toBe("0%");
  });
});
