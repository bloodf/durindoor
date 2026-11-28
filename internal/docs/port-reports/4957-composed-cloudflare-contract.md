# Cloudflare neuron composition (#4957)

The Cloudflare usage handler reports Workers AI neurons against a daily free allocation of 10,000. This is a reference allocation, not a spending cap. The dashboard parser preserves the handler's label, unit, fractional and over-allocation counts, percentage, and UTC reset. Missing or unavailable analytics produce no quota row rather than an invented zero.

The composed offline test exercises the actual usage dispatcher and parser with a mocked fixed-origin proxy fetch. The normalizer and its original tests and report come from the exact range `18928ce4594d957d791ca003b25c1b81ee78de45..91762f19b1a2bfa9d206f9944cda0d3aa776b6cb`; the backend dependency is `3d86e8d3a0a337dca67ee1fe11625d925059bf49`.

Transferred receipt, separate from this composition: Auth gate 3 PASS, hash `cfd617c13901bdfd0a6c58886bcd7cefea1e6dd93f630d9d40f71a90af6a681f`, setup 11562 ms, evidence 2127 ms (28 tests, 3 files), checks 56863 ms (16 related tests, 1 file, plus lint). Source Grok review remains pending. The composed head still needs its own joint gate and independent review.
