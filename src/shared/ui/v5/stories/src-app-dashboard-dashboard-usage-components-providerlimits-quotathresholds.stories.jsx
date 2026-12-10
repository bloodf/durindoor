// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/usage/components/ProviderLimits/QuotaThresholds.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/usage/QuotaThresholds", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/usage/components/ProviderLimits/QuotaThresholds.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const NormalThreshold = { ...reviewStory(original.NormalThreshold, {"source":"src/app/(dashboard)/dashboard/usage/components/ProviderLimits/QuotaThresholds.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const WarningThreshold = { ...reviewStory(original.WarningThreshold, {"source":"src/app/(dashboard)/dashboard/usage/components/ProviderLimits/QuotaThresholds.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const NearLimitThresholdError = { ...reviewStory(original.NearLimitThresholdError, {"source":"src/app/(dashboard)/dashboard/usage/components/ProviderLimits/QuotaThresholds.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const EmptyGuard = { ...reviewStory(original.EmptyGuard, {"source":"src/app/(dashboard)/dashboard/usage/components/ProviderLimits/QuotaThresholds.stories.jsx","standalone":false}), tags: ["play-fn"] };
