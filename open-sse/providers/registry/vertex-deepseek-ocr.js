// Native OCR only, ported from OmniRoute c71f0065a7efe9230ec23b96a12253b050c4d7ad
// (MIT) open-sse/config/ocrRegistry.ts (`vertex-deepseek-ocr`). There is no
// built-in model: callers name their self-deployed DeepSeek-OCR model on
// Vertex Model Garden; the retired managed deepseek-ocr-maas id is refused.
export default {
  id: "vertex-deepseek-ocr",
  priority: 277,
  alias: "vertex-deepseek-ocr",
  display: {
    name: "Vertex DeepSeek-OCR",
    icon: "document_scanner",
    color: "#4285F4",
    textIcon: "VD",
    website: "https://cloud.google.com/vertex-ai/generative-ai/docs/model-garden/explore-models",
    notice: {
      text: "Paste a Service Account JSON (or an access token). Set providerSpecificData.project and, optionally, region (default us-central1).",
      apiKeyUrl: "https://console.cloud.google.com/iam-admin/serviceaccounts",
    },
  },
  category: "apikey",
  authType: "apikey",
  // providerSpecificData.project / region select the endpoint on
  // https://aiplatform.googleapis.com; a configured base URL is refused.
  hasProviderSpecificData: true,
  // OCR only: no chat transport. ocrCore runs the native adapter.
  transport: null,
  models: [],
  serviceKinds: ["ocr"],
};
