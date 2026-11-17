import { useId } from 'react';

export default function Tooltip({ content, children, className = '' }) {
  const tooltipId = useId();
  return (
    <span className={`group relative inline-flex ${className}`}>
      <span tabIndex={0} aria-describedby={tooltipId}>
        {children}
      </span>
      <span
        id={tooltipId}
        role="tooltip"
        className="pointer-events-none absolute bottom-full left-1/2 z-50 mb-2 -translate-x-1/2 whitespace-nowrap rounded-lg border border-white/10 bg-[#211b2c] px-2.5 py-1.5 text-xs text-white opacity-0 shadow-xl transition group-hover:opacity-100 group-focus-within:opacity-100"
      >
        {content}
      </span>
    </span>
  );
}
