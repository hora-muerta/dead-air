// Inert page behind the Credits_Screen (haunted-radio-ui task 14.7, Open Question 9).
// Pure: it reads and writes only the `inert` property of the objects it is given. No DOM lookup and no I/O, so a Node
// test can run it on plain objects. main.ts passes the real elements.

/** The one property this module uses. An HTMLElement fits, and so does a plain `{ inert: false }`. */
export interface ElementLike { inert: boolean }

/** Ids of the page parts around the Credits_Screen in index.html: the skip link (a sibling of <main>) and the other two
 *  sections inside <main>. Never #credits or its ancestors (main#app, body), which would make the dialog inert too.
 *  A markup test checks this list against index.html. */
export const CREDITS_BACKGROUND_IDS: readonly string[] = ['skip', 'notice', 'radio'];

/** Sets `inert = true` on every element of `siblings` except `keep` and except those that are already inert. Returns
 *  only the elements it changed, so clearInert undoes this call and nothing else. */
export function setInertExcept<T extends ElementLike>(keep: ElementLike, siblings: Iterable<T>): T[] {
  const changed: T[] = [];
  for (const el of siblings) {
    if (el === keep || el.inert) continue;
    el.inert = true;
    changed.push(el);
  }
  return changed;
}

/** Sets `inert = false` on the elements a setInertExcept call returned. */
export function clearInert(changed: Iterable<ElementLike>): void {
  for (const el of changed) el.inert = false;
}
