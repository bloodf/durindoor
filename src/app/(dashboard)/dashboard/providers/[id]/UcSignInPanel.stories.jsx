/**
 * Storybook CSF stories for UcSignInPanel covering sign-in code flow,
 * connected email verification state, cookie import connected state, and error state.
 */
import React from "react";
import { expect, userEvent, within } from "storybook/test";
import UcSignInPanel from "./UcSignInPanel";

const PROBE_FLOW_ID = "00000000-0000-4000-8000-000000000000";

function makeUcBaseRoutes() {
  return {
    "POST /api/providers/uc/signin/cancel": async (request) => {
      const payload = await request.json();
      if (payload.flowId === PROBE_FLOW_ID) {
        return { status: 404, body: { kind: "unknown_flow", error: "Unknown sign-in flow" } };
      }
      return { body: { cancelled: true } };
    },
  };
}

const meta = {
  title: "Production/providers/UcSignInPanel",
  component: UcSignInPanel,
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers/uc",
      routes: makeUcBaseRoutes(),
    },
  },
};

export default meta;

export const SignInFlow = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers/uc",
      routes: {
        ...makeUcBaseRoutes(),
        "POST /api/providers/uc/signin/start": {
          body: {
            flowId: "flow-uc-01",
            state: "code_sent",
            expiresAt: "2026-09-05T12:00:00.000Z",
            attemptsLeft: 3,
          },
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("heading", { name: "UC (uncensored.com) consumer sign-in" })).toBeVisible();
    const sendButton = canvas.getByRole("button", { name: "Send sign-in code" });
    await expect(sendButton).toBeDisabled();
    await userEvent.click(canvas.getByRole("checkbox", { name: /I consent to sign in/i }));
    await expect(sendButton).toBeEnabled();
    await userEvent.type(canvas.getByLabelText("Email"), "uc-operator@example.test");
    await userEvent.click(sendButton);
    await expect(await canvas.findByLabelText("Six-digit code")).toBeVisible();
    await expect(canvas.getByRole("button", { name: "Verify code" })).toBeVisible();
    await expect(canvas.getByRole("status")).toHaveTextContent(/Code sent\. 3 attempts/);
  },
};

export const ConnectedSavedSession = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers/uc",
      routes: {
        ...makeUcBaseRoutes(),
        "POST /api/providers/uc/signin/start": {
          body: {
            flowId: "flow-uc-02",
            state: "code_sent",
            expiresAt: "2026-09-05T12:00:00.000Z",
            attemptsLeft: 3,
          },
        },
        "POST /api/providers/uc/signin/verify": {
          body: { connectionId: "uc-conn-01" },
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("heading", { name: "UC (uncensored.com) consumer sign-in" })).toBeVisible();
    await userEvent.click(canvas.getByRole("checkbox", { name: /I consent to sign in/i }));
    await userEvent.type(canvas.getByLabelText("Email"), "uc-operator@example.test");
    await userEvent.click(canvas.getByRole("button", { name: "Send sign-in code" }));
    await userEvent.type(await canvas.findByLabelText("Six-digit code"), "123456");
    await userEvent.click(canvas.getByRole("button", { name: "Verify code" }));
    await expect(await canvas.findByText("Signed in. Connection uc-conn-01 saved.")).toBeVisible();
  },
};

export const CookieImportConnected = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers/uc",
      routes: {
        ...makeUcBaseRoutes(),
        "POST /api/providers/uc/cookies/import": {
          body: { connectionId: "uc-cookie-02" },
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("heading", { name: "UC (uncensored.com) consumer sign-in" })).toBeVisible();
    await userEvent.click(canvas.getByRole("checkbox", { name: /I consent to sign in/i }));
    await userEvent.type(canvas.getByLabelText("__client cookie"), "client-token-sample");
    await userEvent.type(canvas.getByLabelText("Session id"), "sess-sample-1");
    await userEvent.type(canvas.getByLabelText("User id"), "user-sample-1");
    await userEvent.click(canvas.getByRole("button", { name: "Import cookies" }));
    await expect(await canvas.findByText("Cookies imported. Connection uc-cookie-02 saved.")).toBeVisible();
  },
};

export const SignInError = {
  parameters: {
    storyFixture: {
      scenario: "default",
      pathname: "/dashboard/providers/uc",
      routes: {
        ...makeUcBaseRoutes(),
        "POST /api/providers/uc/signin/start": {
          status: 429,
          body: { error: "Too many sign-in attempts" },
        },
      },
    },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole("heading", { name: "UC (uncensored.com) consumer sign-in" })).toBeVisible();
    await userEvent.click(canvas.getByRole("checkbox", { name: /I consent to sign in/i }));
    await userEvent.type(canvas.getByLabelText("Email"), "uc-operator@example.test");
    await userEvent.click(canvas.getByRole("button", { name: "Send sign-in code" }));
    await expect(await canvas.findByRole("status")).toHaveTextContent("Too many sign-in attempts");
  },
};
