import React from "react";
import { expect, userEvent, within } from "storybook/test";
import MediaProviderDetailPage from "./page.js";

const baseRoutes = {
  "GET /api/tunnel/status": { body: {}, status: 200 },
  "GET /api/providers": { body: { connections: [{ id: "openai-1", provider: "openai", name: "Production", priority: 1, isActive: true, testStatus: "success" }] }, status: 200 },
  "GET /api/settings": { body: { providerStrategies: {} } },
  "GET /api/proxy-pools": { body: { proxyPools: [] } },
  "GET /api/models/alias": { body: { aliases: {} } },
  "GET /api/providers/client": { body: { connections: [] }, status: 200 },
  "GET /api/models/custom": { body: { models: [] }, status: 200 },
  "POST /api/v1/embeddings": { body: { object: "list", data: [{ object: "embedding", index: 0, embedding: [0.002301, -0.019212, 0.004815, -0.031249, 0.022918] }], model: "openai/text-embedding-3-small", usage: { prompt_tokens: 9, total_tokens: 9 } }, status: 200 },
};

const meta = {
  title: "Production/media/ProviderDetail",
  component: MediaProviderDetailPage,
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/media-providers/embedding/openai",
      params: { kind: "embedding", id: "openai" },
      routes: baseRoutes,
    },
  },
};

export default meta;

// Page-level coverage:
//   - Header, badges, ProviderLogo: covered here.
//   - ConnectionsCard, ModelsCard, ProviderInfoCard: NOT covered here (owned
//     by the providers / shared lane; see producer's stories).
//   - EmbeddingExampleCard, SttExampleCard, TtsExampleCard, GenericExampleCard:
//     exercised in their dedicated stories under [kind]/[id]/components/*.
export const Loaded = {};

export const EmbeddingExample = {};

export const RunExample = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const run = await canvas.findByRole("button", { name: /Run/ });
    await userEvent.click(run);
    await expect(await canvas.findByText(/⚡ \d+ms/, { selector: "span" }, { timeout: 3000 })).toBeInTheDocument();
  },
};

export const TtsExample = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/media-providers/tts/openai",
      params: { kind: "tts", id: "openai" },
      routes: baseRoutes,
    },
  },
};

export const SttExample = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/media-providers/stt/openai",
      params: { kind: "stt", id: "openai" },
      routes: baseRoutes,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByLabelText("Model")).toBeVisible();
    await expect(canvas.getByLabelText("Audio file")).toBeInTheDocument();
    await expect(canvas.getByText("Choose audio file")).toBeVisible();
  },
};

export const GenericExample = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/media-providers/webSearch/tavily",
      params: { kind: "webSearch", id: "tavily" },
      routes: baseRoutes,
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByLabelText("Query")).toBeVisible();
    await expect(canvas.getByLabelText("API Key")).toBeVisible();
  },
};

export const CustomEmbeddingDetail = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/media-providers/embedding/custom-embedding-voyage",
      params: { kind: "embedding", id: "custom-embedding-voyage" },
      routes: {
        ...baseRoutes,
        "GET /api/provider-nodes": { body: { nodes: [{ id: "custom-embedding-voyage", name: "Voyage Internal", prefix: "voyage" }] }, status: 200 },
        "DELETE /api/provider-nodes/custom-embedding-voyage": { body: { error: "Node is in use" }, status: 409 },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText("Voyage Internal")).toBeVisible();
    await expect(canvas.getByText("Custom · voyage")).toBeVisible();
    await userEvent.click(canvas.getByRole("button", { name: "Delete" }));
    const dialog = within(await within(document.body).findByRole("dialog"));
    await userEvent.click(dialog.getByRole("button", { name: "Delete", exact: true }));
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Node is in use");
  },
};
