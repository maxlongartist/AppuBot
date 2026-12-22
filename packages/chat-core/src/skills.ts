/** How much of a skill's steps a bot reads at once, counted as JSON: with the rest of the answer it stays under what a tool's answer may hold. */
export const SKILL_PIECE_MAX = 50_000;

/** A piece of a skill's steps from `from` on, ended at a line where it can be; `next` is where the following piece starts, left out at the end. */
export function skillPiece(body: string, from = 0): { next?: number; steps: string } {
  const rest = body.slice(from);
  let steps = rest.slice(0, SKILL_PIECE_MAX);
  for (let size = JSON.stringify(steps).length; size > SKILL_PIECE_MAX; size = JSON.stringify(steps).length) steps = steps.slice(0, Math.floor((steps.length * SKILL_PIECE_MAX) / size));
  if (steps.length === rest.length) return { steps };
  const line = steps.lastIndexOf('\n') + 1;
  if (line > steps.length / 2) steps = steps.slice(0, line);
  else if (/[\uD800-\uDBFF]$/.test(steps)) steps = steps.slice(0, -1);
  return { next: from + steps.length, steps };
}
