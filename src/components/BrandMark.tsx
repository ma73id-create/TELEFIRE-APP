import type { BrandKey } from '../shared/types.ts';

interface BrandMarkProps {
  brand: BrandKey;
  size?: number;
}

export function BrandMark({ brand, size = 32 }: BrandMarkProps) {
  if (brand === 'TEL') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 36 36"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect width="36" height="36" rx="7" fill="#7F1D1D" stroke="#D4AF37" strokeWidth="1.2" strokeOpacity="0.65" />
        <path
          d="M18.2 7.5C18.2 7.5 24.5 13.4 24.5 19.2C24.5 23 21.7 26.2 18 26.2C14.3 26.2 11.5 23 11.5 19.2C11.5 16.5 12.9 14.1 14.5 12.4C14.5 14.3 15.6 15.4 16.3 15.7C16.2 13 17 10.2 18.2 7.5Z"
          fill="#FFF8EC"
        />
        <rect x="10" y="28.2" width="16" height="2" rx="1" fill="#D4AF37" />
      </svg>
    );
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 36 36"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="36" height="36" rx="7" fill="#14532D" />
      <path
        d="M18 7.5L26 17.5L18 27.5L10 17.5L18 7.5Z"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path d="M18 11.5V23.5" stroke="#86EFAC" strokeWidth="2" strokeLinecap="round" />
      <circle cx="18" cy="17.5" r="2.2" fill="#FFFFFF" />
    </svg>
  );
}
