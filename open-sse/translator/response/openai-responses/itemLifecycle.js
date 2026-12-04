/**
 * Own reasoning and message item transitions, shared output-index allocation and retained text
 * accounting. Emission stays synchronous in caller order.
 */
import { ROLE, RESPONSES_ITEM } from "../../schema/index.js";
import { chargeRetained, releaseRetained, retainedSize } from "../../../utils/streamRetainedBudget.js";

export function startReasoning(state, emit, idx) {
  if (!state.reasoningId) {
    const outputIndex = state.nextOutputIndex++;
    state.reasoningId = state.reasoningReopened ? `rs_${state.responseId}_${idx}_${outputIndex}` : `rs_${state.responseId}_${idx}`;
    state.reasoningIndex = outputIndex;

    emit("response.output_item.added", {
      type: "response.output_item.added",
      output_index: outputIndex,
      item: { id: state.reasoningId, type: RESPONSES_ITEM.REASONING, summary: [], status: "in_progress" }
    });

    emit("response.reasoning_summary_part.added", {
      type: "response.reasoning_summary_part.added",
      item_id: state.reasoningId,
      output_index: outputIndex,
      summary_index: 0,
      part: { type: RESPONSES_ITEM.SUMMARY_TEXT, text: "" }
    });
    state.reasoningPartAdded = true;
  }
}

export function reopenReasoning(state, emit) {
  for (const idx of Object.keys(state.msgItemAdded)) retireMessage(state, emit, idx);
  state.reasoningReopened = true;
  state.reasoningId = "";
  state.reasoningBuf = "";
  state.reasoningDone = false;
  state.reasoningPartAdded = false;
  // The closed item already carried its own encrypted content.
  releaseRetained(state, retainedSize(state.reasoningEncryptedContent));
  delete state.reasoningEncryptedContent;
}

// Close a message item and free its choice slot, so later content opens a new one.
function retireMessage(state, emit, idx) {
  closeMessage(state, emit, idx);
  for (const slots of [state.msgItemAdded, state.msgContentAdded, state.msgItemDone, state.msgTextBuf, state.msgOutputIndexes]) {
    delete slots[idx];
  }
  (state.msgReopened ||= new Set()).add(String(idx));
}

// The first message of a choice keeps the plain id; later ones add their output index.
function messageItemId(state, idx) {
  const base = `msg_${state.responseId}_${idx}`;
  return state.msgReopened?.has(String(idx)) ? `${base}_${state.msgOutputIndexes[idx]}` : base;
}

function messagePart(kind, value) {
  return kind === RESPONSES_ITEM.REFUSAL ?
  { type: RESPONSES_ITEM.REFUSAL, refusal: value } :
  { type: RESPONSES_ITEM.OUTPUT_TEXT, annotations: [], logprobs: [], text: value };
}

export function emitReasoningDelta(state, emit, text) {
  if (!text) return;
  chargeRetained(state, text.length);
  state.reasoningBuf += text;
  emit("response.reasoning_summary_text.delta", {
    type: "response.reasoning_summary_text.delta",
    item_id: state.reasoningId,
    output_index: state.reasoningIndex,
    summary_index: 0,
    delta: text
  });
}

export function closeReasoning(state, emit) {
  if (state.reasoningId && !state.reasoningDone) {
    state.reasoningDone = true;

    emit("response.reasoning_summary_text.done", {
      type: "response.reasoning_summary_text.done",
      item_id: state.reasoningId,
      output_index: state.reasoningIndex,
      summary_index: 0,
      text: state.reasoningBuf
    });

    emit("response.reasoning_summary_part.done", {
      type: "response.reasoning_summary_part.done",
      item_id: state.reasoningId,
      output_index: state.reasoningIndex,
      summary_index: 0,
      part: { type: RESPONSES_ITEM.SUMMARY_TEXT, text: state.reasoningBuf }
    });

    const item = { id: state.reasoningId, type: RESPONSES_ITEM.REASONING, summary: [{ type: RESPONSES_ITEM.SUMMARY_TEXT, text: state.reasoningBuf }], status: "completed" };
    if (state.reasoningEncryptedContent) item.encrypted_content = state.reasoningEncryptedContent;
    emit("response.output_item.done", { type: "response.output_item.done", output_index: state.reasoningIndex, item });
  }
}

export function emitMessageContent(state, emit, idx, content, kind) {
  state.msgKinds ||= {};
  // Text and refusal are separate message items.
  if (state.msgItemAdded[idx] && state.msgKinds[idx] !== kind) retireMessage(state, emit, idx);

  if (!state.msgItemAdded[idx]) {
    const outputIndex = state.nextOutputIndex++;
    state.msgItemAdded[idx] = true;
    state.msgKinds[idx] = kind;
    state.msgOutputIndexes[idx] = outputIndex;

    emit("response.output_item.added", {
      type: "response.output_item.added",
      output_index: outputIndex,
      item: { id: messageItemId(state, idx), type: RESPONSES_ITEM.MESSAGE, content: [], role: ROLE.ASSISTANT, status: "in_progress" }
    });
  }

  const outputIndex = state.msgOutputIndexes[idx];
  const itemId = messageItemId(state, idx);

  if (!state.msgContentAdded[idx]) {
    state.msgContentAdded[idx] = true;

    emit("response.content_part.added", {
      type: "response.content_part.added",
      item_id: itemId,
      output_index: outputIndex,
      content_index: 0,
      part: messagePart(kind, "")
    });
  }

  const isRefusal = kind === RESPONSES_ITEM.REFUSAL;
  const deltaEvent = isRefusal ? "response.refusal.delta" : "response.output_text.delta";
  emit(deltaEvent, {
    type: deltaEvent,
    item_id: itemId,
    output_index: outputIndex,
    content_index: 0,
    delta: content,
    ...(!isRefusal && { logprobs: [] })
  });

  chargeRetained(state, retainedSize(content));
  if (!state.msgTextBuf[idx]) state.msgTextBuf[idx] = "";
  state.msgTextBuf[idx] += content;
}

export function closeMessage(state, emit, idx) {
  if (state.msgItemAdded[idx] && !state.msgItemDone[idx]) {
    state.msgItemDone[idx] = true;
    const fullText = state.msgTextBuf[idx] || "";
    const msgId = messageItemId(state, idx);
    const outputIndex = state.msgOutputIndexes[idx];
    const kind = state.msgKinds?.[idx];
    const isRefusal = kind === RESPONSES_ITEM.REFUSAL;
    const doneEvent = isRefusal ? "response.refusal.done" : "response.output_text.done";

    emit(doneEvent, {
      type: doneEvent,
      item_id: msgId,
      output_index: outputIndex,
      content_index: 0,
      ...(isRefusal ? { refusal: fullText } : { text: fullText, logprobs: [] })
    });

    emit("response.content_part.done", {
      type: "response.content_part.done",
      item_id: msgId,
      output_index: outputIndex,
      content_index: 0,
      part: messagePart(kind, fullText)
    });

    emit("response.output_item.done", {
      type: "response.output_item.done",
      output_index: outputIndex,
      item: {
        id: msgId,
        type: RESPONSES_ITEM.MESSAGE,
        content: [messagePart(kind, fullText)],
        role: ROLE.ASSISTANT,
        status: "completed"
      }
    });
  }
}
