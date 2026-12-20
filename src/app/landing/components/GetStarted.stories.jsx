import React from "react";
import { expect, userEvent, within } from "storybook/test";
import GetStarted from "./GetStarted.js";

const meta = {
  title: "Production/Public/Landing/GetStarted",
  component: GetStarted,
};

export default meta;

export const Default = { render: () => <GetStarted /> };

export const CopyCommand = {
  render: () => <GetStarted />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByLabelText("Copy start command"));
    await expect(await canvas.findByLabelText("Start command copied")).toBeInTheDocument();
  },
};
