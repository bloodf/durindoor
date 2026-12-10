// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/cli-tools/components/CodexProfileControls.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/cli-tools/CodexProfileControls", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/cli-tools/components/CodexProfileControls.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const LoadedProfiles = { ...reviewStory(original.LoadedProfiles, {"source":"src/app/(dashboard)/dashboard/cli-tools/components/CodexProfileControls.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const EmptyState = { ...reviewStory(original.EmptyState, {"source":"src/app/(dashboard)/dashboard/cli-tools/components/CodexProfileControls.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const AddProfileModal = { ...reviewStory(original.AddProfileModal, {"source":"src/app/(dashboard)/dashboard/cli-tools/components/CodexProfileControls.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const EditProfileModalAndSave = { ...reviewStory(original.EditProfileModalAndSave, {"source":"src/app/(dashboard)/dashboard/cli-tools/components/CodexProfileControls.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const DeleteConfirmDialog = { ...reviewStory(original.DeleteConfirmDialog, {"source":"src/app/(dashboard)/dashboard/cli-tools/components/CodexProfileControls.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const Loading = { ...reviewStory(original.Loading, {"source":"src/app/(dashboard)/dashboard/cli-tools/components/CodexProfileControls.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const LoadError = { ...reviewStory(original.LoadError, {"source":"src/app/(dashboard)/dashboard/cli-tools/components/CodexProfileControls.stories.jsx","standalone":false}), tags: ["play-fn"] };
