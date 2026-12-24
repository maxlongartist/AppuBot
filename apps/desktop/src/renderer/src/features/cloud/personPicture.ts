import { Avatar, Style, type StyleDefinition } from '@dicebear/core/lite';
import glass from '@dicebear/styles/glass.json';

/*
 * The picture of a person without a photo: DiceBear's Glass, drawn here (nothing is fetched, the email stays in the app).
 * It is made from the email alone, trimmed and in lower case, with Glass's default options and DiceBear 11.2.1, so a
 * person looks the same on every screen and device. Another seed or another version of the style changes everyone's.
 */
const style = new Style(glass as StyleDefinition);
const drawn = new Map<string, string>();

/** The Glass picture of `email`, as a `data:` address for an `<img>`. */
export function personPicture(email: string): string {
  const seed = email.trim().toLowerCase();
  let src = drawn.get(seed);
  if (!src) drawn.set(seed, src = new Avatar(style, { seed }).toDataUri());
  return src;
}
