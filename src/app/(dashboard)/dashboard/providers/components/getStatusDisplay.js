import { Badge } from "@/shared/components";

export default function getStatusDisplay(connected, error, errorCode, total = 0) {
  const parts = [];
  if (connected > 0) {
    parts.push(
      <Badge key="connected" variant="success" size="sm" dot>
        {connected} Connected
      </Badge>
    );
  }
  if (error > 0) {
    const errText = errorCode ?
    `${error} Error (${errorCode})` :
    `${error} Error`;
    parts.push(
      <Badge key="error" variant="error" size="sm" dot>
        {errText}
      </Badge>
    );
  }
  if (parts.length === 0) {
    return <span className="text-dd-muted">{total ? `${total} configured · Untested` : "No connections"}</span>;
  }
  return parts;
}
