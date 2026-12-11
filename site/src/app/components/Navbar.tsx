import { useEffect, useState } from "react";
import { Check, ChevronRight, Menu, Terminal, X } from "lucide-react";

const INSTALL = "npx @narrowband/proxy wrap ~/.cursor/mcp.json";
const LINKS = [
  { label: "Home", href: "#top", current: true },
  { label: "How it works", href: "#story" },
  { label: "Install", href: "#install" },
  { label: "Pricing", href: "#pricing" },
];

export default function Navbar() {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(INSTALL);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {}
  }

  return (
    <div className="flex justify-center px-3 pt-4 sm:px-4 sm:pt-6">
      <nav
        aria-label="Main"
        className="relative flex w-full max-w-[760px] items-center rounded-full border border-neutral-200 bg-white py-2 pl-3 pr-2 shadow-sm"
      >
        <a href="#top" className="flex shrink-0 items-center gap-2 text-neutral-900">
          <img src="/favicon.svg" alt="" width={28} height={28} className="h-7 w-7 rounded-lg" />
          <span className="text-[15px] font-semibold tracking-tight">Narrowband</span>
        </a>

        <ul className="ml-8 hidden items-center gap-6 text-[14px] md:flex">
          {LINKS.map((l) => (
            <li key={l.label}>
              <a href={l.href} className="inline-flex items-center gap-1.5 text-neutral-700 transition-colors hover:text-black">
                {l.current && <span className="h-1.5 w-1.5 rounded-full bg-black" aria-hidden="true" />}
                {l.label}
              </a>
            </li>
          ))}
        </ul>

        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <button
            type="button"
            onClick={copy}
            aria-label={copied ? "Copied" : "Copy install command"}
            className="hidden h-10 w-10 items-center justify-center rounded-full text-neutral-700 transition-colors hover:bg-neutral-100 md:flex"
          >
            {copied ? <Check className="h-4 w-4" /> : <Terminal className="h-4 w-4" />}
          </button>
          <a
            href="#install"
            className="inline-flex items-center gap-2 rounded-full bg-[#ef4d23] py-1.5 pl-4 pr-1.5 text-[14px] font-medium !text-white transition-transform active:scale-[0.98] sm:pl-5"
          >
            <span className="hidden sm:inline">Install the proxy</span>
            <span className="sm:hidden">Install</span>
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/20">
              <ChevronRight className="h-3.5 w-3.5" />
            </span>
          </a>
          <button
            type="button"
            className="flex h-10 w-10 items-center justify-center rounded-full text-neutral-900 transition-colors hover:bg-neutral-100 md:hidden"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="mobile-menu"
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {open && (
          <div id="mobile-menu" className="absolute left-2 right-2 top-full z-20 mt-2 rounded-2xl border border-neutral-200 bg-white p-3 shadow-lg md:hidden">
            <ul className="flex flex-col">
              {LINKS.map((l) => (
                <li key={l.label}>
                  <a href={l.href} onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-lg px-3 py-3 text-[15px] text-neutral-800 hover:bg-neutral-100">
                    {l.current && <span className="h-1.5 w-1.5 rounded-full bg-black" aria-hidden="true" />}
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </nav>
    </div>
  );
}
