// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/settings/entra/page.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/settings/EntraSettingsPage", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/settings/entra/page.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const Loading = { ...reviewStory(original.Loading, {"source":"src/app/(dashboard)/dashboard/settings/entra/page.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const UnconfiguredDisabled = { ...reviewStory(original.UnconfiguredDisabled, {"source":"src/app/(dashboard)/dashboard/settings/entra/page.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const ConfiguredAndSave = { ...reviewStory(original.ConfiguredAndSave, {"source":"src/app/(dashboard)/dashboard/settings/entra/page.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const ReprovisionSuccess = { ...reviewStory(original.ReprovisionSuccess, {"source":"src/app/(dashboard)/dashboard/settings/entra/page.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const ReprovisionError = { ...reviewStory(original.ReprovisionError, {"source":"src/app/(dashboard)/dashboard/settings/entra/page.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const LoadError = { ...reviewStory(original.LoadError, {"source":"src/app/(dashboard)/dashboard/settings/entra/page.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const DamagedConfiguration = { ...reviewStory(original.DamagedConfiguration, {"source":"src/app/(dashboard)/dashboard/settings/entra/page.stories.jsx","standalone":false}), tags: ["play-fn"] };
