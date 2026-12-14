/**
 * Opt-in stylist eval against the configured AI provider (Claude or Gemini).
 *
 *   ANTHROPIC_API_KEY=... npx tsx scripts/eval-stylist.ts            # Claude composer
 *   GEMINI_API_KEY=... npx tsx scripts/eval-stylist.ts               # Gemini composer
 *   AI_PROVIDER=gemini npx tsx scripts/eval-stylist.ts               # force one when both keys are set
 *   npx tsx scripts/eval-stylist.ts --heuristic                      # no key needed
 *
 * Runs the fixed scenarios in src/lib/stylist/evals/scenarios.ts. For the AI run we report both the
 * raw model answer (before repair) and the final batch (after rules validation/repair), so regressions in
 * the model's own judgement aren't hidden by the safety net. Costs a handful of model calls per run.
 */
// The engine (not the server-only provider wrapper) so this runs under plain tsx.
import { generateObject, resolveProvider } from "../src/lib/ai/engine";
import { anthropicModel, geminiModel } from "../src/lib/ai/config";
import { SCENARIOS, runScenario, type Composer } from "../src/lib/stylist/evals/scenarios";
import { composeHeuristic } from "../src/lib/stylist/heuristic";
import { composeWithAi } from "../src/lib/stylist/ai-composer";
import { validateLook, slotOf } from "../src/lib/stylist/rules";

async function main() {
  const provider = resolveProvider();
  const heuristic = process.argv.includes("--heuristic") || !provider;
  if (heuristic && !process.argv.includes("--heuristic")) {
    console.log("No ANTHROPIC_API_KEY or GEMINI_API_KEY set — running the heuristic composer instead.\n");
  }
  const label = heuristic ? "heuristic" : `${provider}: ${provider === "gemini" ? geminiModel("stylist") : anthropicModel("stylist")}`;
  let rawInvalid = 0;
  let rawTotal = 0;

  const compose: Composer = async (pool, ctx, wears) => {
    if (heuristic) return composeHeuristic(pool, ctx, { wears });
    const looks = await composeWithAi(generateObject, pool, ctx);
    const map = new Map(pool.map((p) => [p.id, p]));
    const requireOuterwear = pool.some((p) => slotOf(p) === "outerwear");
    for (const l of looks) {
      rawTotal++;
      const v = validateLook(l.itemIds, map, ctx, { requireOuterwear });
      if (!v.valid) {
        rawInvalid++;
        console.log(`    raw ${l.tier} invalid → ${v.errors.map((e) => e.code).join(", ")}`);
      }
    }
    return looks;
  };

  let failed = 0;
  for (const s of SCENARIOS) {
    process.stdout.write(`• ${s.name}\n`);
    try {
      const r = await runScenario(s, compose);
      for (const l of r.looks) console.log(`    ${l.tier.padEnd(8)} ${l.items.map((i) => i.name).join(" + ")}\n             “${l.reason}”`);
      if (r.failures.length) {
        failed++;
        for (const f of r.failures) console.log(`    ✗ ${f}`);
      } else console.log("    ✓ pass");
    } catch (e) {
      failed++;
      console.log(`    ✗ error: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  console.log(`\n${SCENARIOS.length - failed}/${SCENARIOS.length} scenarios passed (${label}).`);
  if (!heuristic) console.log(`Raw model looks failing the rules before repair: ${rawInvalid}/${rawTotal}.`);
  process.exitCode = failed ? 1 : 0;
}

void main();
