import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import AskPipIcon from "@/components/ui/ask-pip-icon";
import { getTextareaWordPosition } from "@/lib/textarea-caret";

const cursorMedia = "(min-width: 640px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)";
const mascotSizeClass = "size-16 sm:size-[5.5rem]";
const eyeCenterY = (106 - 39) / 184;
const idleDelayMs = 4000;
const typingPauseMs = 1000;
const restingFace = { gazeX: 0, gazeY: 0, browX: 0, browY: 0, smile: 0, idleProgress: 0 };
const idleFace = { ...restingFace, idleProgress: 1 };

function mouthPath(smile: number, idleProgress: number) {
  const left = 112 - 6 * smile - idleProgress;
  const right = 150 + 6 * smile - 5 * idleProgress;
  const leftY = 136 - 3 * smile - 3 * idleProgress;
  const rightY = 131 + 2 * smile + 2 * idleProgress;
  const curveY = 143 + 10 * smile + 3 * idleProgress;
  return `M ${left} ${leftY} Q 128 ${curveY} ${right} ${rightY}`;
}

const idleMouth = mouthPath(idleFace.smile, idleFace.idleProgress);

function easeOut(current: number, target: number, elapsed: number, responseTime: number) {
  const remaining = (current - target) * Math.exp(-elapsed / responseTime);
  return Math.abs(remaining) < 0.01 ? target : target + remaining;
}

function subscribeToCursorMedia(onChange: () => void) {
  const media = window.matchMedia(cursorMedia);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

export default function PrepalGreetingMascot({ inputRef }: { inputRef: RefObject<HTMLTextAreaElement> }) {
  const tracksCursor = useSyncExternalStore(
    subscribeToCursorMedia,
    () => window.matchMedia(cursorMedia).matches,
    () => false,
  );

  return tracksCursor
    ? <CursorTrackingMascot inputRef={inputRef} />
    : <AskPipIcon size={88} variant="blink" className={mascotSizeClass} aria-hidden="true" />;
}

function CursorTrackingMascot({ inputRef }: { inputRef: RefObject<HTMLTextAreaElement> }) {
  const [mascotMode, setMascotMode] = useState<"tracking" | "idle-loading" | "idle">("idle-loading");
  const mascotRef = useRef<SVGSVGElement>(null);
  const gazeRef = useRef<SVGGElement>(null);
  const browsRef = useRef<SVGGElement>(null);
  const mouthRef = useRef<SVGPathElement>(null);

  useEffect(() => {
    const mascot = mascotRef.current;
    const gaze = gazeRef.current;
    const brows = browsRef.current;
    const mouth = mouthRef.current;
    const input = inputRef.current;
    if (!mascot || !gaze || !brows || !mouth || !input) return;

    const eyes = gaze.querySelectorAll("rect");
    const [leftBrow, rightBrow] = brows.querySelectorAll("path");
    const page = document.documentElement;
    let isTracking = false;
    let face = idleFace;
    let target = idleFace;
    let pointer: { x: number; y: number } | undefined;
    let refreshTarget = false;
    let frame: number | undefined;
    let previousTime: number | undefined;
    let idleTimer: number | undefined;
    let typingTimer: number | undefined;

    const updateIdleGeometry = (progress: number) => {
      // Match the Idle SVG's opening frame before handing off to its loop.
      eyes.forEach((eye, index) => {
        eye.setAttribute("x", String(86 + index * 60 - 0.5 * progress));
        eye.setAttribute("y", String(89 + 0.5 * progress));
        eye.setAttribute("width", String(24 + progress));
        eye.setAttribute("height", String(34 - progress));
        eye.setAttribute("rx", String(12 + 0.5 * progress));
      });
      leftBrow.setAttribute("transform", `translate(98 83) scale(${1 - progress}) translate(-98 -83)`);
      rightBrow.setAttribute("d", `M 147 ${83 - 2 * progress} Q 158 ${78 - 3 * progress} 169 ${83 - 2 * progress}`);
      rightBrow.setAttribute("stroke-width", String(5.5 + 0.5 * progress));
    };

    updateIdleGeometry(face.idleProgress);

    const animateFace = (time: number) => {
      frame = undefined;
      const elapsed = previousTime === undefined ? 1000 / 60 : time - previousTime;
      previousTime = time;

      const point = refreshTarget ? (typingTimer === undefined ? pointer : getTextareaWordPosition(input)) : undefined;
      refreshTarget = false;
      if (point) {
        const bounds = mascot.getBoundingClientRect();
        const x = point.x - bounds.left - bounds.width / 2;
        const y = point.y - bounds.top - bounds.height * eyeCenterY;
        const cursorDistance = Math.hypot(x, y);
        const mascotWidth = Math.max(bounds.width, 1);
        const gazeDistance = Math.max(mascotWidth, cursorDistance);
        const gazeX = 14 * x / gazeDistance;
        const gazeY = 6 * y / gazeDistance;
        const smile = Math.max(0, 1 - cursorDistance / (4 * mascotWidth));
        target = {
          gazeX,
          gazeY,
          browX: gazeX * 0.7,
          browY: gazeY - 3 * smile,
          smile,
          idleProgress: restingFace.idleProgress,
        };
      }

      const idleProgress = easeOut(face.idleProgress, target.idleProgress, elapsed, 65);
      if (idleProgress !== face.idleProgress) updateIdleGeometry(idleProgress);

      face = {
        gazeX: easeOut(face.gazeX, target.gazeX, elapsed, 45),
        gazeY: easeOut(face.gazeY, target.gazeY, elapsed, 45),
        browX: easeOut(face.browX, target.browX, elapsed, 65),
        browY: easeOut(face.browY, target.browY, elapsed, 65),
        smile: easeOut(face.smile, target.smile, elapsed, 110),
        idleProgress,
      };
      gaze.setAttribute("transform", `translate(${face.gazeX} ${face.gazeY})`);
      brows.setAttribute("transform", `translate(${face.browX} ${face.browY})`);
      mouth.setAttribute("d", mouthPath(face.smile, face.idleProgress));

      if (
        face.gazeX !== target.gazeX || face.gazeY !== target.gazeY ||
        face.browX !== target.browX || face.browY !== target.browY ||
        face.smile !== target.smile || face.idleProgress !== target.idleProgress
      ) {
        frame = requestAnimationFrame(animateFace);
        return;
      }

      previousTime = undefined;
      if (isTracking) return;
      if (target === idleFace) {
        setMascotMode("idle-loading");
        return;
      }

      idleTimer = window.setTimeout(() => {
        idleTimer = undefined;
        target = idleFace;
        frame = requestAnimationFrame(animateFace);
      }, idleDelayMs);
    };

    const cancelIdleDelay = () => {
      if (idleTimer === undefined) return;
      window.clearTimeout(idleTimer);
      idleTimer = undefined;
    };

    const updateTracking = () => {
      const hasTarget = pointer !== undefined || typingTimer !== undefined;
      if (hasTarget) {
        if (!isTracking) {
          cancelIdleDelay();
          setMascotMode("tracking");
        }
      } else {
        if (!isTracking) return;
        target = restingFace;
      }
      isTracking = hasTarget;
      refreshTarget = hasTarget;
      frame ??= requestAnimationFrame(animateFace);
    };

    const cancelTypingTimer = () => {
      if (typingTimer === undefined) return;
      window.clearTimeout(typingTimer);
      typingTimer = undefined;
    };

    const stopTyping = () => {
      if (typingTimer === undefined) return;
      cancelTypingTimer();
      updateTracking();
    };

    const trackTyping = () => {
      cancelTypingTimer();
      typingTimer = window.setTimeout(stopTyping, typingPauseMs);
      updateTracking();
    };

    const refreshCaret = () => {
      if (typingTimer !== undefined) updateTracking();
    };

    const trackPointer = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      pointer = { x: event.clientX, y: event.clientY };
      if (typingTimer === undefined) updateTracking();
    };

    const leavePage = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      pointer = undefined;
      if (typingTimer === undefined) updateTracking();
    };

    const blurWindow = () => {
      pointer = undefined;
      cancelTypingTimer();
      updateTracking();
    };

    window.addEventListener("pointermove", trackPointer, { passive: true });
    page.addEventListener("pointerenter", trackPointer);
    page.addEventListener("pointerleave", leavePage);
    window.addEventListener("blur", blurWindow);
    input.addEventListener("input", trackTyping);
    input.addEventListener("select", refreshCaret);
    input.addEventListener("scroll", refreshCaret, { passive: true });
    input.addEventListener("blur", stopTyping);
    return () => {
      cancelIdleDelay();
      cancelTypingTimer();
      if (frame !== undefined) cancelAnimationFrame(frame);
      gaze.removeAttribute("transform");
      brows.removeAttribute("transform");
      updateIdleGeometry(idleFace.idleProgress);
      mouth.setAttribute("d", idleMouth);
      window.removeEventListener("pointermove", trackPointer);
      page.removeEventListener("pointerenter", trackPointer);
      page.removeEventListener("pointerleave", leavePage);
      window.removeEventListener("blur", blurWindow);
      input.removeEventListener("input", trackTyping);
      input.removeEventListener("select", refreshCaret);
      input.removeEventListener("scroll", refreshCaret);
      input.removeEventListener("blur", stopTyping);
    };
  }, [inputRef]);

  return (
    <div className={`relative ${mascotSizeClass}`} aria-hidden="true">
      <svg ref={mascotRef} viewBox="36 39 184 184" width={88} height={88} className={mascotMode === "idle" ? "invisible size-full" : "size-full"}>
        <path fill="#FFC000" d="M84 48H172C195.5 48 212 64.8 212 87V163C212 185.5 195.5 201 172 201H140L130.7 211.1Q127.9 214.3 125.2 211.2L116 201H84C60.5 201 42 185.5 42 163V87C42 64.8 60.5 48 84 48Z" />
        <path fill="#FFFEFA" d="M128 160Q130.7 170.5 142 174Q130.7 177.5 128 188Q125.3 177.5 114 174Q125.3 170.5 128 160Z" />
        <path ref={mouthRef} d={idleMouth} stroke="#19183A" strokeWidth="7.5" strokeLinecap="round" fill="none" />
        <g ref={browsRef} stroke="#19183A" strokeWidth="5.5" strokeLinecap="round" fill="none">
          <path d="M 87 83 Q 98 78 109 83" transform="scale(0)" />
          <path d="M 147 81 Q 158 75 169 81" strokeWidth="6" />
        </g>
        <g ref={gazeRef} fill="#19183A">
          <rect x="85.5" y="89.5" width="25" height="33" rx="12.5" />
          <rect x="145.5" y="89.5" width="25" height="33" rx="12.5" />
        </g>
      </svg>
      {mascotMode !== "tracking" && (
        <AskPipIcon
          size={88}
          variant="idle"
          className={`pointer-events-none absolute inset-0 size-full ${mascotMode === "idle-loading" ? "invisible" : ""}`}
          onLoad={async ({ currentTarget: image }) => {
            try {
              await image.decode();
            } catch {
              return;
            }
            if (image.isConnected) {
              setMascotMode(mode => mode === "idle-loading" ? "idle" : mode);
            }
          }}
        />
      )}
    </div>
  );
}
