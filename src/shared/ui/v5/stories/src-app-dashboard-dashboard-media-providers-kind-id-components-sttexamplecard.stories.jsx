// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.
import React from 'react';
import originalMeta, * as original from "../../../../app/(dashboard)/dashboard/media-providers/[kind]/[id]/components/SttExampleCard.stories.jsx";
import { reviewDecorator } from '../ReviewFrame.jsx';
import { reviewParameters, reviewStory } from '../review-parameters.js';
const meta = { ...originalMeta, title: "V5 review/Pages/media/SttExampleCard", parameters: reviewParameters(originalMeta.parameters, {"source":"src/app/(dashboard)/dashboard/media-providers/[kind]/[id]/components/SttExampleCard.stories.jsx","standalone":false}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };
export default meta;
export const Default = { ...reviewStory(original.Default, {"source":"src/app/(dashboard)/dashboard/media-providers/[kind]/[id]/components/SttExampleCard.stories.jsx","standalone":false}), tags: [] };
export const CustomSttModel = { ...reviewStory(original.CustomSttModel, {"source":"src/app/(dashboard)/dashboard/media-providers/[kind]/[id]/components/SttExampleCard.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const CurlCopies = { ...reviewStory(original.CurlCopies, {"source":"src/app/(dashboard)/dashboard/media-providers/[kind]/[id]/components/SttExampleCard.stories.jsx","standalone":false}), tags: ["play-fn"] };
export const UploadAndTranscribe = { ...reviewStory(original.UploadAndTranscribe, {"source":"src/app/(dashboard)/dashboard/media-providers/[kind]/[id]/components/SttExampleCard.stories.jsx","standalone":false}), tags: ["play-fn"] };
