import { LoaderCircle } from 'lucide-react';

const variants = {
  primary: 'bg-accent text-ink hover:bg-[#d9ff92] shadow-glow',
  secondary: 'bg-white/[.07] text-white hover:bg-white/[.12]',
  ghost: 'text-white/70 hover:bg-white/[.07] hover:text-white',
  outline: 'border border-white/10 bg-transparent text-white hover:bg-white/[.06]',
  danger: 'bg-rose-400/10 text-rose-300 hover:bg-rose-400/20',
};

export default function Button({
  as: Component = 'button',
  variant = 'primary',
  size = 'md',
  loading,
  className = '',
  children,
  ...props
}) {
  return (
    <Component
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 font-semibold transition duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-45 ${variants[variant]} ${size === 'sm' ? 'min-h-8 px-3 text-sm' : ''} ${className}`}
      {...props}
    >
      {loading && <LoaderCircle size={16} className="animate-spin" />}
      {children}
    </Component>
  );
}
