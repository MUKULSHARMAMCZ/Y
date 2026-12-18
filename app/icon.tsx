import { ImageResponse } from 'next/og';

export const size = { width: 32, height: 32 };
export const contentType = 'image/png';

export default function Icon() {
  return new ImageResponse(
    (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 512 512"
        width={32}
        height={32}
      >
        <rect x={0} y={0} width={512} height={512} rx={116} fill="#141413" />
        <path
          d="M360 120 C360 220 256 228 256 300"
          stroke="#E8590C"
          strokeWidth={56}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
        <path
          d="M152 120 C152 220 256 228 256 300 V396"
          stroke="#FAF9F6"
          strokeWidth={56}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </svg>
    ),
    { ...size }
  );
}
