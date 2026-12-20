export default {
  id: "nvidia",
  priority: 20,
  hasFree: true,
  alias: "nvidia",
  display: {
    name: "NVIDIA NIM",
    icon: "developer_board",
    color: "#76B900",
    textIcon: "NV",
    website: "https://developer.nvidia.com/nim",
    notice: {
      text: "Free access for NVIDIA Developer Program members (prototyping & testing).",
      apiKeyUrl: "https://build.nvidia.com/settings/api-keys",
    },
  },
  category: "freeTier",
  // #6888: NVIDIA NIM multiplexes many unrelated vendor models behind ONE
  // base URL + ONE API key. A stale/renamed model's 404 must lock only that
  // model, but a connection-class failure (5xx, network) indicts the shared
  // connection and must lock account-wide. `passthroughModels` keeps the
  // 404/429 model-scoped; `passthroughConnectionWideErrors` adds the 5xx/0
  // connection-wide branch. Other passthrough routers (OpenRouter, etc.) keep
  // 5xx model-scoped unless they also opt into this flag.
  passthroughModels: true,
  passthroughConnectionWideErrors: true,
  transport: {
    timeoutMs: 90000,
    baseUrl: "https://integrate.api.nvidia.com/v1/chat/completions",
    validateUrl: "https://integrate.api.nvidia.com/v1/models",
    quirks: {
      dropClientMetadata: true,
      // NVIDIA enforces the OpenAI 64-char tool-name ceiling strictly.
      toolNameMaxLength: 64,
    },
  },
  // The first row is the provider's canonical default model: it backs the
  // connection-validation fallback probe, which posts to the chat endpoint
  // with `getDefaultModel(provider)` when the dedicated validateUrl probe
  // cannot decide the key. Keep the pre-existing head row there instead of a
  // newer catalog entry, so adding models never changes the validation model
  // (#1072).
  models: [
    { id: "meta/llama-3.3-70b-instruct", name: "Llama 3.3 70B Instruct" },
    // NVIDIA-hosted chat endpoints documented in the model catalog (#1072).
    { id: "stepfun-ai/step-5-preview", name: "Step 5 Preview" },
    { id: "minimaxai/minimax-m3.1-flash", name: "MiniMax M3.1 Flash" },
    { id: "z-ai/glm-5.3-flash", name: "GLM 5.3 Flash" },
    { id: "nvidia/nemotron-3.5-super-vl-120b-a12b", name: "Nemotron 3.5 Super VL" },
    { id: "mistralai/mistral-large-4-1t-a52b", name: "Mistral Large 4" },
    { id: "nvidia/riva-translate-4b-instruct-v2", name: "Riva Translate 4B v2" },
    { id: "poolside/laguna-xs-2.1", name: "Laguna XS 2.1" },
    { id: "nvidia/nemotron-3.5-bolt-e4b", name: "Nemotron 3.5 Bolt" },
    { id: "nvidia/nemotron-3.5-lightning-30b-a3b", name: "Nemotron 3.5 Lightning" },
    { id: "abacusai/dracarys-llama-3.1-70b-instruct", name: "Dracarys Llama 3.1 70B Instruct" },
    { id: "google/diffusiongemma-26b-a4b-it", name: "DiffusionGemma 26B A4B IT" },
    { id: "google/gemma-2-2b-it", name: "Gemma 2 2B IT" },
    { id: "google/gemma-3n-e2b-it", name: "Gemma 3n E2B IT" },
    { id: "meta/llama-3.1-8b-instruct", name: "Llama 3.1 8B Instruct" },
    { id: "meta/llama-3.2-11b-vision-instruct", name: "Llama 3.2 11B Vision Instruct" },
    { id: "meta/llama-3.2-1b-instruct", name: "Llama 3.2 1B Instruct" },
    { id: "meta/llama-3.2-3b-instruct", name: "Llama 3.2 3B Instruct" },
    { id: "meta/llama-3.2-90b-vision-instruct", name: "Llama 3.2 90B Vision Instruct" },
    { id: "meta/llama-4-maverick-17b-128e-instruct", name: "Llama 4 Maverick 17B 128E Instruct" },
    { id: "meta/llama-guard-4-12b", name: "Llama Guard 4 12B" },
    { id: "minimaxai/minimax-m3", name: "MiniMax M3" },
    { id: "z-ai/glm-5.2", name: "GLM 5.2" },
    /** Upstream #3397: advertise live Flash; saved configs resolve its retired alias at dispatch. */
    { id: "deepseek-ai/deepseek-v4-flash-0731", name: "DeepSeek V4 Flash", aliases: ["deepseek-ai/deepseek-v4-flash"] },
    { id: "moonshotai/kimi-k2.6", name: "Kimi K2.6" },
    { id: "mistralai/ministral-14b-instruct-2512", name: "Ministral 14B Instruct 2512" },
    { id: "mistralai/mistral-large-3-675b-instruct-2512", name: "Mistral Large 3 675B Instruct 2512" },
    { id: "mistralai/mistral-medium-3.5-128b", name: "Mistral Medium 3.5 128B" },
    { id: "mistralai/mistral-nemotron", name: "Mistral Nemotron" },
    { id: "mistralai/mistral-small-4-119b-2603", name: "Mistral Small 4 119B 2603" },
    { id: "mistralai/mixtral-8x7b-instruct-v0.1", name: "Mixtral 8x7B Instruct v0.1" },
    { id: "nvidia/ising-calibration-1-35b-a3b", name: "Ising Calibration 1 35B A3B" },
    { id: "nvidia/llama-3.1-nemoguard-8b-content-safety", name: "Llama 3.1 Nemoguard 8B Content Safety" },
    { id: "nvidia/llama-3.1-nemoguard-8b-topic-control", name: "Llama 3.1 Nemoguard 8B Topic Control" },
    { id: "nvidia/llama-3.1-nemotron-nano-8b-v1", name: "Llama 3.1 Nemotron Nano 8B v1" },
    { id: "nvidia/llama-3.1-nemotron-nano-vl-8b-v1", name: "Llama 3.1 Nemotron Nano VL 8B v1" },
    { id: "nvidia/llama-3.1-nemotron-safety-guard-8b-v3", name: "Llama 3.1 Nemotron Safety Guard 8B v3" },
    { id: "nvidia/llama-3.3-nemotron-super-49b-v1", name: "Llama 3.3 Nemotron Super 49B v1" },
    { id: "nvidia/llama-3.3-nemotron-super-49b-v1.5", name: "Llama 3.3 Nemotron Super 49B v1.5" },
    { id: "nvidia/nemotron-3-content-safety", name: "Nemotron 3 Content Safety" },
    { id: "nvidia/nemotron-3-nano-30b-a3b", name: "Nemotron 3 Nano 30B A3B" },
    { id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", name: "Nemotron 3 Nano Omni 30B A3B Reasoning" },
    { id: "nvidia/nemotron-3-ultra-550b-a55b", name: "Nemotron 3 Ultra" },
    { id: "nvidia/nemotron-3.5-content-safety", name: "Nemotron 3.5 Content Safety" },
    { id: "nvidia/nemotron-mini-4b-instruct", name: "Nemotron Mini 4B Instruct" },
    { id: "nvidia/nemotron-nano-12b-v2-vl", name: "Nemotron Nano 12B v2 VL" },
    { id: "nvidia/nvidia-nemotron-nano-9b-v2", name: "NVIDIA Nemotron Nano 9B v2" },
    { id: "nvidia/riva-translate-4b-instruct-v1.1", name: "Riva Translate 4B Instruct v1.1" },
    { id: "qwen/qwen3-next-80b-a3b-instruct", name: "Qwen3 Next 80B A3B Instruct" },
    { id: "qwen/qwen3.5-122b-a10b", name: "Qwen3.5 122B A10B" },
    { id: "sarvamai/sarvam-m", name: "Sarvam M" },
    { id: "stepfun-ai/step-3.5-flash", name: "Step 3.5 Flash" },
    { id: "stepfun-ai/step-3.7-flash", name: "Step 3.7 Flash" },
    { id: "stockmark/stockmark-2-100b-instruct", name: "Stockmark 2 100B Instruct" },
    { id: "upstage/solar-10.7b-instruct", name: "Solar 10.7B Instruct" },
    { id: "meta/muse-glimmer-30b", name: "Muse Glimmer 30B" },
    { id: "google/gemma-4-31b-it", name: "Gemma 4 31B" },
    { id: "openai/gpt-oss-20b", name: "GPT OSS 20B" },
    { id: "deepseek-ai/deepseek-v4-pro", name: "DeepSeek V4 Pro" },
    { id: "nvidia/nemotron-3.5-embed-8b", name: "Nemotron 3.5 Embed 8B", dimensions: 4096, params: ["input_type"], kind: "embedding" },
    { id: "nvidia/nemotron-3.5-embed-1b", name: "Nemotron 3.5 Embed 1B", dimensions: 2048, params: ["input_type"], kind: "embedding" },
    { id: "nvidia/nemotron-3-embed-1b", name: "Nemotron 3 Embed 1B", dimensions: 2048, params: ["input_type"], kind: "embedding" },
    { id: "nvidia/nv-embedqa-mistral-7b-v2", name: "NV EmbedQA Mistral 7B v2", dimensions: 4096, params: ["input_type"], kind: "embedding" },
    { id: "nvidia/embed-qa-4", name: "Embed QA 4", dimensions: 1024, params: ["input_type"], kind: "embedding" },
    { id: "nvidia/llama-3.2-nemoretriever-1b-vlm-embed-v1", name: "Llama 3.2 Nemoretriever 1B VLM Embed v1", dimensions: 2048, params: ["input_type"], kind: "embedding" },
    { id: "nvidia/llama-3.2-nv-embedqa-1b-v1", name: "Llama 3.2 NV EmbedQA 1B v1", dimensions: 2048, params: ["input_type"], kind: "embedding" },
    { id: "nvidia/nvclip", name: "NVCLIP", dimensions: 1024, kind: "embedding" },
    { id: "black-forest-labs/flux.2-klein-4b", name: "FLUX.2 Klein 4B", kind: "image", params: ["width", "height", "seed", "steps"], capabilities: ["text2img", "edit"] },
    { id: "black-forest-labs/flux.1-dev", name: "FLUX.1 Dev", kind: "image", params: ["width", "height", "mode", "cfg_scale", "seed", "steps"], capabilities: ["text2img", "edit"] },
    { id: "black-forest-labs/flux.1-schnell", name: "FLUX.1 Schnell", kind: "image", params: ["width", "height", "seed", "steps"] },
    { id: "black-forest-labs/flux.1-kontext-dev", name: "FLUX.1 Kontext Dev", kind: "image", params: ["aspect_ratio", "cfg_scale", "seed", "steps"], capabilities: ["edit"] },
    { id: "nvidia/parakeet-ctc-1.1b-asr", name: "Parakeet CTC 1.1B ASR", kind: "stt" },
    { id: "nvidia/magpie-tts-multilingual", name: "Magpie TTS Multilingual", kind: "tts" },
  ],
  serviceKinds: ["llm", "embedding", "stt", "tts", "image"],
  imageConfig: { baseUrl: "https://ai.api.nvidia.com/v1/genai" },
  embeddingConfig: { baseUrl: "https://integrate.api.nvidia.com/v1/embeddings", authType: "apikey", authHeader: "bearer" },
  // Hosted HTTP endpoints published by each model's NVIDIA API reference.
  sttConfig: {
    baseUrl: "https://1598d209-5e27-4d3c-8079-4751568b1081.invocation.api.nvcf.nvidia.com/v1/audio/transcriptions",
    format: "nvidia-asr", authType: "apikey", authHeader: "bearer",
    models: [{ id: "nvidia/parakeet-ctc-1.1b-asr", name: "Parakeet CTC 1.1B ASR" }],
  },
  ttsConfig: {
    baseUrl: "https://877104f7-e885-42b9-8de8-f6e4c6303969.invocation.api.nvcf.nvidia.com/v1/audio/synthesize",
    format: "nvidia-tts", authType: "apikey", authHeader: "bearer",
    models: [{ id: "nvidia/magpie-tts-multilingual", name: "Magpie TTS Multilingual" }],
  },
};
