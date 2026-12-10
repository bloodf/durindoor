// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../components/ReauthDialog.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Workflows/shared/ReauthDialog", parameters: reviewParameters(originalMeta.parameters, {"source":"src/shared/components/ReauthDialog.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const OpenPasswordPrompt = { ...reviewStory(original.OpenPasswordPrompt, {"source":"src/shared/components/ReauthDialog.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const OpenWithMfaRequired = { ...reviewStory(original.OpenWithMfaRequired, {"source":"src/shared/components/ReauthDialog.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const ConfirmSubmission = { ...reviewStory(original.ConfirmSubmission, {"source":"src/shared/components/ReauthDialog.stories.jsx","standalone":false}), tags: ["play-fn"] };
