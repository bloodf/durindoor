import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Legacy from "../../src/shared/components/Input.js";
import Input from "../../src/shared/ui/components/Input.jsx";
import Field from "../../src/shared/ui/components/Field.jsx";

for (const [name, Component] of [["legacy", Legacy], ["UI", Input]]) {
  describe(name, () => {
    it("preserves labelled error and caller attributes", () => {
      const html = renderToStaticMarkup(React.createElement(Component, {
        id: "email", label: "Email", error: "Invalid", hint: "Hidden hint",
        required: true, disabled: true, name: "email", type: "email",
        "aria-describedby": "caller", "data-probe": "kept", icon: "mail",
      }));
      for (const literal of ['for="email"', 'id="email"', 'type="email"',
        'required=""', 'disabled=""', 'name="email"', 'data-probe="kept"',
        'aria-invalid="true"', 'aria-describedby="email-error caller"',
        'id="email-error" role="alert"', '>Invalid</p>', '>mail</span>']) {
        expect(html).toContain(literal);
      }
      expect(html).not.toContain("Hidden hint");
    });
    it("links hint and preserves explicit invalid state", () => {
      const html = renderToStaticMarkup(React.createElement(Component, {
        id: "key", hint: "Help", "aria-invalid": "grammar",
      }));
      expect(html).toContain('aria-describedby="key-hint"');
      expect(html).toContain('aria-invalid="grammar"');
      expect(html).toContain('id="key-hint" class="text-xs text-dd-subtle">Help</p>');
    });
  });
}
it("inherits an externally authored Field", () => {
  const html = renderToStaticMarkup(React.createElement(Field, {
    label: "Outer", error: "Bad", errorId: "outer-error",
  }, React.createElement(Input, { id: "outer" })));
  expect(html).toContain('aria-invalid="true"');
  expect(html).toContain('aria-describedby="outer-error"');
  expect(html).toContain('for="outer"');
});
