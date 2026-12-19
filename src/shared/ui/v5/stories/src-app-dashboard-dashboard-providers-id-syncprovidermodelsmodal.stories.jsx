// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/providers/[id]/SyncProviderModelsModal.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/providers/SyncProviderModelsModal", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/providers/[id]/SyncProviderModelsModal.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const OpenReady = { ...reviewStory(original.OpenReady, {"source":"src/app/(dashboard)/dashboard/providers/[id]/SyncProviderModelsModal.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const SyncingLoading = { ...reviewStory(original.SyncingLoading, {"source":"src/app/(dashboard)/dashboard/providers/[id]/SyncProviderModelsModal.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const SyncResult = { ...reviewStory(original.SyncResult, {"source":"src/app/(dashboard)/dashboard/providers/[id]/SyncProviderModelsModal.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const DiscoveryError = { ...reviewStory(original.DiscoveryError, {"source":"src/app/(dashboard)/dashboard/providers/[id]/SyncProviderModelsModal.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const SaveError = { ...reviewStory(original.SaveError, {"source":"src/app/(dashboard)/dashboard/providers/[id]/SyncProviderModelsModal.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const NoConnections = { ...reviewStory(original.NoConnections, {"source":"src/app/(dashboard)/dashboard/providers/[id]/SyncProviderModelsModal.stories.jsx","standalone":false}), tags: ["play-fn"] };
