/** Filter resolved auto candidates with the same direct-use predicate as dispatch.
 * Return the input array when unchanged for identity-sensitive pool callers. */
export async function filterCombosOnlyCandidates(models, lookup, resolveModel) {
  const eligible = await Promise.all(models.map(async (value) => {
    const { provider, model } = await resolveModel(value);
    return !provider || !lookup.isBlockedFromDirectUse(provider, model);
  }));
  return eligible.every(Boolean) ? models : models.filter((_, index) => eligible[index]);
}
