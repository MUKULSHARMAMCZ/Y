'use client';

import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { EASE_IN_OUT } from '../lib/motion-tokens';

export function BrandMark({
  className,
  title,
  animateIn = false,
}: {
  className?: string;
  title?: string;
  animateIn?: boolean;
}) {
  const prefersReducedMotion = useReducedMotion();
  const shouldAnimate = animateIn && !prefersReducedMotion;

  return (
    <svg
      viewBox="0 0 512 512"
      fill="none"
      className={className}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : 'true'}
    >
      {title ? <title>{title}</title> : null}
      {shouldAnimate ? (
        <>
          <motion.path
            d="M360 120 C360 220 256 228 256 300"
            className="stroke-[#C2410C] dark:stroke-[#F97316]"
            strokeWidth={56}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.6, delay: 0.18, ease: EASE_IN_OUT }}
          />
          <motion.path
            d="M152 120 C152 220 256 228 256 300 V396"
            stroke="currentColor"
            strokeWidth={56}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.7, ease: EASE_IN_OUT }}
          />
        </>
      ) : (
        <>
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
        </>
      )}
    </svg>
  );
}

export function BrandLockup({
  size = 'md',
  animateIn = false,
}: {
  size?: 'sm' | 'md';
  animateIn?: boolean;
}) {
  const markSize = size === 'sm' ? 'w-7 h-7' : 'w-8 h-8';
  const textSize = size === 'sm' ? 'text-xl' : 'text-2xl';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap text-[#141413] dark:text-[#F2F1ED]">
      <BrandMark className={markSize} animateIn={animateIn} />
      <span className={`font-display font-semibold tracking-tight ${textSize}`}>
        Project y
      </span>
    </span>
  );
}
