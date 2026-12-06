// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/timeline/[id]/components/TraceWaterfall.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/timeline/TraceWaterfall", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/timeline/[id]/components/TraceWaterfall.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const Default = { ...reviewStory(original.Default, {"source":"src/app/(dashboard)/dashboard/timeline/[id]/components/TraceWaterfall.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const CollapsedChunks = { ...reviewStory(original.CollapsedChunks, {"source":"src/app/(dashboard)/dashboard/timeline/[id]/components/TraceWaterfall.stories.jsx","standalone":false}), tags: ["play-fn"] };
