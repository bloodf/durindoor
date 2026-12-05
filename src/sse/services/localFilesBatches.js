// App adapter for the core Files + Batches service.
//
// open-sse/services/localFilesBatches.js does not know where the app keeps its
// data. This adapter binds the app's data-dir resolver as the core's synchronous
// `getDataDir` callback, keeping the same export API for routes. The callback is
// passed by reference and evaluated by core on each storage access (including
// the deferred batch runner), so DATA_DIR changes apply without re-importing.
// An explicit `filesRoot` (or a caller-supplied `getDataDir`) still wins.
import { getDataDir as appGetDataDir } from "@/lib/dataDir.js";
import * as core from "open-sse/services/localFilesBatches.js";

const withStorage = (options = {}) => ({ ...options, getDataDir: options.getDataDir ?? appGetDataDir });

export const maxBatchBytes = core.maxBatchBytes;
export const validateOpenAIJsonl = core.validateOpenAIJsonl;
export const validateAnthropicRequests = core.validateAnthropicRequests;

export const uploadFile = (input, options) => core.uploadFile(input, withStorage(options));
export const getFile = (id, options) => core.getFile(id, withStorage(options));
export const getFileContent = (id, options) => core.getFileContent(id, withStorage(options));
export const listFiles = (options) => core.listFiles(withStorage(options));
export const deleteFile = (id, options) => core.deleteFile(id, withStorage(options));

export const createOpenAIBatch = (input, options) => core.createOpenAIBatch(input, withStorage(options));
export const createAnthropicBatch = (input, options) => core.createAnthropicBatch(input, withStorage(options));
export const getBatch = (id, options) => core.getBatch(id, withStorage(options));
export const listBatches = (options) => core.listBatches(withStorage(options));
export const cancelBatch = (id, options) => core.cancelBatch(id, withStorage(options));
export const getBatchOutputText = (id, which, options) => core.getBatchOutputText(id, which, withStorage(options));
export const getAnthropicResultsJsonl = (id, options) => core.getAnthropicResultsJsonl(id, withStorage(options));

export const _waitForBatch = core._waitForBatch;
export const _resetBatches = core._resetBatches;
export const _batchRows = core._batchRows;
