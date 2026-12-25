interface BrandMarkProps {
  size?: number;
  className?: string;
}

export function BrandMark({ size = 40, className = "" }: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="40" height="40" rx="12" fill="#008069" />
      <path
        d="M12.5 27.5L14.1 22.7C13.3 21.3 12.9 19.7 12.9 18C12.9 13.03 16.93 9 21.9 9C26.87 9 30.9 13.03 30.9 18C30.9 22.97 26.87 27 21.9 27C20.25 27 18.7 26.56 17.37 25.79L12.5 27.5Z"
        stroke="#FFFFFF"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path
        d="M18.1 17.8L20.7 20.4L25.9 15.2"
        stroke="#D9FDD3"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
