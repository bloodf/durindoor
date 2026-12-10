"use client";
import { useEffect, useRef, useState } from "react";
import Button from "@/shared/ui/components/Button";
import Input from "@/shared/ui/components/Input";
import Modal from "@/shared/ui/components/Modal";
import ConfirmDialog from "@/shared/ui/components/ConfirmDialog";
import ContextWindowSelect from "./ContextWindowSelect";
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

export default function CodexProfileControls() {
  const [profiles, setProfiles] = useState([]);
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
    return () => { alive.current = false; revision.current++; };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const version = ++revision.current;
    setLoading(true); setError("");
    (async () => {
      try {
        const data = await profileJson(api.get(PROFILES_URL, {...STRICT_JSON,defaultHeaders:false,signal:controller.signal}), "Could not load profiles. Retry.");
        if (alive.current && version === revision.current) setProfiles(data.profiles || []);
      } catch (failure) {
        if (alive.current && version === revision.current && !controller.signal.aborted) setError(failure.message);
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
      setProfiles(rows => method === "DELETE" ? rows.filter(row => row.name !== body.name) : [...rows.filter(row => row.name !== data.profile.name), data.profile].sort((a,b)=>a.name.localeCompare(b.name)));
      setDraft(null); setDeleting(null);
      setNotice(`${method === "DELETE" ? "Profile deleted." : "Profile saved."} Restart or reopen Codex manually to use the change.`);
      listHeading.current?.focus();
    } catch (failure) { if (alive.current && version === revision.current) setError(failure.message); }
    finally { busy.current = false; if (alive.current && version === revision.current) setPending(false); }
  };
  return <section aria-label="Codex profiles" className="flex flex-col gap-3 min-w-0">
    <h4 ref={listHeading} tabIndex={-1} className="text-sm font-semibold text-dd-text">Codex profiles</h4>
    {loading && <p role="status">Loading profiles…</p>}
    {error && <div role="alert" className="text-dd-danger"><p>{error}</p>{!draft && !deleting && <Button onClick={()=>setReload(value=>value+1)}>Retry profiles</Button>}</div>}
    {notice && <p role="status" className="text-dd-success">{notice}</p>}
    {!loading && !error && profiles.length === 0 && <p className="text-dd-muted text-sm">No profiles yet. Add a profile to choose a model and context window.</p>}
    <Button disabled={loading || pending} onClick={()=>{setError("");setDraft({name:"",model:"",contextWindow:"",isNew:true});}}>Add profile</Button>
    <ul className="flex flex-col gap-2">
      {profiles.map(profile=><li key={profile.name} className="min-w-0 flex flex-wrap items-center gap-2 rounded-dd border border-dd-border p-2">
        <div className="min-w-0 flex-1 break-words"><p>{profile.name}</p><p className="text-xs text-dd-muted break-all">{profile.model}</p><code className="text-xs">{profile.command}</code><p className="text-xs">{profile.contextWindow ?? "Model default"}</p></div>
        <Button disabled={pending || loading} aria-label={`Edit profile ${profile.name}`} onClick={()=>{setError("");setDraft({...profile,isNew:false});}}>Edit</Button>
        <Button disabled={pending || loading} aria-label={`Delete profile ${profile.name}`} onClick={()=>{setError("");setDeleting(profile.name);}}>Delete</Button>
      </li>)}
    </ul>
    <Modal open={!!draft} title={draft?.isNew ? "Add Codex profile" : "Edit Codex profile"} pending={pending} onClose={()=>{if(!busy.current)setDraft(null);}}>
      {draft && <form className="flex flex-col gap-3" onSubmit={event=>{event.preventDefault();mutate("POST",{name:draft.name,model:draft.model,contextWindow:draft.contextWindow || null});}}>
        {/* Escape `-` because HTML <input pattern> compiles with RegExp /v (unicodeSets), which rejects an unescaped hyphen in a character class. */}
        <Input label="Profile name" value={draft.name} required maxLength={64} pattern={"[a-zA-Z0-9_\\-]+"} disabled={pending || !draft.isNew} onChange={event=>setDraft({...draft,name:event.target.value})} />
        <Input label="Profile model" value={draft.model} required maxLength={256} disabled={pending} onChange={event=>setDraft({...draft,model:event.target.value})} />
        <ContextWindowSelect label="Profile context window" value={draft.contextWindow} disabled={pending} onChange={value=>setDraft({...draft,contextWindow:value})} />
        {error && <p role="alert" className="text-dd-danger">{error}</p>}
        <Button type="submit" disabled={pending} loading={pending}>Save profile</Button>
      </form>}
    </Modal>
    <ConfirmDialog open={deleting !== null} title="Delete Codex profile?" message={`Delete ${deleting || ""}? Other profiles and main settings remain available.`} confirmLabel="Delete profile" pendingLabel="Deleting…" pending={pending} onCancel={()=>{if(!busy.current)setDeleting(null);}} onConfirm={()=>mutate("DELETE",{name:deleting})} />
  </section>;
}
