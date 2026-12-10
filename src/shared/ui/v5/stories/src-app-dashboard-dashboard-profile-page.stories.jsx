// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/profile/page.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/profile/ProfilePage", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/profile/page.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const Default = { ...reviewStory(original.Default, {"source":"src/app/(dashboard)/dashboard/profile/page.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const OidcAndProxy = { ...reviewStory(original.OidcAndProxy, {"source":"src/app/(dashboard)/dashboard/profile/page.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const ShutdownConfirm = { ...reviewStory(original.ShutdownConfirm, {"source":"src/app/(dashboard)/dashboard/profile/page.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const DatabaseExportPrompt = { ...reviewStory(original.DatabaseExportPrompt, {"source":"src/app/(dashboard)/dashboard/profile/page.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const SelectiveTransferPreview = { ...reviewStory(original.SelectiveTransferPreview, {"source":"src/app/(dashboard)/dashboard/profile/page.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const SettingsUnavailable = { ...reviewStory(original.SettingsUnavailable, {"source":"src/app/(dashboard)/dashboard/profile/page.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const SettingsLoading = { ...reviewStory(original.SettingsLoading, {"source":"src/app/(dashboard)/dashboard/profile/page.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const ToolSourceDiagnostics = { ...reviewStory(original.ToolSourceDiagnostics, {"source":"src/app/(dashboard)/dashboard/profile/page.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const GeneralTab = { ...reviewStory(original.GeneralTab, {"source":"src/app/(dashboard)/dashboard/profile/page.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const NetworkTab = { ...reviewStory(original.NetworkTab, {"source":"src/app/(dashboard)/dashboard/profile/page.stories.jsx","standalone":false}), tags: ["play-fn"] };
