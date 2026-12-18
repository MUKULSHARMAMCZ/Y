import React from 'react';

export function BrandMark({
  className,
  title,
}: {
  className?: string;
  title?: string;
}) {
  return (
    <svg
      viewBox="0 0 512 512"
      fill="none"
      className={className}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : 'true'}
    >
      {title ? <title>{title}</title> : null}
      <path
        d="M360 120 C360 220 256 228 256 300"
        className="stroke-[#C2410C] dark:stroke-[#F97316]"
        strokeWidth={56}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M152 120 C152 220 256 228 256 300 V396"
        stroke="currentColor"
        strokeWidth={56}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function BrandLockup({ size = 'md' }: { size?: 'sm' | 'md' }) {
  const markSize = size === 'sm' ? 'w-7 h-7' : 'w-8 h-8';
  const textSize = size === 'sm' ? 'text-xl' : 'text-2xl';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap text-[#141413] dark:text-[#F2F1ED]">
      <BrandMark className={markSize} />
      <span className={`font-display font-semibold tracking-tight ${textSize}`}>
        Project y
      </span>
    </span>
  );
}
