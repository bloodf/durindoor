// Tailwind emits same-property utilities in its own order, not in class-attribute
// order, so a variant colour can silently beat the caller's (`text-dd-muted` over
// `text-dd-danger`). A primitive drops its colour for every slot the caller paints.
const COLOR_UTILITY = /^((?:[\w-]+:)*)(text|bg|border)-(?:dd-|primary)/;

const slotOf = (name) => {
  const match = COLOR_UTILITY.exec(name);
  return match ? match[1] + match[2] : null;
};

/**
 * @param {string} variantClasses The primitive's own classes.
 * @param {string} className The caller's classes, appended after them.
 * @returns {string} Variant classes without the colours the caller replaces.
 */
export function yieldToCaller(variantClasses, className) {
  const taken = new Set(String(className).split(/\s+/).map(slotOf).filter(Boolean));
  if (!taken.size) return variantClasses;
  // A caller text colour also holds on hover, unless the caller names a hover colour.
  if (taken.has("text")) taken.add("hover:text");
  return variantClasses.split(" ").filter((name) => !taken.has(slotOf(name))).join(" ");
}
