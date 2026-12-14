/**
 * The studio: shared components for the redesign (docs/DESIGN.md "Components"). Live reference: /dev/design
 *   Stage            the studio sweep with HUD crop corners and slots for HUD text
 *   CropCorners, HudLabel, MetaBlock   HUD pieces
 *   Pin, PinMark     the signature: square numbered pin on a garment in a photo
 *   PinList, PinRow  the numbered list the pins point to ("In this look")
 *   Lineup           runway lineup with centre focus (drag, flick, keys)
 *   PushIn           camera push-in to a rect of an image
 *   FloatingProduct  cutout with a soft contact shadow
 *   GhostTitle       huge heavy name with a faint ghost behind
 *   Orbit            products of a look on a ring; turns to the selected one
 *   HangerRail       long photographic rail of garments on hangers, sways with scroll
 *   MetaGrid         mono label/value facts (fabric, care, wears, cost per wear)
 *   ProgressStrip    01–06 look progress
 * Motion: springs from "@/components/room/spring" (re-exported here).
 */
export { Stage } from "./stage";
export { CropCorners, HudLabel, MetaBlock } from "./hud";
export { Pin, PinMark, pinNumber } from "./pin";
export { PinList, PinRow } from "./pin-list";
export { Lineup } from "./lineup";
export { PushIn, cameraFor, type FocusRect } from "./push-in";
export { FloatingProduct } from "./floating-product";
export { GhostTitle } from "./ghost-title";
export { Orbit, type OrbitItem } from "./orbit";
export { HangerRail, HangerGlyph, type RailGarment } from "./hanger-rail";
export { MetaGrid, type MetaRow } from "./meta-grid";
export { ProgressStrip } from "./progress-strip";
export { spring, project, rubberband, velocityTracker, SPRINGS, type Spring, type SpringConfig } from "@/components/room/spring";
export { TurnRail } from "./turn-rail";
