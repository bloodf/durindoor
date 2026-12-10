// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/usage/components/ProviderLimits/ConnectionsPager.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/usage/ConnectionsPager", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/usage/components/ProviderLimits/ConnectionsPager.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const MultiPage = { ...reviewStory(original.MultiPage, {"source":"src/app/(dashboard)/dashboard/usage/components/ProviderLimits/ConnectionsPager.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const MiddlePageWithGaps = { ...reviewStory(original.MiddlePageWithGaps, {"source":"src/app/(dashboard)/dashboard/usage/components/ProviderLimits/ConnectionsPager.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const CustomPageSizeMode = { ...reviewStory(original.CustomPageSizeMode, {"source":"src/app/(dashboard)/dashboard/usage/components/ProviderLimits/ConnectionsPager.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const SwitchToCustomPageSize = { ...reviewStory(original.SwitchToCustomPageSize, {"source":"src/app/(dashboard)/dashboard/usage/components/ProviderLimits/ConnectionsPager.stories.jsx","standalone":false}), tags: ["play-fn"] };
