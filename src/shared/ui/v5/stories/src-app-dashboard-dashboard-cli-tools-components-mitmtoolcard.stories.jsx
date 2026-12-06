// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/cli-tools/components/MitmToolCard.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/cli-tools/MitmToolCard", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/cli-tools/components/MitmToolCard.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const Collapsed = { ...reviewStory(original.Collapsed, {"source":"src/app/(dashboard)/dashboard/cli-tools/components/MitmToolCard.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const DnsOff = { ...reviewStory(original.DnsOff, {"source":"src/app/(dashboard)/dashboard/cli-tools/components/MitmToolCard.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const DnsActive = { ...reviewStory(original.DnsActive, {"source":"src/app/(dashboard)/dashboard/cli-tools/components/MitmToolCard.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const SudoPrompted = { ...reviewStory(original.SudoPrompted, {"source":"src/app/(dashboard)/dashboard/cli-tools/components/MitmToolCard.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const KiroDnsActive = { ...reviewStory(original.KiroDnsActive, {"source":"src/app/(dashboard)/dashboard/cli-tools/components/MitmToolCard.stories.jsx","standalone":false}), tags: ["play-fn"] };
