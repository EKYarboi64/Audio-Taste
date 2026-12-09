import { describe as group, expect, it } from "vitest";
import {
  NO_FILTER,
  decadeOptions,
  describe,
  isActive,
  parseYearFilter,
  toQueryString,
  toRpcArgs,
  type YearFilter,
} from "./yearFilter";

const MAX = 2026;
const parse = (qs: string) => parseYearFilter(new URLSearchParams(qs), MAX);

group("parseYearFilter", () => {
  it("is inactive with no params", () => {
    expect(parse("")).toEqual(NO_FILTER);
    expect(isActive(parse(""))).toBe(false);
  });

  it("reads a range and basis", () => {
    expect(parse("basis=pressing&from=1970&to=1989")).toEqual({ basis: "pressing", from: 1970, to: 1989, decades: null });
  });

  it("accepts a plain searchParams object (array values take the first)", () => {
    expect(parseYearFilter({ from: ["1980", "1990"], to: "1985" }, MAX)).toMatchObject({ from: 1980, to: 1985 });
  });

  it("clamps out-of-range years and nulls ends that sit at the slider's bounds", () => {
    expect(parse("from=1850&to=2999")).toMatchObject({ from: null, to: null });
    expect(parse("from=1900&to=2026")).toMatchObject({ from: null, to: null });
    expect(isActive(parse("from=1900&to=2026"))).toBe(false);
    expect(parse("from=1975")).toMatchObject({ from: 1975, to: null });
    expect(parse("to=1960")).toMatchObject({ from: null, to: 1960 });
  });

  it("swaps a reversed range", () => {
    expect(parse("from=1990&to=1970")).toMatchObject({ from: 1970, to: 1990 });
  });

  it("ignores junk", () => {
    expect(parse("basis=sideways&from=abc&to=19.5&decades=x,,")).toEqual(NO_FILTER);
  });

  it("keeps valid decades only, sorted and de-duplicated", () => {
    expect(parse("decades=1990,1965,1960,1890,2030,1990").decades).toEqual([1960, 1990]);
  });

  it("lets decades win over a range", () => {
    expect(parse("decades=1960&from=1970&to=1980")).toEqual({ basis: "original", from: null, to: null, decades: [1960] });
  });
});

group("toQueryString", () => {
  it("round-trips range and decade filters", () => {
    for (const f of [
      { basis: "pressing", from: 1970, to: 1989, decades: null },
      { basis: "original", from: null, to: 1960, decades: null },
      { basis: "original", from: null, to: null, decades: [1960, 1990] },
    ] satisfies YearFilter[]) {
      expect(parse(toQueryString(f))).toEqual(f);
    }
  });

  it("is empty for an inactive filter, even with a non-default basis", () => {
    expect(toQueryString({ ...NO_FILTER, basis: "pressing" })).toBe("");
  });

  it("keeps decade commas readable", () => {
    expect(toQueryString({ ...NO_FILTER, decades: [1960, 1990] })).toBe("basis=original&decades=1960,1990");
  });
});

group("toRpcArgs", () => {
  it("sends nulls when inactive", () => {
    expect(toRpcArgs(NO_FILTER)).toEqual({ p_year_basis: "original", p_year_from: null, p_year_to: null, p_decades: null });
  });

  it("passes decades or range through", () => {
    expect(toRpcArgs(parse("basis=pressing&decades=1970"))).toEqual({
      p_year_basis: "pressing", p_year_from: null, p_year_to: null, p_decades: [1970],
    });
    expect(toRpcArgs(parse("from=1970&to=1979"))).toMatchObject({ p_year_from: 1970, p_year_to: 1979, p_decades: null });
  });
});

group("describe / decadeOptions", () => {
  it("labels filters", () => {
    expect(describe(NO_FILTER)).toBe("All years");
    expect(describe(parse("decades=1960,1990"))).toBe("1960s, 1990s · original year");
    expect(describe(parse("basis=pressing&from=1970&to=1989"))).toBe("1970–1989 · pressing year");
    expect(describe(parse("from=1975"))).toBe("1975 onwards · original year");
    expect(describe(parse("to=1960"))).toBe("Up to 1960 · original year");
  });

  it("lists decades from 1900 to the current one", () => {
    const d = decadeOptions(MAX);
    expect(d[0]).toBe(1900);
    expect(d.at(-1)).toBe(2020);
    expect(d).toHaveLength(13);
  });
});
