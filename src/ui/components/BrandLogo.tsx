export function BrandLogo({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect x="1" y="1" width="30" height="30" rx="7" fill="#0f172a" stroke="#30363d" strokeWidth="1.5" />
      <path
        d="M11.5 10L6.5 16L11.5 22"
        stroke="#ffc01e"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M17.5 9V23M17.5 19.5L24 12.5"
        stroke="#00b8a3"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="17.5" cy="9" r="2.2" fill="#00d4ba" />
      <circle cx="17.5" cy="23" r="2.2" fill="#00d4ba" />
      <circle cx="24" cy="12.5" r="2.2" fill="#00d4ba" />
    </svg>
  );
}
