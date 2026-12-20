"use client";
import { useEffect, useRef, useState } from "react";
import Button from "@/shared/ui/components/Button";
import Input from "@/shared/ui/components/Input";
import Modal from "@/shared/ui/components/Modal";
import ConfirmDialog from "@/shared/ui/components/ConfirmDialog";
import ContextWindowSelect from "./ContextWindowSelect";
import { parseContextWindow } from "@/lib/cliTools/codexContext";
import { isString } from "@/shared/utils/typeChecks";
import api from "@/shared/utils/api";

const PROFILES_URL = "/api/cli-tools/codex-profiles";
/** Every status, including 204/205, must carry valid JSON; parse failures reach the user unchanged. */
const STRICT_JSON = { strictJson: true, parseEmptyJson: true };

/**
 * Resolve a profile request, labelling HTTP rejections with the server's `error` or the fixed fallback.
 * Network, parse and abort failures pass through. A JSON `null` error body still fails on property access.
 */
async function profileJson(pending, fallback) {
  try {
    return await pending;
  } catch (failure) {
    if (failure.status === undefined) throw failure;
    throw Error(failure.body.error || fallback);
  }
}

// GET can include a manually created profile without a model. POST must return
// a usable model for the requested name before we acknowledge the write.
function validSummary(row) {
  if (!isString(row?.name) || !/^[a-z0-9_-]{1,64}$/.test(row.name) || row.name === "config" ||
      !isString(row.model) || !isString(row.command) || !row.command.trim()) return false;
  parseContextWindow(row.contextWindow);
  return true;
}

function validateDraft(draft, profiles) {
  const name = draft.name.toLowerCase();
  if (!/^[a-z0-9_-]{1,64}$/.test(name) || name === "config") {
    return "Use 1–64 letters, digits, dashes or underscores. The name config is reserved.";
  }
  // POST replaces existing profiles, including names differing only by case.
  if (draft.isNew && profiles.some(row => row.name === name)) {
    return "This profile already exists. Edit it or choose another name.";
  }
  if (!draft.model.trim() || draft.model.length > 256) return "Enter a model ID of up to 256 characters.";
  try { parseContextWindow(draft.contextWindow); }
  catch (failure) { return failure.message; }
  return "";
}

export default function CodexProfileControls() {
  const [profiles, setProfiles] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [draft, setDraft] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [pending, setPending] = useState(false);
  const [reload, setReload] = useState(0);
  const busy = useRef(false);
  const alive = useRef(false);
  const revision = useRef(0);
  const listHeading = useRef(null);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const version = ++revision.current;
    (async () => {
      try {
        const data = await profileJson(api.get(PROFILES_URL, {...STRICT_JSON,defaultHeaders:false,signal:controller.signal}), "Could not load profiles. Retry.");
        // Only an explicit empty array establishes that Add cannot overwrite an unseen profile.
        const rows = data.profiles;
        if (!Array.isArray(rows) || !rows.every(validSummary) ||
            new Set(rows.map(row => row.name)).size !== rows.length || data.error || data.success === false) {
          throw Error("Could not load profiles. Retry.");
        }
        if (alive.current && version === revision.current) setProfiles(rows);
      } catch (failure) {
        if (alive.current && version === revision.current && !controller.signal.aborted) setError(failure.message || "Could not load profiles. Retry.");
      } finally { if (alive.current && version === revision.current) setLoading(false); }
    })();
    return () => controller.abort();
  }, [reload]);

  const mutate = async (method, body) => {
    if (busy.current) return;
    busy.current = true; setPending(true); setError(""); setNotice("");
    const version = ++revision.current;
    try {
      // del() takes no data argument, so DELETE passes its body as a request option.
      const request = method === "DELETE" ? api.del(PROFILES_URL, {...STRICT_JSON,body:JSON.stringify(body)}) : api.post(PROFILES_URL, body, STRICT_JSON);
      const data = await profileJson(request, "Could not save profile. Retry.");
      if (!alive.current || version !== revision.current) return;
      if (data?.error || data?.success === false ||
          (method === "POST" && (!validSummary(data?.profile) ||
            data.profile.name !== body.name.toLowerCase() || !data.profile.model.trim()))) {
        throw Error("Could not save profile. Retry.");
      }
      setProfiles(rows => method === "DELETE" ? rows.filter(row => row.name !== body.name) : [...rows.filter(row => row.name !== data.profile.name), data.profile].sort((a,b)=>a.name.localeCompare(b.name)));
      setDraft(null); setDeleting(null);
      setNotice(`${method === "DELETE" ? "Profile deleted." : "Profile saved."} Restart or reopen Codex manually to use the change.`);
      listHeading.current?.focus();
    } catch (failure) { if (alive.current && version === revision.current) setError(failure.message); }
    finally { busy.current = false; if (alive.current && version === revision.current) setPending(false); }
  };
  const closeDialog = () => {
    if (busy.current) return;
    setError("");
    setDraft(null);
    setDeleting(null);
  };
  const saveDraft = event => {
    event.preventDefault();
    const validation = validateDraft(draft, profiles);
    if (validation) return setError(validation);
    mutate("POST", { name: draft.name, model: draft.model, contextWindow: draft.contextWindow || null });
  };
  const alert = error && <p role="alert" className="text-dd-danger">{error}</p>;
  return <section aria-label="Codex profiles" className="flex flex-col gap-3 min-w-0">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 ref={listHeading} tabIndex={-1} className="text-sm font-semibold text-dd-text">Codex profiles</h4>
      <Button size="sm" variant="secondary" disabled={!profiles || pending}
        onClick={() => { setNotice(""); setDraft({ name: "", model: "", contextWindow: "", isNew: true }); }}>
        Add profile
      </Button>
    </div>
    {loading && <p role="status">Loading profiles…</p>}
    {!profiles && error && <div className="flex flex-wrap items-center gap-2">
      {alert}
      <Button size="sm" onClick={() => { setLoading(true); setError(""); setReload(value => value + 1); }}>Retry profiles</Button>
    </div>}
    {notice && <p role="status" className="text-dd-success">{notice}</p>}
    {profiles?.length === 0 && <p className="text-dd-muted text-sm">No profiles yet. Add a profile to choose a model and context window.</p>}
    <ul className="flex flex-col gap-2">
      {profiles?.map(profile => <li key={profile.name} className="min-w-0 flex flex-wrap items-center gap-2 rounded-dd border border-dd-border p-2">
        <div className="min-w-0 flex-1 basis-40 [overflow-wrap:anywhere]">
          <p>{profile.name}</p>
          <p className="text-xs text-dd-muted">{profile.model}</p>
          <code className="text-xs">{profile.command}</code>
          <p className="text-xs">{profile.contextWindow ?? "Model default"}</p>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          <Button size="sm" variant="secondary" disabled={pending} aria-label={`Edit profile ${profile.name}`}
            onClick={() => { setNotice(""); setDraft({ ...profile, isNew: false }); }}>Edit</Button>
          <Button size="sm" variant="ghost" disabled={pending} aria-label={`Delete profile ${profile.name}`}
            onClick={() => { setNotice(""); setDeleting(profile.name); }}>Delete</Button>
        </div>
      </li>)}
    </ul>
    <Modal open={!!draft} title={draft?.isNew ? "Add Codex profile" : "Edit Codex profile"} pending={pending} onClose={closeDialog}>
      {draft && <form className="flex flex-col gap-3" onSubmit={saveDraft} onChange={() => setError("")}>
        {/* Escape `-` because HTML <input pattern> compiles with RegExp /v (unicodeSets), which rejects an unescaped hyphen in a character class. */}
        <Input label="Profile name" value={draft.name} required maxLength={64} pattern={"[a-zA-Z0-9_\\-]+"} disabled={pending || !draft.isNew} onChange={event=>setDraft({...draft,name:event.target.value})} />
        <Input label="Profile model" value={draft.model} required maxLength={256} disabled={pending} onChange={event=>setDraft({...draft,model:event.target.value})} />
        <ContextWindowSelect label="Profile context window" value={draft.contextWindow} disabled={pending} onChange={value=>setDraft({...draft,contextWindow:value})} />
        {alert}
        <Button type="submit" disabled={pending} loading={pending}>Save profile</Button>
      </form>}
    </Modal>
    <ConfirmDialog open={deleting !== null} title="Delete Codex profile?" message={<>Delete {deleting}? Other profiles and main settings remain available.{alert}</>} confirmLabel="Delete profile" pendingLabel="Deleting…" pending={pending} onCancel={closeDialog} onConfirm={()=>mutate("DELETE",{name:deleting})} />
  </section>;
}
