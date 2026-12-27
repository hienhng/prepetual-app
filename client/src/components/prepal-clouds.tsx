import { useId, type CSSProperties } from "react";

const plumes = [
  { x: -166, y: 51, size: 0.91, tilt: -16, lag: 0 },
  { x: 159, y: 37, size: 0.83, tilt: -6, lag: 22 },
  { x: 125, y: -83, size: 0.75, tilt: 26, lag: 36 },
  { x: -132, y: -71, size: 0.66, tilt: 18, lag: 54 },
];

export default function PrepalClouds({ onComplete }: { onComplete: () => void }) {
  const tint = useId();

  return (
    <svg className="absolute inset-0 -z-10 size-full overflow-visible motion-reduce:hidden" viewBox="-92 -92 184 184">
      <defs>
        <linearGradient id={tint} x2="0" y2="1">
          <stop stopColor="#fff" />
          <stop offset=".55" stopColor="#f0f8ff" />
          <stop offset="1" stopColor="#bbceff" />
        </linearGradient>
      </defs>
      {plumes.map(({ x, y, size, tilt, lag }, index) => (
        <g
          key={x}
          className="prepal-plume"
          style={{ "--dx": x + "px", "--dy": y + "px", "--lag": lag + "ms" } as CSSProperties}
          onAnimationEnd={index === plumes.length - 1 ? event => {
            if (event.target === event.currentTarget) onComplete();
          } : undefined}
        >
          <g transform={`scale(${x < 0 ? size : -size} ${size}) rotate(${tilt})`} fill={`url(#${tint})`}>
            <g transform={y < 0 ? "scale(1 -1)" : undefined}>
              <path className="prepal-wisp" d="M-15 4C-20-6-9-14-2-10C7-19 20-6 14 2C19 12 4 17-2 11C-9 15-17 10-15 4Z" stroke="#aec8f5" strokeWidth="2" />
              <circle className="prepal-droplet" r="7" fill="#b3c9fb" />
            </g>
            <g className="prepal-tuft">
              <path
                d="M-36 1C-40-12-29-22-20-20C-13-36 13-32 16-15C26-16 33-9 32 0C45 4 42 21 28 20C22 31 6 29 1 23C-9 32-25 27-26 18C-38 19-44 7-36 1Z"
                stroke="#a6c0ed" strokeWidth="2.5"
              />
              <path d="M-37 4Q-33 15-22 10Q-15 23-1 14Q10 24 23 14Q33 19 39 10Q38 20 27 18Q18 32 1 21Q-16 34-25 16Q-38 18-37 4" fill="#b9cef9" />
              <path d="M-28-11Q-24-17-17-15Q-12-26 0-23" fill="none" stroke="white" strokeWidth="5" strokeLinecap="round" />
            </g>
          </g>
        </g>
      ))}
      {["translate(-112 -8)", "translate(116 -18)"].map(position => (
        <g key={position} transform={position}>
          <path className="prepal-glint" d="M0-13Q2-3 11 0Q2 3 0 13Q-2 3-11 0Q-2-3 0-13Z" fill="#FFB800" />
        </g>
      ))}
    </svg>
  );
}
