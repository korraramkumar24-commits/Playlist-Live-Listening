const variants = {
  neutral: 'bg-white/[.07] text-white/70',
  purple: 'bg-violet/15 text-violet',
  pink: 'bg-pink/15 text-pink',
  success: 'bg-emerald-400/10 text-emerald-300',
  danger: 'bg-rose-400/10 text-rose-300',
};

export default function Badge({ variant = 'neutral', className = '', children, ...props }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ${variants[variant] || variants.neutral} ${className}`}
      {...props}
    >
      {children}
    </span>
  );
}
