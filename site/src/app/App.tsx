import { useEffect, useRef } from "react";
import { ChevronRight } from "lucide-react";
import Navbar from "./components/Navbar";
import DashboardPreview from "./components/DashboardPreview";

const VIDEO = "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260424_064411_9e9d7f84-9277-41f4-ab10-59172d89e6be.mp4";
const POSTER = "https://images.unsplash.com/photo-1557683316-973673baf926?w=1600&q=60";
const legacyPlayback = { "webkit-playsinline": "true", "x5-playsinline": "true" } as Record<string, string>;

export default function App() {
  const video = useRef<HTMLVideoElement>(null);

  // Reduced motion: keep the poster, don't loop the video.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) video.current?.pause();
  }, []);

  return (
    <div id="top" className="min-h-screen w-full bg-[#ededed] p-3 text-neutral-900 sm:p-4" style={{ fontFamily: "Inter, system-ui, sans-serif" }}>
      <div className="relative h-[calc(100vh-24px)] w-full overflow-hidden rounded-2xl bg-[#d9d9d9] sm:h-[calc(100vh-32px)] sm:rounded-3xl">
        <video
          ref={video}
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
          src={VIDEO}
          poster={POSTER}
          autoPlay
          loop
          muted
          playsInline
          preload="auto"
          disableRemotePlayback
          aria-hidden="true"
          {...legacyPlayback}
        />
        <div className="absolute inset-0 bg-white/10" />

        <div className="relative z-10">
          <Navbar />

          <header className="flex flex-col items-center px-4 pb-8 pt-10 text-center sm:pb-12 sm:pt-16">
            <span className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-1.5 text-[13px] shadow-sm">
              <span className="h-2 w-2 rounded-full bg-[#ef4d23]" aria-hidden="true" />
              Narrowband · MCP proxy
            </span>

            <h1
              className="mt-5 max-w-4xl sm:mt-6"
              style={{ fontSize: "clamp(36px, 8vw, 72px)", lineHeight: 1.05, fontWeight: 500, letterSpacing: "-0.02em" }}
            >
              Stop paying tokens for{" "}
              <span style={{ fontFamily: "'Instrument Serif', serif", fontStyle: "italic", fontWeight: 400 }}>tools</span>
              <br />
              nobody called
            </h1>

            <p className="mt-4 px-2 text-neutral-700 sm:mt-6" style={{ fontSize: "clamp(13px, 3.5vw, 16px)" }}>
              A drop-in proxy that slims MCP tool schemas and caps oversized responses
            </p>

            <a
              href="#benchmark"
              className="mt-6 inline-flex items-center gap-3 rounded-full bg-[#0b0f1a] py-2 pl-6 pr-2 text-[14px] !text-white transition-transform active:scale-[0.98] sm:mt-8 sm:py-2.5 sm:pl-7"
            >
              See the benchmark
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white/15 sm:h-7 sm:w-7">
                <ChevronRight className="h-4 w-4" />
              </span>
            </a>
          </header>

          <DashboardPreview />
        </div>
      </div>
    </div>
  );
}
