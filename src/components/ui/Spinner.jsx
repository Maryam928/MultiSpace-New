import { cn } from '../../utils/cn';

/**
 * MultiSpace Brand Loader (Hyper-Layers Animated OS Loader).
 * Replaces the generic circular spinner with the 3D isometric floating layers and pulsing nucleus.
 */
export default function Spinner({ className }) {
  const defaultSize = className && (className.includes('size-') || className.includes('w-') || className.includes('h-')) ? '' : 'size-5';

  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={cn('inline-block shrink-0', defaultSize, className)}
      aria-hidden="true"
    >
      <style>{`
        @keyframes ms-layer-top {
          0%, 100% { transform: translateY(0px); opacity: 0.95; }
          50% { transform: translateY(-2.5px); opacity: 1; }
        }
        @keyframes ms-layer-mid {
          0%, 100% { transform: translateY(0px); opacity: 0.8; }
          50% { transform: translateY(-1px); opacity: 0.95; }
        }
        @keyframes ms-layer-base {
          0%, 100% { transform: translateY(0px); opacity: 0.65; }
          50% { transform: translateY(0.5px); opacity: 0.8; }
        }
        @keyframes ms-kernel-glow {
          0%, 100% { transform: scale(0.9); opacity: 0.6; }
          50% { transform: scale(1.3); opacity: 1; }
        }
        @keyframes ms-orbit-spin {
          0% { stroke-dashoffset: 60; transform: rotate(0deg); }
          50% { stroke-dashoffset: 15; transform: rotate(180deg); }
          100% { stroke-dashoffset: 60; transform: rotate(360deg); }
        }
        .ms-anim-top { animation: ms-layer-top 1.6s ease-in-out infinite; transform-origin: 18px 10px; }
        .ms-anim-mid { animation: ms-layer-mid 1.6s ease-in-out infinite 0.2s; transform-origin: 18px 18px; }
        .ms-anim-base { animation: ms-layer-base 1.6s ease-in-out infinite 0.4s; transform-origin: 18px 25px; }
        .ms-anim-kernel { animation: ms-kernel-glow 1.6s ease-in-out infinite; transform-origin: 18px 10px; }
        .ms-anim-orbit { animation: ms-orbit-spin 2s linear infinite; transform-origin: 18px 18px; }
      `}</style>
      <defs>
        <linearGradient id="sp-base" x1="6" y1="21" x2="30" y2="33" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#4F46E5" />
          <stop offset="100%" stopColor="#7C3AED" />
        </linearGradient>
        <linearGradient id="sp-mid" x1="6" y1="13" x2="30" y2="25" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#06B6D4" />
          <stop offset="100%" stopColor="#8B5CF6" />
        </linearGradient>
        <linearGradient id="sp-top" x1="6" y1="5" x2="30" y2="17" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#C4B5FD" />
          <stop offset="100%" stopColor="#FFFFFF" />
        </linearGradient>
        <radialGradient id="sp-kernel" cx="18" cy="10" r="4" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#38BDF8" />
          <stop offset="60%" stopColor="#A855F7" />
          <stop offset="100%" stopColor="#6366F1" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Orbit Ring Accent */}
      <circle
        cx="18"
        cy="18"
        r="16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeDasharray="30 40"
        opacity="0.35"
        className="ms-anim-orbit"
      />

      {/* Base Layer */}
      <g className="ms-anim-base">
        <path
          d="M18 31L7 25L18 19L29 25L18 31Z"
          fill="url(#sp-base)"
          stroke="#818CF8"
          strokeWidth="0.8"
          strokeLinejoin="round"
        />
      </g>

      {/* Middle Layer */}
      <g className="ms-anim-mid">
        <path
          d="M18 23.5L7 17.5L18 11.5L29 17.5L18 23.5Z"
          fill="url(#sp-mid)"
          stroke="#C084FC"
          strokeWidth="0.8"
          strokeLinejoin="round"
        />
      </g>

      {/* Top Layer */}
      <g className="ms-anim-top">
        <path
          d="M18 16L7 10L18 4L29 10L18 16Z"
          fill="url(#sp-top)"
          stroke="#FFFFFF"
          strokeWidth="1"
          strokeLinejoin="round"
        />
        {/* Pulsing Kernel */}
        <circle cx="18" cy="10" r="3" fill="url(#sp-kernel)" className="ms-anim-kernel" />
        <circle cx="18" cy="10" r="1.6" fill="#FFFFFF" />
      </g>
    </svg>
  );
}
