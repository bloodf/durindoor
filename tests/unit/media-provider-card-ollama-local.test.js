import { describe, expect, it, vi } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/link", () => ({
  default: function Link({ children, href }) {
    return React.createElement("a", { href }, children);
  },
}));

vi.mock("@/shared/components", () => ({
  Card: function Card({ children }) {
    return React.createElement("div", { className: "card" }, children);
  },
  Badge: function Badge({ children }) {
    return React.createElement("span", { className: "badge" }, children);
  },
}));

vi.mock("@/shared/components/ProviderIcon", () => ({
  default: function ProviderIcon({ alt }) {
    return React.createElement("img", { alt });
  },
}));

import { AI_PROVIDERS } from "../../src/shared/constants/providers.js";
import { matchProviders } from "../../src/app/(dashboard)/dashboard/media-providers/components/MediaProviderFilter.jsx";
import { MediaProviderCard } from "../../src/app/(dashboard)/dashboard/media-providers/components/MediaProviderCard.jsx";

describe("MediaProviderCard renders local Ollama embedding provider", () => {
  it("shows ollama-local card on embedding kind", () => {
    const provider = AI_PROVIDERS["ollama-local"];
    expect(provider).toBeDefined();
    const html = renderToStaticMarkup(
      React.createElement(MediaProviderCard, {
        provider,
        kind: "embedding",
        connections: [],
        onToggle: () => {},
      })
    );
    expect(html).toContain("Ollama Local");
    expect(html).toContain('/dashboard/media-providers/embedding/ollama-local');
  });
});

it("prioritizes active providers and matches public names, IDs and prefixes only", () => {
  const providers = [{ id: "cloud", name: "Hosted" }, { id: "local", prefix: "Desktop" }];
  const connections = [{ provider: "cloud", isActive: false }, { provider: "local", name: "private" }];
  expect(matchProviders(providers, connections, "")).toEqual([providers[1], providers[0]]);
  expect(matchProviders(providers, connections, " Desk ")).toEqual([providers[1]]);
  expect(matchProviders(providers, connections, "private")).toEqual([]);
  expect(providers[0].id).toBe("cloud");
});
