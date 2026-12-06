// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/mitm/MitmPageClient.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/operations/MitmPageClient", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/mitm/MitmPageClient.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const Default = { ...reviewStory(original.Default, {"source":"src/app/(dashboard)/dashboard/mitm/MitmPageClient.stories.jsx","standalone":false}), tags: [] };
export const Loaded = { ...reviewStory(original.Loaded, {"source":"src/app/(dashboard)/dashboard/mitm/MitmPageClient.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const TrustPrompts = { ...reviewStory(original.TrustPrompts, {"source":"src/app/(dashboard)/dashboard/mitm/MitmPageClient.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const AntigravityExpanded = { ...reviewStory(original.AntigravityExpanded, {"source":"src/app/(dashboard)/dashboard/mitm/MitmPageClient.stories.jsx","standalone":false}), tags: ["play-fn"] };
