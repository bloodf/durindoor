// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/usage/components/ProviderLimits/ResetCreditsModal.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/usage/ResetCreditsModal", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/usage/components/ProviderLimits/ResetCreditsModal.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const Open = { ...reviewStory(original.Open, {"source":"src/app/(dashboard)/dashboard/usage/components/ProviderLimits/ResetCreditsModal.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const ClaudeGrants = { ...reviewStory(original.ClaudeGrants, {"source":"src/app/(dashboard)/dashboard/usage/components/ProviderLimits/ResetCreditsModal.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const Loading = { ...reviewStory(original.Loading, {"source":"src/app/(dashboard)/dashboard/usage/components/ProviderLimits/ResetCreditsModal.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const Error = { ...reviewStory(original.Error, {"source":"src/app/(dashboard)/dashboard/usage/components/ProviderLimits/ResetCreditsModal.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const Empty = { ...reviewStory(original.Empty, {"source":"src/app/(dashboard)/dashboard/usage/components/ProviderLimits/ResetCreditsModal.stories.jsx","standalone":false}), tags: ["play-fn"] };
