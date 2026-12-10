// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/profile/PasskeysCard.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/profile/PasskeysCard", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/profile/PasskeysCard.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const Collapsed = { ...reviewStory(original.Collapsed, {"source":"src/app/(dashboard)/dashboard/profile/PasskeysCard.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const LoadedWithPasskeys = { ...reviewStory(original.LoadedWithPasskeys, {"source":"src/app/(dashboard)/dashboard/profile/PasskeysCard.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const EmptyPasskeys = { ...reviewStory(original.EmptyPasskeys, {"source":"src/app/(dashboard)/dashboard/profile/PasskeysCard.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const RenamePasskeyModal = { ...reviewStory(original.RenamePasskeyModal, {"source":"src/app/(dashboard)/dashboard/profile/PasskeysCard.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const ModeChangeReauthModal = { ...reviewStory(original.ModeChangeReauthModal, {"source":"src/app/(dashboard)/dashboard/profile/PasskeysCard.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const LoadError = { ...reviewStory(original.LoadError, {"source":"src/app/(dashboard)/dashboard/profile/PasskeysCard.stories.jsx","standalone":false}), tags: ["play-fn"] };
