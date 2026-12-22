/**
 * The hairstyles you can try on. No imports, so the browser and the server share it. `text` is what the image model
 * is told, in plain barbering words; `label` is what you see. The style you are wearing now is not special-cased:
 * it is just another look to compare against ("Now" is your real photo).
 */
export type HairDepartment = "men" | "women";
export type HairStyle = { id: string; label: string; group: HairDepartment; text: string };

export const HAIRSTYLES: readonly HairStyle[] = [
  // Men's
  { id: "textured-crop", label: "Textured crop", group: "men", text: "a textured crop: short and choppy on top with natural movement, a short fringe pushed slightly forward, and short tapered sides" },
  { id: "french-crop", label: "French crop", group: "men", text: "a French crop: short, blunt, forward-combed fringe cut straight across, with a skin or low fade on the sides" },
  { id: "taper-fade", label: "Taper fade", group: "men", text: "a classic taper fade: sides and back faded down to short, a little length kept on top, neatly combed" },
  { id: "quiff", label: "Quiff", group: "men", text: "a quiff: sides faded short, the top brushed up and back from the forehead with volume at the front" },
  { id: "pompadour", label: "Pompadour", group: "men", text: "a pompadour: tall, swept-back volume on top with a smooth curve over the forehead, short faded sides" },
  { id: "slick-back", label: "Slick back", group: "men", text: "a slick back: hair combed straight back from the forehead with a clean, polished finish, tapered sides" },
  { id: "side-part", label: "Side part", group: "men", text: "a classic side part: a clean defined part on one side, the top combed neatly across, tapered sides, tidy and professional" },
  { id: "crew-cut", label: "Crew cut", group: "men", text: "a crew cut: short and neat on top, slightly longer at the front, tapered close on the sides and back" },
  { id: "buzz-cut", label: "Buzz cut", group: "men", text: "a buzz cut: the whole head clipped to one short, even length" },
  { id: "curtains", label: "Curtains", group: "men", text: "curtains: a centre part with medium-length hair falling to each side, framing the face, loose and natural" },
  { id: "messy-fringe", label: "Messy fringe", group: "men", text: "a messy textured fringe: medium-length, tousled hair with a fringe falling over the forehead, shorter tapered sides" },
  { id: "curly-top-fade", label: "Curls with fade", group: "men", text: "defined curls on top, kept in natural curl pattern, with the sides and back faded short" },
  { id: "man-bun", label: "Man bun", group: "men", text: "a man bun: the length gathered into a bun at the crown, with the sides kept tidy" },
  // Women's
  { id: "long-layers", label: "Long layers", group: "women", text: "long layered hair past the shoulders with soft face-framing layers and movement" },
  { id: "beach-waves", label: "Beach waves", group: "women", text: "loose, tousled beach waves at shoulder length or just below" },
  { id: "sleek-straight", label: "Sleek straight", group: "women", text: "long, sleek, glossy straight hair with a clean centre or soft side part" },
  { id: "curtain-bangs", label: "Curtain bangs", group: "women", text: "soft curtain bangs parted in the middle and swept to each side, blending into long layers" },
  { id: "lob", label: "Lob", group: "women", text: "a long bob (lob): collarbone length, a sharp clean line, slightly textured ends" },
  { id: "bob", label: "Bob", group: "women", text: "a chin-length blunt bob with a clean line" },
  { id: "pixie", label: "Pixie cut", group: "women", text: "a pixie cut: short and cropped, textured on top, tapered at the nape and around the ears" },
  { id: "shag", label: "Shag", group: "women", text: "a modern shag: choppy layers throughout, lots of texture and movement, a wispy fringe" },
  { id: "wolf-cut", label: "Wolf cut", group: "women", text: "a wolf cut: heavy shaggy layers on top blending into longer, wispy lengths, with a curtain fringe" },
  { id: "high-ponytail", label: "High ponytail", group: "women", text: "a sleek high ponytail at the crown, hair pulled back from the face" },
  { id: "top-knot", label: "Top knot", group: "women", text: "a messy top knot bun at the crown, with a few loose strands framing the face" },
];

export const HAIRSTYLE_IDS = HAIRSTYLES.map((s) => s.id);
export const hairStyleById = (id: string): HairStyle | undefined => HAIRSTYLES.find((s) => s.id === id);

/** Which list to show first: from the body frame ("neutral" shows everything). */
export function hairDepartmentOf(frame: "masculine" | "feminine" | "neutral"): HairDepartment | "all" {
  return frame === "masculine" ? "men" : frame === "feminine" ? "women" : "all";
}

export const stylesFor = (dept: HairDepartment | "all"): readonly HairStyle[] => (dept === "all" ? HAIRSTYLES : HAIRSTYLES.filter((s) => s.group === dept));
