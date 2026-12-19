"use client";

import { useEffect, useRef, useState } from "react";
import { Brand } from "./Brand";
import ProviderLogo from "@/shared/ui/components/ProviderLogo.jsx";

const CLI_TOOLS = [{ id: "claude", name: "Claude Code" }, { id: "codex", name: "OpenAI Codex" }, { id: "cline", name: "Cline" }, { id: "cursor", name: "Cursor" }];
const PROVIDERS = [{ id: "openai", name: "OpenAI" }, { id: "anthropic", name: "Anthropic" }, { id: "gemini", name: "Gemini" }, { id: "copilot", name: "GitHub Copilot" }];

export default function FlowAnimation() {
  const figure = useRef(null);
  const [activeFlow, setActiveFlow] = useState(0);
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let inView = !globalThis.IntersectionObserver;
    let interval;
    const update = () => {
      clearInterval(interval);
      if (motion.matches || document.hidden || !inView) return;
      interval = setInterval(() => setActiveFlow((prev) => (prev + 1) % PROVIDERS.length), 2000);
    };
    // Resume the same route when the diagram or tab becomes visible again.
    const observer = inView ? null : new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting;
      update();
    });
    observer?.observe(figure.current);
    update();
    document.addEventListener("visibilitychange", update);
    motion.addEventListener("change", update);
    return () => {
      clearInterval(interval);
      observer?.disconnect();
      document.removeEventListener("visibilitychange", update);
      motion.removeEventListener("change", update);
    };
  }, []);

  return (
    <figure ref={figure} aria-label="Example routes through DurinDoor" className="grid grid-cols-2 items-center gap-x-2 rounded-dd-lg border border-dd-border bg-dd-surface p-3 sm:grid-cols-[auto_minmax(0,1fr)_auto_minmax(0,1fr)_auto] sm:gap-0 sm:p-5">
      {[CLI_TOOLS, PROVIDERS].map((items, side) => (
        <ul key={side} aria-label={side ? "Providers" : "Clients"} className={side ? "col-start-2 row-start-2 sm:col-start-5 sm:row-start-1" : "col-start-1 row-start-2 sm:row-start-1"}>
          {items.map((item, index) => (
            <li key={item.id} className="flex h-12 items-center">
              <span className={`flex w-full items-center gap-1.5 rounded-dd border px-1 py-2 text-xs sm:gap-2 sm:px-2 font-medium motion-safe:transition-colors ${side && activeFlow === index ? "border-dd-accent bg-dd-accent-soft text-dd-accent" : "border-dd-border bg-dd-bg"}`}>
                <ProviderLogo provider={item.id} size={18} />
                {item.name}
              </span>
            </li>
          ))}
        </ul>
      ))}
      {/* Four equal rows keep the curves aligned when either column changes width. */}
      {[false, true].map((outbound) => (
        <svg key={String(outbound)} aria-hidden="true" viewBox="0 0 100 192" preserveAspectRatio="none"
          className={`row-start-1 hidden h-48 min-w-0 w-full sm:block ${outbound ? "col-start-4 ltr:-scale-x-100" : "col-start-2 rtl:-scale-x-100"}`}>
          {[24, 72, 120, 168].map((y, index) => (
            <path key={y} d={`M0 ${y} C50 ${y} 50 96 100 96`} fill="none" vectorEffect="non-scaling-stroke"
              stroke={outbound && activeFlow !== index ? "var(--dd-border)" : "var(--dd-accent)"}
              strokeDasharray={outbound ? "none" : "4 4"} strokeWidth="1.5" />
          ))}
        </svg>
      ))}
      <figcaption className="col-span-2 row-start-1 mb-2 flex items-center justify-between gap-1 text-xs font-semibold sm:col-span-1 sm:col-start-3 sm:mb-0 sm:flex-col sm:gap-1.5">
        <span className="text-dd-muted sm:hidden">Clients</span>
        <span aria-hidden="true" className="sm:hidden rtl:rotate-180">→</span>
        <span className="flex items-center gap-1 sm:flex-col sm:gap-1.5">
          <Brand className="size-5 sm:size-12" /> DurinDoor
        </span>
        <span aria-hidden="true" className="sm:hidden rtl:rotate-180">→</span>
        <span className="text-dd-muted sm:hidden">Providers</span>
      </figcaption>
    </figure>
  );
}
