"use client";

import { useEffect } from "react";

// Underlines the "How it works" tab for the step currently in the middle of the screen.
export function StepTabs() {
  useEffect(() => {
    const links = [...document.querySelectorAll<HTMLAnchorElement>(".tabs a")];
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) links.forEach((l) => l.classList.toggle("on", l.getAttribute("href") === `#${e.target.id}`));
        }
      },
      { rootMargin: "-45% 0px -50% 0px" },
    );
    document.querySelectorAll(".step").forEach((s) => io.observe(s));
    return () => io.disconnect();
  }, []);
  return null;
}
