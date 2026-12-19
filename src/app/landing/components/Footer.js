import Link from "next/link";
import { Brand, DOCS, LINK, REPO } from "./Brand";

export default function Footer() {
  return (
    <footer className="border-t border-dd-border bg-dd-bg-alt">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-5 px-4 py-3 sm:px-6">
        <a href="#top" className={`${LINK} me-auto`}><Brand className="size-6" /> DurinDoor</a>
        <Link className={LINK} href="/dashboard">Dashboard</Link>
        <a className={LINK} href="#features">Features</a>
        <a className={LINK} href={DOCS}>Documentation</a>
        <a className={LINK} href={REPO}>GitHub</a>
        <a className={LINK} href={`${REPO}/blob/main/CHANGELOG.md`}>Changelog</a>
        <a className={LINK} href="https://www.npmjs.com/package/durindoor">npm</a>
        <a className={LINK} href={`${REPO}/blob/main/LICENSE`}>MIT License</a>
      </div>
    </footer>
  );
}
