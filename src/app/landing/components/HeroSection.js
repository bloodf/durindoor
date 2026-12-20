import { DashboardLink, LINK, REPO } from "./Brand";
import FlowAnimation from "./FlowAnimation";

export default function HeroSection() {
  return (
    <section className="grid items-center gap-6 py-7 sm:py-10 lg:grid-cols-2 lg:gap-12">
      <div>
        <h1 className="text-3xl font-semibold leading-tight tracking-tight sm:text-4xl lg:text-[42px]">
          Your AI providers.<br />
          <span className="text-dd-accent">One self-hosted gateway.</span>
        </h1>
        <p className="mt-3 max-w-lg text-[15px] leading-6 text-dd-muted">
          Connect Claude Code, Codex and other clients to subscriptions, API keys and local models through DurinDoor.
        </p>
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-1">
          <DashboardLink />
          <a href={REPO} target="_blank" rel="noopener noreferrer" className={LINK}>
            View on GitHub
            <span aria-hidden="true" className="material-symbols-outlined text-[16px]">open_in_new</span>
          </a>
        </div>
      </div>
      <FlowAnimation />
    </section>
  );
}
