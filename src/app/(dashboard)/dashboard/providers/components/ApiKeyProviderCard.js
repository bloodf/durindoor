"use client";

import PropTypes from "prop-types";
import { OPENAI_COMPATIBLE_PREFIX, ANTHROPIC_COMPATIBLE_PREFIX } from "@/shared/constants/providers";
import ProviderCard from "./ProviderCard";

export default function ApiKeyProviderCard({ providerId, provider, ...props }) {
  const anthropic = providerId.startsWith(ANTHROPIC_COMPATIBLE_PREFIX);
  const openai = providerId.startsWith(OPENAI_COMPATIBLE_PREFIX);
  const responses = provider.apiType === "responses";
  const fallback = anthropic ? "/providers/anthropic-m.png" :
    openai ? (responses ? "/providers/oai-r.png" : "/providers/oai-cc.png") : undefined;
  const apiLabel = anthropic ? "Messages" : openai ? (responses ? "Responses" : "Chat") : undefined;
  return (
    <ProviderCard
      {...props}
      providerId={providerId}
      provider={provider}
      compatibleFallback={fallback}
      apiLabel={apiLabel}
    />
  );
}

ApiKeyProviderCard.propTypes = {
  providerId: PropTypes.string.isRequired,
  provider: PropTypes['shape']({ apiType: PropTypes.string }).isRequired,
};
