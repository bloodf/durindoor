// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/providers/[id]/components/PersistedTestResult.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/providers/components/PersistedTestResult", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/providers/[id]/components/PersistedTestResult.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const Passed = { ...reviewStory(original.Passed, {"source":"src/app/(dashboard)/dashboard/providers/[id]/components/PersistedTestResult.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const Failed = { ...reviewStory(original.Failed, {"source":"src/app/(dashboard)/dashboard/providers/[id]/components/PersistedTestResult.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const EmptyGuard = { ...reviewStory(original.EmptyGuard, {"source":"src/app/(dashboard)/dashboard/providers/[id]/components/PersistedTestResult.stories.jsx","standalone":false}), tags: ["play-fn"] };
