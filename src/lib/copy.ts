/**
 * House copy rules for text a model writes that the user will read (see docs/DESIGN.md, "Copy").
 * Pure: safe to import from prompts, schemas and the client.
 */

/** Appended to every prompt whose output is shown to the user. */
export const OUTPUT_COPY_RULE =
  "Output style: plain sentences in sentence case. No em dashes or en dashes (use a period or a comma), no arrows, no emojis, no exclamation marks.";

/**
 * Defensive clean-up of model-written copy: dashes used as punctuation become commas, numeric ranges read "2 to 4",
 * arrows become "to". Whitespace is collapsed.
 */
export function plainCopy(s: string): string {
  return s
    .replace(/(\d)\s*[–—]\s*(\d)/g, "$1 to $2")
    .replace(/\s*[—–]\s*/g, ", ")
    .replace(/\s*(?:→|->|⟶)\s*/g, " to ")
    .replace(/,\s*,/g, ",")
    .replace(/,\s*([.!?])/g, "$1")
    .replace(/\s+/g, " ")
    .replace(/^,\s*/, "")
    .trim();
}
