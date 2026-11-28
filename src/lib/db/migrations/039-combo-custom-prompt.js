import { tableColumnNames } from "../helpers/tableColumns.js";

// Expand only: old binaries ignore this nullable column. No secrets are read or rewritten.
const migration = {
  version: 39,
  name: "combo-custom-prompt",
  up(db) {
    const columns = tableColumnNames(db, "combos");
    if (columns.size && !columns.has("customPrompt")) {
      db.exec(`ALTER TABLE "combos" ADD COLUMN "customPrompt" TEXT`);
    }
  },
};
export default migration;
