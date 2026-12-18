import { ImageResponse } from 'next/og';

const VARIANTS = {
  'any-192': { size: 192, maskable: false },
  'any-512': { size: 512, maskable: false },
  'maskable-512': { size: 512, maskable: true },
} as const;

type Variant = keyof typeof VARIANTS;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ variant: string }> }
) {
  const { variant } = await params;
  if (!(variant in VARIANTS)) {
    return new Response('Not found', { status: 404 });
  }

  const { size, maskable } = VARIANTS[variant as Variant];
  const paths = [
    <path
      key="orange"
      d="M360 120 C360 220 256 228 256 300"
      stroke="#E8590C"
      strokeWidth={56}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />,
    <path
      key="left"
      d="M152 120 C152 220 256 228 256 300 V396"
      stroke="#FAF9F6"
      strokeWidth={56}
      strokeLinecap="round"
      strokeLinejoin="round"
      fill="none"
    />,
  ];

  return new ImageResponse(
    (
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 512 512"
        width={size}
        height={size}
      >
        <rect
          x={0}
          y={0}
          width={512}
          height={512}
          rx={maskable ? 0 : 116}
          fill="#141413"
        />
        {maskable ? (
          <g transform="translate(51.2 51.2) scale(0.8)">{paths}</g>
        ) : (
          paths
        )}
      </svg>
    ),
    {
      width: size,
      height: size,
      headers: {
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    }
  );
}
