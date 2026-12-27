import { useRef } from "react";
import { motion, useInView, useReducedMotion } from "framer-motion";

const puffs = [
  { x: -121, y: 40, size: 1 },
  { x: 115, y: 55, size: 0.85 },
  { x: -99, y: -71, size: 0.7 },
  { x: 104, y: -60, size: 0.6 },
];

function SpawnClouds() {
  return puffs.map(({ x, y, size }, index) => (
    <motion.g
      key={x}
      initial={{ opacity: 0, scale: 0, x: x * 0.35, y: y * 0.35 }}
      animate={{ x, y, opacity: [0, 1, 1, 0], scale: [0, size, size * 0.9, 0.3] }}
      transition={{ duration: 0.6, delay: index * 0.035, ease: "easeOut" }}
      fill="white" stroke="#BAC9DD" strokeWidth="3"
    >
      <path d="M108 145a14 14 0 0 1-1-28 20 20 0 0 1 39 3 13 13 0 0 1 1 26Z" />
      <circle cx="101" cy="93" r="6" />
      <circle cx="154" cy="158" r="4" />
    </motion.g>
  ));
}

type FaceProps = { animate: boolean };

function StarryFace({ animate }: FaceProps) {
  return (
    <>
      {[93, 163].map((x, i) => (
        <g key={x} transform={`translate(${x} 102)`}>
          <motion.path
            d="M0-24Q4-5 23 0Q4 5 0 24Q-4 5-23 0Q-4-5 0-24Z"
            fill="#FFFEFA" stroke="#E68A00" strokeWidth="4" strokeLinejoin="round"
            animate={animate ? { scale: [1, 0.45, 1.12, 1] } : undefined}
            transition={{ delay: 0.42 + i * 0.1, duration: 0.9, repeat: Infinity, repeatDelay: 2.1 }}
          />
        </g>
      ))}
      <motion.path
        d="M104 128Q128 134 152 128C145 161 111 161 104 128Z"
        animate={animate ? { scaleY: [0.35, 1.25, 1] } : undefined}
        transition={{ delay: 0.28, duration: 0.46 }}
      />
      <motion.path
        d="M99 36l-7-12m36 9V15m29 21 7-12" fill="none" stroke="#F59E0B" strokeWidth="9"
        animate={animate ? { scale: [0, 1.15, 1], y: [15, -5, 0] } : undefined}
        transition={{ delay: 0.3, duration: 0.5 }}
      />
    </>
  );
}

function CoolFace({ animate }: FaceProps) {
  return (
    <>
      <path d="M88 102h12m56 0h12M109 134q24 17 46-5" fill="none" stroke="#19183A" strokeWidth="10" />
      <motion.g
        animate={animate ? { y: [-80, -80, 5, 0], opacity: [0, 1, 1, 1] } : undefined}
        transition={{ duration: 0.8, times: [0, 0.3, 0.8, 1], ease: "easeInOut" }}
      >
        <path d="M57 87H199M64 87l5 19q3 13 20 13h7q15 0 19-13l4-17m18 0 4 17q4 13 19 13h7q17 0 20-13l5-19"
          stroke="#19183A" strokeWidth="9" strokeLinejoin="round" />
        <motion.path
          d="M83 109l12-15m-1 15 12-15m49 15 12-15m-1 15 12-15"
          stroke="#B7E9FF" strokeWidth="5"
          animate={animate ? { x: [-7, 6, 6], opacity: [0, 1, 0] } : undefined}
          transition={{ delay: 0.84, duration: 0.85, repeat: Infinity, repeatDelay: 2.6 }}
        />
      </motion.g>
    </>
  );
}

const heart = "M0 21C-8 14-23 4-23-8C-23-22-6-26 0-14C6-26 23-22 23-8C23 4 8 14 0 21Z";

function DelightedFace({ animate }: FaceProps) {
  return (
    <>
      {[94, 162].map(x => (
        <g key={x} transform={`translate(${x} 101)`}>
          <motion.path
            d={heart} fill="#F43F63" stroke="#AE2347" strokeWidth="3"
            animate={animate ? { scale: [1, 1.19, 0.92, 1.12, 1] } : undefined}
            transition={{ delay: 0.48, duration: 0.72, repeat: Infinity, repeatDelay: 1.65 }}
          />
        </g>
      ))}
      <path d="M105 132q23 25 46 0" stroke="#19183A" strokeWidth="10" fill="none" />
    </>
  );
}

function EncouragingFace({ animate }: FaceProps) {
  return (
    <motion.g
      animate={animate ? { y: [0, 12, -3, 6, 0] } : undefined}
      transition={{ delay: 0.76, duration: 0.94, repeat: Infinity, repeatDelay: 3.6, ease: "easeInOut" }}
    >
      <path d="M82 87q17-1 26-12m40 0q9 11 26 12" fill="none" stroke="#19183A" strokeWidth="7" />
      <motion.g
        animate={animate ? { scaleY: [1, 0.1, 1] } : undefined}
        transition={{ delay: 0.72, duration: 0.19, repeat: Infinity, repeatDelay: 4.35 }}
      >
        <rect x="86" y="94" width="23" height="30" rx="11.5" />
        <rect x="147" y="94" width="23" height="30" rx="11.5" />
      </motion.g>
      <motion.path
        d="M110 135Q128 152 146 135"
        initial={animate ? { d: "M114 144Q128 131 142 144" } : false}
        animate={{ d: "M110 135Q128 152 146 135" }}
        transition={{ delay: 0.74, duration: 0.34 }}
        fill="none" stroke="#19183A" strokeWidth="8"
      />
      <motion.path
        d="M198 46c-2 8-17 23-17 34a17 17 0 0 0 34 0c0-11-15-26-17-34Z"
        fill="#72C8FF" stroke="white" strokeWidth="4"
        animate={animate ? { scale: [0, 1.12, 1], y: [-12, 4, 0] } : undefined}
        transition={{ delay: 0.26, duration: 0.45 }}
      />
    </motion.g>
  );
}

function ThinkingFace({ animate }: FaceProps) {
  return (
    <>
      <motion.g
        animate={animate ? { x: [0, 12, 12, 0], y: [0, -7, -7, 0] } : undefined}
        transition={{ delay: 0.45, duration: 1.55, repeat: Infinity, repeatDelay: 2.1 }}
      >
        <rect x="85" y="90" width="23" height="32" rx="11.5" />
        <rect x="145" y="99" width="26" height="18" rx="9" />
        <path d="M142 84q14-11 30-3m-61 57q18-8 30-2" stroke="#19183A" strokeWidth="8" fill="none" />
      </motion.g>
      {[0, 1, 2].map(i => (
        <motion.circle
          key={i} cx={161 + i * 24} cy="36" r="8" fill="#8A83D8" stroke="white" strokeWidth="3"
          animate={animate ? { y: [0, -12, 0], scale: [0.8, 1.18, 0.8] } : undefined}
          transition={{ delay: 0.4 + i * 0.15, duration: 0.6, repeat: Infinity, repeatDelay: 1.3 }}
        />
      ))}
    </>
  );
}

function ComfortingFace({ animate }: FaceProps) {
  return (
    <>
      <path d="M78 101q15 21 31 0m38 0q15 21 31 0M112 134q16 16 32 0" stroke="#19183A" strokeWidth="10" fill="none" />
      <g transform="translate(200 58)">
        <motion.path
          d={heart} fill="#F75C79" stroke="white" strokeWidth="5"
          animate={animate ? { y: [0, -18, 0], scale: [0.9, 1.12, 0.9] } : undefined}
          transition={{ duration: 2, ease: "easeInOut", repeat: Infinity }}
        />
      </g>
    </>
  );
}

export type PrepalReaction = (props: FaceProps) => JSX.Element;

const celebrations = [StarryFace, CoolFace, DelightedFace];
const encouragements = [EncouragingFace, ThinkingFace, ComfortingFace];

export function pickPrepalReaction(correct: boolean, previous?: PrepalReaction) {
  const choices = (correct ? celebrations : encouragements).filter(choice => choice !== previous);
  return choices[Math.floor(Math.random() * choices.length)];
}

export function PrepalAnswerReaction({ reaction: Face }: { reaction: PrepalReaction }) {
  const slot = useRef<HTMLSpanElement>(null);
  // Expanded explanations can push the feedback below the fixed quiz controls.
  const visible = useInView(slot, { once: true, margin: "0px 0px -76px 0px", amount: 0.5 });
  const reducedMotion = useReducedMotion();

  return (
    <span ref={slot} aria-hidden="true" className="pointer-events-none size-14 shrink-0 sm:size-16">
      {(visible || reducedMotion) && (
        <svg viewBox="22 25 212 212" className="size-full overflow-visible" fill="#19183A" strokeLinecap="round">
          <motion.g
            initial={reducedMotion ? false : { scale: 0 }}
            animate={reducedMotion ? undefined : { scale: [0, 1.1, 1] }}
            transition={{ duration: 0.36, times: [0, 0.62, 1], ease: "easeOut" }}
          >
            <path fill="#FFC000" d="M84 48H172C195.5 48 212 64.8 212 87V163C212 185.5 195.5 201 172 201H140L130.7 211.1Q127.9 214.3 125.2 211.2L116 201H84C60.5 201 42 185.5 42 163V87C42 64.8 60.5 48 84 48Z" />
            <path fill="#FFFEFA" d="M128 160Q130.7 170.5 142 174Q130.7 177.5 128 188Q125.3 177.5 114 174Q125.3 170.5 128 160Z" />
            <Face animate={!reducedMotion} />
          </motion.g>
          {!reducedMotion && <SpawnClouds />}
        </svg>
      )}
    </span>
  );
}
