/** What each portrait quality costs per look, for the Me setting (estimates from src/lib/ai/pricing.ts). */
import { DEFAULT_MODELS, geminiCheapModel, geminiPortraitAngleModel, geminiPortraitModel } from "@/lib/ai/config";
import { estimateCost } from "@/lib/ai/pricing";
import type { PortraitQualityOption } from "@/lib/ai/settings-dto";
import { MIRROR_OF, portraitPlan, rendersPerTurn, type PortraitPlan } from "./plan";
import { ANGLES } from "./angles";
import { expectedFacing } from "./core";

type Env = Record<string, string | undefined>;

const image = (model: string, size: string, env: Env) => estimateCost({ model, kind: "image", ok: true, tokens: null, imageSize: size }, env);

/**
 * Image calls and estimated USD for one look: what opening it renders on its own (the front, plus the two
 * prefetched neighbours in Best), and a full turn (plus its facing checks).
 */
export function lookCost(plan: PortraitPlan, env: Env = {}) {
  const front = image(plan.frontModel, plan.size, env);
  const angles = rendersPerTurn(plan) - 1;
  const checks = ANGLES.filter((a) => expectedFacing(a) && !(plan.mirrorRight && MIRROR_OF[a])).length;
  const check = estimateCost({ model: geminiCheapModel(env), kind: "text", ok: true, tokens: null }, env);
  const angle = image(plan.angleModel, plan.size, env);
  const prefetched = plan.prefetch ? 2 : 0;
  return {
    perLook: { look: 1 + prefetched, fullTurn: rendersPerTurn(plan) },
    costUsd: { look: front + prefetched * (angle + check), fullTurn: front + angles * angle + checks * check },
    sharpenUsd: plan.sharpenOnZoom ? image(plan.angleModel, "2K", env) : 0,
  };
}

export function portraitQualityOptions(env: Env = process.env): PortraitQualityOption[] {
  const models = { portrait: geminiPortraitModel(env) || DEFAULT_MODELS.gemini.image, angle: geminiPortraitAngleModel(env) };
  return (["economy", "best"] as const).map((id) => {
    const plan = portraitPlan(id, models, env);
    const c = lookCost(plan, env);
    return { id, perLook: c.perLook, costUsd: c.costUsd, size: plan.size };
  });
}
