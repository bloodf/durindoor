export default {
  id: "topaz",
  alias: "topaz",
  display: {
    name: "Topaz",
    icon: "image",
    color: "#059669",
    textIcon: "TP",
    website: "https://topazlabs.com",
    notice: {
      apiKeyUrl: "https://topazlabs.com/account"
    }
  },
  category: "apikey",
  authType: "apikey",
  models: [{ id: "topaz-enhance", name: "topaz-enhance", kind: "image", inputModalities: ["image"] }],
  serviceKinds: [
    "image",
    "upscale"
  ],
  // POST /v1/images/upscale: /image/v1/enhance with factor 2 or 4.
  upscaleConfig: { models: [{ id: "topaz-enhance", name: "Topaz Labs Enhance", factors: [2, 4] }] }
};
