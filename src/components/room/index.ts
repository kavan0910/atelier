/**
 * DEPRECATED room objects from the dressing-room design, kept as thin studio-styled wrappers with the same props
 * so unmigrated screens keep working. New work uses "@/components/studio" (docs/DESIGN.md "Migration"):
 *   Spotlight   → Stage                     MirrorArch → Stage / studio frame (still fine for portraits)
 *   Plaque      → HudLabel, PinMark         HangerCard → PinRow, FloatingProduct, HangerRail
 *   HookGroup   → Pin + PinList             Ticket     → mono figures (PinRow detail, MetaGrid)
 *   Rail        → HangerRail (garments)     WaitingHook → HudLabel + thumbnails
 * Still current: the icon set (./icons) and the springs (./spring).
 */
export { Spotlight, type SpotlightLight } from "./spotlight";
export { MirrorArch } from "./mirror-arch";
export { Plaque } from "./plaque";
export { HangerCard, HangerWire } from "./hanger-card";
export { HookGroup } from "./hook-group";
export { Ticket } from "./ticket";
export { Rail } from "./rail";
export { WaitingHook, BasketHook, WaitingThumb } from "./waiting-hook";
export { useSwing } from "./use-swing";
export { spring, project, rubberband, velocityTracker, SPRINGS, type Spring, type SpringConfig } from "./spring";
export * from "./icons";
