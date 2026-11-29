// @vitest-environment happy-dom
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { parse } from "@babel/parser";
import traverseModule from "@babel/traverse";
import React, { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

// Exercise the actual JSX key expressions, with closed probes in place of networked children.
const source = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../src/app/(dashboard)/dashboard/providers/[id]/sections/ProviderDetailSections.jsx"), "utf8");
const keys = {};
(traverseModule.default || traverseModule)(parse(source, { sourceType: "module", plugins: ["jsx"] }), {
  JSXOpeningElement(ref) {
    const name = ref.node.name.name;
    if (!["ModelAutoSyncPanel", "VisibleModelsModal"].includes(name)) return;
    keys[name] = ref.node.attributes.find((attr) => attr.name?.name === "key").value.expression;
  },
});
function keyFor(name, identity) {
  const expression = keys[name];
  expect(expression.type).toBe("TemplateLiteral");
  expect(expression.expressions.map((value) => value.name)).toEqual([name === "ModelAutoSyncPanel" ? "providerId" : "providerStorageAlias"]);
  return expression.quasis[0].value.cooked + identity + expression.quasis[1].value.cooked;
}

it("keeps sibling keys unique for equal identities and remounts only when each identity changes", async () => {
  const mounts = { sync: 0, visible: 0 };
  const unmounts = { sync: 0, visible: 0 };
  function Probe({ kind }) {
    useEffect(() => { mounts[kind]++; return () => { unmounts[kind]++; }; }, [kind]);
    return React.createElement("span", null, kind);
  }
  const host = document.createElement("div");
  const root = createRoot(host);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  async function render(provider, alias) {
    const sync = keyFor("ModelAutoSyncPanel", provider);
    const visible = keyFor("VisibleModelsModal", alias);
    expect(sync).not.toBe(visible);
    await act(async () => root.render([
      React.createElement(Probe, { key: sync, kind: "sync" }),
      React.createElement(Probe, { key: visible, kind: "visible" }),
    ]));
  }
  try {
    await render("openai", "openai");
    await render("openai", "openai");
    expect(mounts).toEqual({ sync: 1, visible: 1 });
    await render("anthropic", "openai");
    expect(mounts).toEqual({ sync: 2, visible: 1 });
    expect(unmounts).toEqual({ sync: 1, visible: 0 });
    await render("anthropic", "anthropic");
    expect(mounts).toEqual({ sync: 2, visible: 2 });
    expect(unmounts).toEqual({ sync: 1, visible: 1 });
    expect(errors).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    errors.mockRestore();
    vi.unstubAllGlobals();
  }
});
