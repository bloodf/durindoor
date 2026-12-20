import { isString } from "@/shared/utils/typeChecks.js";

// A waterfall click has already requested the details. Only the chronological
// list folds individual payloads, keeping the summary readable at a glance.
export default function EventRow({ event, foldPayload = false }) {
  const payload = event.payload != null ? (
    <pre tabIndex={0} aria-label={`Timeline event #${event.seq} details`}
      className="mt-1.5 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-dd bg-dd-surface-2 p-2.5 text-xs text-dd-text" role="region">
      {isString(event.payload) ? event.payload : JSON.stringify(event.payload, null, 2)}
    </pre>
  ) : null;
  return (
    <div className="min-w-0 py-1">
      <div className="flex flex-wrap items-center gap-2 text-xs text-dd-muted">
        <span className="font-mono dd-tnum">#{event.seq}</span>
        <span>{event.type}</span>
        <span>{event.direction}</span>
        {event.summary ? <span className="min-w-0 break-words text-dd-text">{event.summary}</span> : null}
      </div>
      {foldPayload && payload ? (
        <details>
          <summary className="w-fit cursor-pointer py-1 text-xs font-medium text-dd-accent">View payload</summary>
          {payload}
        </details>
      ) : payload}
    </div>
  );
}
