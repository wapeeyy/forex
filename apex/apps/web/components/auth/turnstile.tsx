"use client";
import { useEffect, useRef } from "react";
import Script from "next/script";

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      reset: (id?: string) => void;
      remove: (id: string) => void;
    };
  }
}

export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

/**
 * Cloudflare Turnstile widget. Puts the token in a hidden `captchaToken` input; the server action hands it to
 * Supabase Auth, which verifies it with Cloudflare (Auth → Bot and Abuse Protection → Turnstile + secret key).
 * Renders nothing when NEXT_PUBLIC_TURNSTILE_SITE_KEY is not set (local dev / tests).
 * `resetKey` changes after every submit: tokens are single-use, so a failed submit needs a fresh one.
 */
export function Turnstile({ resetKey }: { resetKey?: unknown }) {
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const widget = useRef<string | null>(null);

  const mount = () => {
    if (!TURNSTILE_SITE_KEY || !box.current || !window.turnstile || widget.current) return;
    widget.current = window.turnstile.render(box.current, {
      sitekey: TURNSTILE_SITE_KEY,
      theme: "dark",
      action: "auth",
      callback: (t: string) => { if (input.current) input.current.value = t; },
      "expired-callback": () => { if (input.current) input.current.value = ""; },
      "error-callback": () => { if (input.current) input.current.value = ""; },
    });
  };

  useEffect(() => {
    mount();
    return () => { if (widget.current && window.turnstile) window.turnstile.remove(widget.current); widget.current = null; };
  }, []);

  useEffect(() => {
    if (widget.current && window.turnstile) { window.turnstile.reset(widget.current); if (input.current) input.current.value = ""; }
  }, [resetKey]);

  if (!TURNSTILE_SITE_KEY) return null;
  return (
    <>
      <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit" strategy="afterInteractive" onReady={mount} />
      <div ref={box} data-turnstile className="min-h-[65px]" />
      <input ref={input} type="hidden" name="captchaToken" defaultValue="" />
    </>
  );
}
