// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/providers/[id]/NetworkNodeStatus.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/providers/NetworkNodeStatus", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/providers/[id]/NetworkNodeStatus.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const Healthy = { ...reviewStory(original.Healthy, {"source":"src/app/(dashboard)/dashboard/providers/[id]/NetworkNodeStatus.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const Unreachable = { ...reviewStory(original.Unreachable, {"source":"src/app/(dashboard)/dashboard/providers/[id]/NetworkNodeStatus.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const NoModels = { ...reviewStory(original.NoModels, {"source":"src/app/(dashboard)/dashboard/providers/[id]/NetworkNodeStatus.stories.jsx","standalone":false}), tags: ["play-fn"] };
