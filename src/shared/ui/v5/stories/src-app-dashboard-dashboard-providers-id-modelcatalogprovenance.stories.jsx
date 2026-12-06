// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/providers/[id]/ModelCatalogProvenance.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/providers/ModelCatalogProvenance", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/providers/[id]/ModelCatalogProvenance.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const Fresh = { ...reviewStory(original.Fresh, {"source":"src/app/(dashboard)/dashboard/providers/[id]/ModelCatalogProvenance.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const Empty = { ...reviewStory(original.Empty, {"source":"src/app/(dashboard)/dashboard/providers/[id]/ModelCatalogProvenance.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const StaleSnapshot = { ...reviewStory(original.StaleSnapshot, {"source":"src/app/(dashboard)/dashboard/providers/[id]/ModelCatalogProvenance.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const DiscoveryBeforeFirstSnapshot = { ...reviewStory(original.DiscoveryBeforeFirstSnapshot, {"source":"src/app/(dashboard)/dashboard/providers/[id]/ModelCatalogProvenance.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const Error = { ...reviewStory(original.Error, {"source":"src/app/(dashboard)/dashboard/providers/[id]/ModelCatalogProvenance.stories.jsx","standalone":false}), tags: ["play-fn"] };
