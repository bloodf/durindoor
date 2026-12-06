// Fixture for tests/unit/fix-v5-review-play-fn-index-tag.test.js.
// Deliberately NOT named *.stories.jsx so no Storybook glob or coverage walk
// picks it up. Every export here is statically unprovable on purpose.
import { makeStory } from "external-story-factory";

export const ExternalFactory = makeStory();

const dynamicKey = "play";
export const ComputedPlayKey = { [dynamicKey]: async () => {} };

export const UnknownSpread = { ...globalThis.__reviewStory };

export const LoopAssigned = (() => {
  const definition = {};
  for (const key of ["play"]) definition[key] = async () => {};
  return definition;
})();

// Control: this one is provable and must resolve to play.
export const Provable = { play: async () => {} };
