// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/providers/[id]/CookieImportModal.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/providers/CookieImportModal", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/providers/[id]/CookieImportModal.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const Open = { ...reviewStory(original.Open, {"source":"src/app/(dashboard)/dashboard/providers/[id]/CookieImportModal.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const InvalidInput = { ...reviewStory(original.InvalidInput, {"source":"src/app/(dashboard)/dashboard/providers/[id]/CookieImportModal.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const Pending = { ...reviewStory(original.Pending, {"source":"src/app/(dashboard)/dashboard/providers/[id]/CookieImportModal.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const VeoExistingSession = { ...reviewStory(original.VeoExistingSession, {"source":"src/app/(dashboard)/dashboard/providers/[id]/CookieImportModal.stories.jsx","standalone":false}), tags: ["play-fn"] };
