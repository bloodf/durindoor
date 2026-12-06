// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/providers/components/LanDiscoveryPanel.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/providers/components/LanDiscoveryPanel", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/providers/components/LanDiscoveryPanel.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const Idle = { ...reviewStory(original.Idle, {"source":"src/app/(dashboard)/dashboard/providers/components/LanDiscoveryPanel.stories.jsx","standalone":false}), tags: [] };
export const WithCandidates = { ...reviewStory(original.WithCandidates, {"source":"src/app/(dashboard)/dashboard/providers/components/LanDiscoveryPanel.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const Empty = { ...reviewStory(original.Empty, {"source":"src/app/(dashboard)/dashboard/providers/components/LanDiscoveryPanel.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const Disabled = { ...reviewStory(original.Disabled, {"source":"src/app/(dashboard)/dashboard/providers/components/LanDiscoveryPanel.stories.jsx","standalone":false}), tags: ["play-fn"] };
