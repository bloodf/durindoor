"use client";

import { useState } from "react";
import { Card, CardContent } from "@/shared/ui/components/Card.jsx";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import Field from "@/shared/ui/components/Field.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import MotionIcon from "@/shared/ui/v5/motion/MotionIcon.jsx";
import { SKILLS, SKILLS_REPO_URL, getSkillRawUrl, getSkillBlobUrl } from "@/shared/constants/skills";
import { buildSkillInstruction, revealKeySecret, useSkillTargets } from "./useSkillTargets";

const NO_KEY = "__none__";

function CopyButton({ value, label = "Copy link" }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  const handleCopy = async () => {
    setFailed(false);
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setFailed(true);
      setCopied(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" variant="ghost" icon={copied ? "check" : "content_copy"} onClick={handleCopy} title={value} aria-label={copied ? "Copied" : label}>{copied ? "Copied" : label}</Button>
      <span role="status" className="sr-only">{copied ? "Copied to clipboard" : ""}</span>
      {failed ? <span role="alert" className="text-xs text-dd-danger">Copy unavailable. Check clipboard permissions and retry.</span> : null}
    </div>
  );
}

/**
 * Copies a ready-to-paste instruction: the skill URL plus the selected base URL
 * and, when a key is chosen, its secret.
 *
 * The secret is fetched at click time from `/api/keys/:id/reveal` and passed
 * straight to the clipboard. It is never held in component state, so it cannot
 * leak into a render, a devtools inspection, or a screenshot of this page.
 */
function CopyInstructionButton({ skillUrl, baseUrl, keyId, label = "Copy instruction" }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const [clipboardFailed, setClipboardFailed] = useState(false);

  const handleCopy = async () => {
    setFailed(false);
    setClipboardFailed(false);
    let apiKey = null;
    if (keyId && keyId !== NO_KEY) {
      apiKey = await revealKeySecret(keyId);
      if (!apiKey) {
        setFailed(true);
        return;
      }
    }
    const text = buildSkillInstruction({ skillUrl, baseUrl, apiKey });
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setClipboardFailed(true);
      setCopied(false);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" variant="primary" icon={copied ? "check" : "content_copy"} onClick={handleCopy} aria-label={copied ? "Copied" : label}>
        {copied ? "Copied" : label}
      </Button>
      <span role="status" className="sr-only">{copied ? "Copied to clipboard" : ""}</span>
      {failed ? <span role="alert" className="text-xs text-dd-danger">Could not read that key. Pick another.</span> : null}
      {clipboardFailed ? <span role="alert" className="text-xs text-dd-danger">Copy unavailable. Check clipboard permissions and retry.</span> : null}
    </div>
  );
}

function SkillRow({ skill, baseUrl, keyId }) {
  const url = getSkillRawUrl(skill.id);
  return (
    <article className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 py-2.5">
      <span className="text-dd-accent"><MotionIcon name={skill.icon} size={18} /></span>
      <div className="min-w-0 flex-1 basis-56">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[13px] font-semibold">
            <a href={getSkillBlobUrl(skill.id)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:text-dd-accent">
              {skill.name}<MotionIcon name="open_in_new" size={14} />
            </a>
          </h2>
          {skill.endpoint && <Badge tone="neutral">{skill.endpoint}</Badge>}
        </div>
        <p className="text-xs text-dd-muted">{skill.description}</p>
      </div>
      <div className="ms-auto flex flex-wrap items-center gap-1">
        <CopyButton value={url} />
        <CopyInstructionButton skillUrl={url} baseUrl={baseUrl} keyId={keyId} label="Copy for agent" />
      </div>
    </article>
  );
}

export default function SkillsPage() {
  const seed = getSkillRawUrl("durindoor");
  const { endpoints, keys, loading, keysFailed, retryKeys } = useSkillTargets();
  const [endpoint, setEndpoint] = useState("");
  const [keyId, setKeyId] = useState(NO_KEY);

  const baseUrl = endpoint || endpoints[0]?.value || "";
  const keyOptions = [
    { value: NO_KEY, label: "No key" },
    ...keys.map((key) => ({ value: key.id, label: `${key.name} — ${key.maskedKey}` })),
  ];

  return <div className="mx-auto w-full max-w-5xl min-w-0 space-y-3 text-dd-text"><PageHeader icon="psychology" title="Skills" subtitle="Choose where your agent connects, then copy an instruction." />
    <Card padding={false}>
      {/* The explicit mobile track can shrink below the closed selects’ intrinsic width. */}
      <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Endpoint">
          <Select options={endpoints} value={baseUrl} onChange={setEndpoint} className="font-mono" aria-label="Endpoint" disabled={loading} />
        </Field>
        <div className="min-w-0">
          <Field
            label="API key"
            error={keysFailed ? "Could not load API keys." : undefined}
            hint={!loading && !keysFailed && !keys.length ? "No active API keys." : undefined}
          >
            <Select options={keyOptions} value={keyId} onChange={setKeyId} className="font-mono" aria-label="API key" disabled={loading || keysFailed} />
          </Field>
          {keysFailed && (
            <Button size="sm" variant="ghost" onClick={retryKeys} aria-label="Retry loading API keys">Retry</Button>
          )}
        </div>
      </CardContent>
      <div className="border-t border-dd-border-subtle px-4 py-2">
        {keyId !== NO_KEY && <p className="mb-1 text-xs text-dd-warning">Copied instructions include your full API key. Paste only into a trusted agent.</p>}
        <div className="flex flex-wrap items-center justify-between gap-1">
          <a href={getSkillBlobUrl("durindoor")} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[13px] font-semibold hover:text-dd-accent">
            Start with DurinDoor <MotionIcon name="open_in_new" size={14} />
          </a>
          <div className="flex flex-wrap items-center gap-1">
            <CopyButton value={seed} />
            <CopyInstructionButton skillUrl={seed} baseUrl={baseUrl} keyId={keyId} />
          </div>
        </div>
        <Disclosure title="Preview instruction" summary={keyId === NO_KEY ? "No key" : "Key masked"}>
          <div className="flex flex-wrap">
            <code className="min-w-0 flex-1 basis-full whitespace-pre-wrap break-all text-xs sm:basis-0">
              {buildSkillInstruction({ skillUrl: seed, baseUrl, apiKey: keyId !== NO_KEY ? "sk-••••••••" : null })}
            </code>
          </div>
        </Disclosure>
      </div>
    </Card>
    <section className="divide-y divide-dd-border-subtle" aria-label="Available skills">
      {SKILLS.filter((skill) => !skill.isEntry).map((skill) => <SkillRow key={skill.id} skill={skill} baseUrl={baseUrl} keyId={keyId} />)}
    </section>
    <a href={`${SKILLS_REPO_URL}/tree/main/skills`} target="_blank" rel="noreferrer" className="inline-flex min-h-dd-control-sm items-center gap-1 text-[13px] text-dd-accent">
      <MotionIcon name="open_in_new" />View on GitHub
    </a>
  </div>;
}
