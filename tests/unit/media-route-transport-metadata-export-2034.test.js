import { describe, expect, it } from "vitest";
import * as routes from "../../src/sse/services/mediaRoutes.js";
import { MEDIA_KIND_TRANSPORTS as canonicalTransports, mediaKindForEndpoint } from "../../src/shared/constants/mediaRoutes.js";

describe("media route transport metadata barrel", () => {
  it("lets consumers enumerate each kind's transport and endpoints", () => {
    expect(routes.MEDIA_KIND_TRANSPORTS).toEqual(canonicalTransports);
    expect(Object.keys(routes.MEDIA_KIND_TRANSPORTS).sort()).toEqual(routes.MEDIA_ROUTE_KINDS.map(({ id }) => id).sort());

    for (const { id, endpoint } of routes.MEDIA_ROUTE_KINDS) {
      const transport = routes.MEDIA_KIND_TRANSPORTS[id];
      expect(transport.configKey).toEqual(expect.stringMatching(/Config$/));
      expect(transport.endpoints).toContain(endpoint);
      expect(routes.MEDIA_ROUTE_ENDPOINTS[id].map(({ path }) => path)).toEqual(transport.endpoints);
      for (const path of transport.endpoints) expect(mediaKindForEndpoint(path)).toBe(id);
    }
    expect(routes.MEDIA_KIND_TRANSPORTS.stt.endpoints).toContain("/v1/audio/translations");
    expect(routes.MEDIA_KIND_TRANSPORTS.video.endpoints).toContain("/v1/videos");
    expect(mediaKindForEndpoint("/v1/not-media")).toBeNull();
  });
});
