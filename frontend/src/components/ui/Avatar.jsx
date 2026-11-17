import { getInitials } from '../../utils/formatters';

export default function Avatar({ src, name, size = 'md', className = '' }) {
  const dimensions =
    size === 'sm'
      ? 'h-8 w-8 text-[10px]'
      : size === 'lg'
        ? 'h-14 w-14 text-sm'
        : 'h-10 w-10 text-xs';
  return src ? (
    <img
      src={src}
      alt={name ? `${name}'s avatar` : ''}
      className={`${dimensions} rounded-full object-cover ring-1 ring-white/10 ${className}`}
    />
  ) : (
    <div
      aria-label={name ? `${name}'s avatar` : 'User avatar'}
      className={`${dimensions} grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-violet/80 to-accent/70 font-bold text-ink ring-1 ring-white/10 ${className}`}
    >
      {getInitials(name)}
    </div>
  );
}
