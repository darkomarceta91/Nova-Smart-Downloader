export function NovaMark({ size = 36 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <defs>
        <linearGradient id="novaPrism" x1="4" y1="4" x2="36" y2="36" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#A855F7" />
          <stop offset="100%" stopColor="#5B21B6" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="36" height="36" rx="11" fill="url(#novaPrism)" />
      <rect
        x="2.5"
        y="2.5"
        width="35"
        height="35"
        rx="10.5"
        stroke="rgba(255,255,255,0.22)"
      />
      <path
        d="M20 9.5L22.6 17.4L30.5 20L22.6 22.6L20 30.5L17.4 22.6L9.5 20L17.4 17.4L20 9.5Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}
