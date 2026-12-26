interface CutCloudLogoProps {
  className?: string;
  monochrome?: boolean;
}

export function CutCloudLogo({
  className = 'h-6 w-6',
  monochrome = false,
}: CutCloudLogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 64 64"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M 14.85 46.35 A 8 8 0 0 1 18.77 31.04 A 11 11 0 0 1 38.93 22.27 Z"
        fill="currentColor"
      />
      <path
        d="M 23.80 47.00 L 43.80 27.00 A 10 10 0 1 1 44.00 47.00 Z"
        fill="currentColor"
      />
      <path
        d="M 12.2 50.8 L 46.3 16.7 L 39.0 16.7 L 39.0 12.5 L 53.5 12.5 L 53.5 27.0 L 49.3 27.0 L 49.3 19.7 L 15.2 53.8 Z"
        fill={monochrome ? 'currentColor' : '#38BDF8'}
      />
    </svg>
  );
}
