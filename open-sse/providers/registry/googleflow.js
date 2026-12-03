import {
  GOOGLE_FLOW_UNSUPPORTED_REASON,
  GOOGLE_FLOW_VIDEO_MODELS,
} from "../../services/providerParity/native-googleflow-video/config.js";

// Google Flow (labs.google/flow) Veo video, registered FAIL-FAST (#2034).
// The source entry is unsupported: its submit and poll paths 404 and the only
// reported working path rejects the stored OAuth bearer. /v1/video/generations
// answers every request with 501 and the documented reason before any
// credential lookup; nothing is sent, selected, cooled or billed. Hidden and
// without a chat transport or videoConfig, so it is never listed or routed as
// a working video provider.
export default {
  id: "googleflow",
  priority: 905,
  alias: "flow",
  display: {
    name: "Google Flow",
    icon: "movie",
    color: "#4285F4",
    textIcon: "GF",
    website: "https://labs.google/flow",
    notice: { text: GOOGLE_FLOW_UNSUPPORTED_REASON },
  },
  category: "oauth",
  authType: "oauth",
  transport: null,
  unsupported: true,
  unsupportedReason: GOOGLE_FLOW_UNSUPPORTED_REASON,
  // Every row states why it cannot be routed, so the catalog and discovery
  // skip it (modelListCore) while /v1/video/generations still answers 501.
  models: GOOGLE_FLOW_VIDEO_MODELS.map(({ id, name }) => ({ id, name, kind: "video", routingUnavailableReason: GOOGLE_FLOW_UNSUPPORTED_REASON })),
  serviceKinds: ["video"],
  hidden: true,
};
