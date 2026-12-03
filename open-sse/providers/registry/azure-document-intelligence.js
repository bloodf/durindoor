import { AZURE_DI_MODELS } from "../../services/providerParity/native-ocr-azure-document-intelligence/config.js";

// Native OCR only, ported from OmniRoute c71f0065a7efe9230ec23b96a12253b050c4d7ad
// (MIT) open-sse/config/ocrRegistry.ts (`azure-document-intelligence`).
export default {
  id: "azure-document-intelligence",
  priority: 276,
  alias: "azure-document-intelligence",
  display: {
    name: "Azure Document Intelligence",
    icon: "document_scanner",
    color: "#0078D4",
    textIcon: "DI",
    website: "https://azure.microsoft.com/en-us/products/ai-services/ai-document-intelligence",
    notice: {
      text: "Set the connection endpoint (providerSpecificData.baseUrl) to your resource origin, https://<resource>.cognitiveservices.azure.com.",
      apiKeyUrl: "https://portal.azure.com/#view/Microsoft_Azure_ProjectOxford/CognitiveServicesHub/~/FormRecognizer",
    },
  },
  category: "apikey",
  authType: "apikey",
  // The endpoint is per resource: providerSpecificData.baseUrl, a bare https
  // origin on an Azure AI services host. The key is sent as
  // Ocp-Apim-Subscription-Key only to that connection's own endpoint.
  hasProviderSpecificData: true,
  // OCR only: no chat transport. ocrCore runs the native adapter.
  transport: null,
  models: AZURE_DI_MODELS.map(({ id, name }) => ({ id, name, kind: "ocr" })),
  serviceKinds: ["ocr"],
};
