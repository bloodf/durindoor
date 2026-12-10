// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/providers/[id]/UcSignInPanel.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/providers/UcSignInPanel", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/providers/[id]/UcSignInPanel.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const SignInFlow = { ...reviewStory(original.SignInFlow, {"source":"src/app/(dashboard)/dashboard/providers/[id]/UcSignInPanel.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const ConnectedSavedSession = { ...reviewStory(original.ConnectedSavedSession, {"source":"src/app/(dashboard)/dashboard/providers/[id]/UcSignInPanel.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const CookieImportConnected = { ...reviewStory(original.CookieImportConnected, {"source":"src/app/(dashboard)/dashboard/providers/[id]/UcSignInPanel.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const SignInError = { ...reviewStory(original.SignInError, {"source":"src/app/(dashboard)/dashboard/providers/[id]/UcSignInPanel.stories.jsx","standalone":false}), tags: ["play-fn"] };
