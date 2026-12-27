import { useLayoutEffect, useState, type ReactNode } from "react";
import PrepalClouds from "@/components/prepal-clouds";
import "./prepal-entrance.css";

const entranceKey = "prepal-create-entrance";

export default function PrepalEntrance({ children }: { children: ReactNode }) {
  const [entering, setEntering] = useState(false);

  useLayoutEffect(() => {
    try {
      if (sessionStorage.getItem(entranceKey)) return;
      sessionStorage.setItem(entranceKey, "1");
    } catch {
      // Skip the one-time effect if the browser blocks session storage.
      return;
    }
    setEntering(window.matchMedia("(prefers-reduced-motion: no-preference)").matches);
  }, []);

  return (
    <div className="pointer-events-none relative isolate" aria-hidden="true">
      <div className={entering ? "prepal-pop" : undefined}>{children}</div>
      {entering && <PrepalClouds onComplete={() => setEntering(false)} />}
    </div>
  );
}
