// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../components/TokenSaverPolicyFields.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Workflows/shared/TokenSaverPolicyFields", parameters: reviewParameters(originalMeta.parameters, {"source":"src/shared/components/TokenSaverPolicyFields.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const InheritedDefault = { ...reviewStory(original.InheritedDefault, {"source":"src/shared/components/TokenSaverPolicyFields.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const OverrideModuleToggles = { ...reviewStory(original.OverrideModuleToggles, {"source":"src/shared/components/TokenSaverPolicyFields.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const InvalidSavedPolicyAlert = { ...reviewStory(original.InvalidSavedPolicyAlert, {"source":"src/shared/components/TokenSaverPolicyFields.stories.jsx","standalone":false}), tags: ["play-fn"] };
