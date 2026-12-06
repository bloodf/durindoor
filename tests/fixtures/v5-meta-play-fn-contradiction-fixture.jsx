// Fixture for tests/unit/fix-v5-review-play-fn-index-tag.test.js.
// Deliberately NOT named *.stories.jsx so no Storybook glob or coverage walk
// picks it up. The meta declares play-fn while one export runs no play.
const meta = { title: "Fixture/MetaPlayFnContradiction", tags: ["play-fn"] };
export default meta;

export const WithoutPlay = { parameters: { layout: "fullscreen" } };
