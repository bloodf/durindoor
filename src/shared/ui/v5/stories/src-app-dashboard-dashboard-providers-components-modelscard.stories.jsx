// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/providers/components/ModelsCard.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/providers/components/ModelsCard", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/providers/components/ModelsCard.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const ModelsList = { ...reviewStory(original.ModelsList, {"source":"src/app/(dashboard)/dashboard/providers/components/ModelsCard.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const AddCustomModelOpen = { ...reviewStory(original.AddCustomModelOpen, {"source":"src/app/(dashboard)/dashboard/providers/components/ModelsCard.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const BulkTestResults = { ...reviewStory(original.BulkTestResults, {"source":"src/app/(dashboard)/dashboard/providers/components/ModelsCard.stories.jsx","standalone":false}), tags: ["play-fn"] };
