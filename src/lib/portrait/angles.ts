/** The portrait's camera angles. Pure and dependency-free: shared by the server and the browser. */

/** The turn order: dragging left walks forward through this list (the person turns to their right). */
export const ANGLES = ["front", "three-quarter-left", "side-left", "back", "side-right", "three-quarter-right"] as const;
export type Angle = (typeof ANGLES)[number];

export const isAngle = (v: unknown): v is Angle => typeof v === "string" && (ANGLES as readonly string[]).includes(v);

/** Literal names for screen readers and the lab. */
export const ANGLE_LABEL: Record<Angle, string> = {
  front: "Front",
  "three-quarter-left": "Three quarter, left",
  "side-left": "Left side",
  back: "Back",
  "side-right": "Right side",
  "three-quarter-right": "Three quarter, right",
};
