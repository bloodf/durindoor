// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/cli-tools/components/ApiKeySelect.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/cli-tools/ApiKeySelect", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/cli-tools/components/ApiKeySelect.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const Empty = { ...reviewStory(original.Empty, {"source":"src/app/(dashboard)/dashboard/cli-tools/components/ApiKeySelect.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const WithManagedKeys = { ...reviewStory(original.WithManagedKeys, {"source":"src/app/(dashboard)/dashboard/cli-tools/components/ApiKeySelect.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const CloudEnabled = { ...reviewStory(original.CloudEnabled, {"source":"src/app/(dashboard)/dashboard/cli-tools/components/ApiKeySelect.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const TypeInput = { ...reviewStory(original.TypeInput, {"source":"src/app/(dashboard)/dashboard/cli-tools/components/ApiKeySelect.stories.jsx","standalone":false}), tags: ["play-fn"] };
