// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../components/PromptDialog.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Components/Durin DS/Overlays/PromptDialog", parameters: reviewParameters(originalMeta.parameters, {"source":"src/shared/ui/components/PromptDialog.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const Default = { ...reviewStory(original.Default, {"source":"src/shared/ui/components/PromptDialog.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const WithDefaultValue = { ...reviewStory(original.WithDefaultValue, {"source":"src/shared/ui/components/PromptDialog.stories.jsx","standalone":false}), tags: [] };
