import "../translator/registerAll.js";
import { describe, expect, it } from "vitest";
import { initState, translateResponse } from "../../open-sse/translator/index.js";
import { FORMATS } from "../../open-sse/translator/formats.js";
import { OPENAI_FINISH } from "../../open-sse/translator/schema/index.js";
import { canonicalizeUsage } from "../../open-sse/utils/usageTracking.js";

function responsesUsage(usage) {
  const state = initState(FORMATS.OPENAI_RESPONSES);
  const events = translateResponse(FORMATS.OPENAI, FORMATS.OPENAI_RESPONSES, {
    id: "cache-alias-receipt",
    choices: [{ index: 0, delta: {}, finish_reason: OPENAI_FINISH.STOP }],
    usage,
  }, state);
  events.push(...translateResponse(FORMATS.OPENAI, FORMATS.OPENAI_RESPONSES, null, state));
  const completed = events.filter((event) => event.event === "response.completed");
  expect(completed).toHaveLength(1);
  return completed[0].data.response.usage;
}

const native = { input_tokens: 100, output_tokens: 5, cache_read_input_tokens: 20 };
const withCreation = {
  input_tokens: 150, output_tokens: 5, total_tokens: 155,
  cached_tokens: 20, cache_creation_input_tokens: 30,
  input_tokens_details: { cached_tokens: 20, cache_creation_tokens: 30 },
};
const withoutCreation = {
  input_tokens: 120, output_tokens: 5, total_tokens: 125, cached_tokens: 20,
  input_tokens_details: { cached_tokens: 20 },
};

describe("Responses exclusive cache alias consistency at the translator boundary", () => {
  for (const alias of ["cache_write_tokens", "cache_creation_tokens"]) {
    for (const canonical of [undefined, null]) {
      it(`${alias} survives with canonical ${canonical}`, () => {
        const receipt = { ...native, cache_creation_input_tokens: canonical, [alias]: 30 };
        expect(canonicalizeUsage(receipt)).toMatchObject({
          prompt_tokens: 150, completion_tokens: 5, total_tokens: 155,
          cached_tokens: 20, cache_creation_input_tokens: 30,
        });
        expect(responsesUsage(receipt)).toEqual(withCreation);
      });
    }
    for (const invalid of [-1, "30", 2.5, NaN, Infinity]) {
      it(`ignores invalid ${alias} ${invalid}`, () => {
        expect(responsesUsage({ ...native, [alias]: invalid })).toEqual(withoutCreation);
      });
    }
    it(`preserves canonical zero over ${alias}`, () => {
      expect(responsesUsage({ ...native, cache_creation_input_tokens: 0, [alias]: 30 }))
        .toEqual(withoutCreation);
    });
  }

  it("prefers write alias and falls back past an invalid write alias", () => {
    expect(responsesUsage({ ...native, cache_write_tokens: 30, cache_creation_tokens: 40 }))
      .toEqual(withCreation);
    expect(responsesUsage({ ...native, cache_write_tokens: -1, cache_creation_tokens: 30 }))
      .toEqual(withCreation);
  });

  it("preserves canonical positive creation and reasoning details", () => {
    expect(responsesUsage({ ...native, cache_creation_input_tokens: 30,
      cache_write_tokens: 40, cache_creation_tokens: 50,
      output_tokens_details: { reasoning_tokens: 2 }, reasoning_tokens: 4,
    })).toEqual({ ...withCreation, output_tokens_details: { reasoning_tokens: 2 } });
  });

  it("keeps already inclusive canonical input at 150 on a second projection", () => {
    expect(responsesUsage(withCreation)).toEqual(withCreation);
  });

  it("keeps the no-read null canonical receipt inclusive", () => {
    expect(responsesUsage({ input_tokens: 100, output_tokens: 5,
      cache_creation_input_tokens: null, cache_write_tokens: 30,
    })).toEqual({ input_tokens: 100, output_tokens: 5, total_tokens: 105,
      cache_creation_input_tokens: 30,
      input_tokens_details: { cached_tokens: 0, cache_creation_tokens: 30 },
    });
  });

  it("keeps a no-read canonical creation receipt exclusive", () => {
    expect(responsesUsage({ input_tokens: 100, output_tokens: 5, cache_creation_input_tokens: 30 }))
      .toEqual({ input_tokens: 130, output_tokens: 5, total_tokens: 135,
        cache_creation_input_tokens: 30,
        input_tokens_details: { cached_tokens: 0, cache_creation_tokens: 30 },
      });
  });
});
