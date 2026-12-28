import { describe, expect, test } from "vitest";
import { BUILT_WITH, diffOf, fleets, inMinutes, testsOf } from "../fleets";
import { chart, EVENING, evening, evenings, figures, verdict } from "./evening";
import { averageWait, WORKDAY, workday } from "./workday";

describe("the supermarket", () => {
  test("a seed always gives the same evening", () => {
    expect(evening(1.4, 2, 4)).toEqual(evening(1.4, 2, 4));
    expect(evening(1.4, 2, 4).wait).toBeCloseTo(4, 0);
  });

  test("a checkout serves one shopper at a time, in order", () => {
    const { shoppers } = evening(1.4, 2, 7);
    for (const checkout of [0, 1]) {
      const own = shoppers.filter((s) => s.checkout === checkout);
      expect(own.length).toBeGreaterThan(20);
      own.forEach((shopper, i) => {
        expect(shopper.starts).toBeGreaterThanOrEqual(shopper.joins);
        if (i > 0) {
          expect(shopper.starts).toBeGreaterThanOrEqual(own[i - 1].leaves);
        }
      });
    }
  });

  test("everybody who joins a line leaves it, and its area is the waiting", () => {
    const { line, shoppers, wait } = evening(1.4, 2, 4);
    expect(line.at(-1)?.[1]).toBe(0);
    let area = 0;
    line.forEach(([minute, waiting], i) => {
      area += waiting * ((line[i + 1]?.[0] ?? EVENING) - minute);
    });
    // Little's law, for one evening.
    expect(area).toBeCloseTo(wait * shoppers.length, 6);
  });

  test("the page says what one more cashier changes", () => {
    const [one, two, three] = [1, 2, 3].map((n) => evenings(1.4, n));
    expect(figures(one)).toEqual({ wait: "37 min", most: "54", busy: "99%" });
    expect(figures(two)).toEqual({ wait: "3.7 min", most: "10", busy: "84%" });
    expect(verdict(one, two)).toContain("from 37 minutes to 4 minutes");
    expect(verdict(two, three)).toContain("to under a minute");
    expect(verdict(evenings(3, 3), evenings(3, 4))).toContain("stand around");
    expect(verdict(evenings(0.8, 4), null)).toContain("Four cashiers");
  });

  test("the chart ends where the evening ends", () => {
    expect(chart(evening(1.4, 2, 4)).path).toMatch(/^M0 100H.*H720V100Z$/);
  });
});

describe("the packing table", () => {
  test("a seed always gives the same average, to the last digit", () => {
    const days = [workday(7), workday(7)].map((d) => averageWait(d, WORKDAY));
    expect(days[0]).toBe(days[1]);
    expect(String(days[0])).toBe("17.952450866455305");
  });
});

describe("the fleets", () => {
  test("the tests fail with too few forklifts", () => {
    const passing = Object.keys(fleets).filter((size) =>
      testsOf(fleets[Number(size)]).every(({ passes }) => passes),
    );
    expect(passing).toEqual(["30", "36"]);
    expect(inMinutes(fleets[24])).toBe(139);
    expect(diffOf(24).filter(({ sign }) => sign !== " ")).toHaveLength(2);
    expect(diffOf(BUILT_WITH).filter(({ sign }) => sign !== " ")).toEqual([]);
  });
});
