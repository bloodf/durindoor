// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/providers/[id]/ModelVisibilityControls.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/providers/ModelVisibilityControls", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/providers/[id]/ModelVisibilityControls.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const VisibleAndHiddenStates = { ...reviewStory(original.VisibleAndHiddenStates, {"source":"src/app/(dashboard)/dashboard/providers/[id]/ModelVisibilityControls.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const SearchAndModalityFilter = { ...reviewStory(original.SearchAndModalityFilter, {"source":"src/app/(dashboard)/dashboard/providers/[id]/ModelVisibilityControls.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const ToggleVisibilityAndDefault = { ...reviewStory(original.ToggleVisibilityAndDefault, {"source":"src/app/(dashboard)/dashboard/providers/[id]/ModelVisibilityControls.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const Loading = { ...reviewStory(original.Loading, {"source":"src/app/(dashboard)/dashboard/providers/[id]/ModelVisibilityControls.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const LoadError = { ...reviewStory(original.LoadError, {"source":"src/app/(dashboard)/dashboard/providers/[id]/ModelVisibilityControls.stories.jsx","standalone":false}), tags: ["play-fn"] };
