// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/quota/page.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/operations/QuotaPage", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/quota/page.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const EmptyProviders = { ...reviewStory(original.EmptyProviders, {"source":"src/app/(dashboard)/dashboard/quota/page.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const Loading = { ...reviewStory(original.Loading, {"source":"src/app/(dashboard)/dashboard/quota/page.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const AccountRows = { ...reviewStory(original.AccountRows, {"source":"src/app/(dashboard)/dashboard/quota/page.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const QuotaFailure = { ...reviewStory(original.QuotaFailure, {"source":"src/app/(dashboard)/dashboard/quota/page.stories.jsx","standalone":false}), tags: ["play-fn"] };
