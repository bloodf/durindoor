// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../components/Modal.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Workflows/shared-overlays/Modal", parameters: reviewParameters(originalMeta.parameters, {"source":"src/shared/components/Modal.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const Default = { ...reviewStory(original.Default, {"source":"src/shared/components/Modal.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const OpenConfirmation = { ...reviewStory(original.OpenConfirmation, {"source":"src/shared/components/Modal.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const Confirmation = { ...reviewStory(original.Confirmation, {"source":"src/shared/components/Modal.stories.jsx","standalone":false}), tags: ["play-fn"] };
