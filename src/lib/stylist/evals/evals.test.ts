import { describe, expect, it } from "vitest";
import { composeHeuristic } from "../heuristic";
import { SCENARIOS, runScenario } from "./scenarios";

describe("stylist eval set (heuristic composer)", () => {
  for (const s of SCENARIOS) {
    it(s.name, async () => {
      const r = await runScenario(s, (pool, ctx, wears) => composeHeuristic(pool, ctx, { wears }));
      expect(r.failures).toEqual([]);
    });
  }
});
