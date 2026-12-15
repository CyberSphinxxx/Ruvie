// All overlay owners share one lock; closing a nested overlay cannot unlock its parent.
const owners = new Set<symbol>();
let previous = "";
export function lockDocumentScroll() {
  const owner = Symbol();
  if (!owners.size) { previous = document.body.style.overflow; document.body.style.overflow = "hidden"; }
  owners.add(owner);
  return () => { if (owners.delete(owner) && !owners.size) document.body.style.overflow = previous; };
}
