// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../components/UsageStats.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Workflows/shared-analytics/UsageStats", parameters: reviewParameters(originalMeta.parameters, {"source":"src/shared/components/UsageStats.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const Default = { ...reviewStory(original.Default, {"source":"src/shared/components/UsageStats.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const ApiKeyGrouping = { ...reviewStory(original.ApiKeyGrouping, {"source":"src/shared/components/UsageStats.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const CustomRange = { ...reviewStory(original.CustomRange, {"source":"src/shared/components/UsageStats.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const FailedStats = { ...reviewStory(original.FailedStats, {"source":"src/shared/components/UsageStats.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const PeriodSwitchingStatus = { ...reviewStory(original.PeriodSwitchingStatus, {"source":"src/shared/components/UsageStats.stories.jsx","standalone":false}), tags: ["play-fn"] };
