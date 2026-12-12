export function BrandLogo({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 ${className}`}>
      <svg
        width="28"
        height="28"
        viewBox="0 0 32 32"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect x="2" y="2" width="28" height="28" rx="8" fill="#102B24" stroke="#69DDB2" strokeWidth="1.75" />
        <path
          d="M7.5 18.5H11.5L14 11.5L17.5 21.5L20.5 14.5L22.5 18.5H25"
          stroke="#69DDB2"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="25" cy="18.5" r="1.75" fill="#A3F0D1" />
      </svg>
      <span className="font-display text-lg font-bold tracking-tight text-[#F4FBF8]">
        Predict<span className="text-[#69DDB2]">IQ</span>
      </span>
    </span>
  );
}
