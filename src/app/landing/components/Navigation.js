"use client";

import { useRef, useState } from "react";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import { Brand, DashboardLink, DOCS, LINK, REPO } from "./Brand";

const LINKS = [
  ["Setup", "#setup"],
  ["How it works", "#how-it-works"],
  ["Features", "#features"],
  ["Docs", DOCS],
  ["GitHub", REPO],
];

export default function Navigation() {
  const [open, setOpen] = useState(false);
  const toggle = useRef(null);
  const close = () => setOpen(false);

  return (
    <nav
      aria-label="Main navigation"
      className="sticky top-0 z-50 border-b border-dd-border bg-dd-bg"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          close();
          toggle.current.focus();
        }
      }}
    >
      <div className="relative mx-auto flex max-w-6xl items-center justify-between gap-1 px-3 py-2 sm:px-6">
        <a href="#top" onClick={close} className="flex min-h-11 items-center gap-2 rounded-dd text-lg font-semibold tracking-tight focus-visible:shadow-dd-focus" aria-label="DurinDoor home">
          <Brand />
          <span className="text-base md:text-lg">DurinDoor</span>
        </a>
        <div className="ms-auto flex items-center gap-1 md:order-last md:ms-0">
          <div className="hidden md:flex">
            <DashboardLink />
          </div>
          <IconButton
            ref={toggle}
            icon={open ? "close" : "menu"}
            label={open ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={open}
            aria-controls="landing-links"
            className="min-h-11 min-w-11 md:hidden"
            onClick={() => setOpen(!open)}
          />
        </div>
        <div id="landing-links" className={`${open ? "flex" : "hidden"} absolute inset-x-0 top-full max-h-[70dvh] flex-col overflow-y-auto border-b border-dd-border bg-dd-bg px-4 md:static md:flex md:flex-row md:gap-5 md:overflow-visible md:border-0 md:px-0`}>
          {LINKS.map(([label, href]) => (
            <a key={href} href={href} onClick={close} className={LINK}>
              {label}
            </a>
          ))}
        </div>
      </div>
    </nav>
  );
}
