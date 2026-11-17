import { forwardRef, useId } from 'react';

const Field = forwardRef(function Field(
  { label, error, icon: Icon, as: Component = 'input', className = '', ...props },
  ref
) {
  const generatedId = useId();
  const id = props.id || props.name || generatedId;
  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={id} className="text-sm font-medium text-white/80">
          {label}
        </label>
      )}
      <div className="relative">
        {Icon && (
          <Icon size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
        )}
        <Component
          ref={ref}
          id={id}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : props['aria-describedby']}
          className={`min-h-11 w-full rounded-xl border border-white/10 bg-black/20 px-3.5 text-sm text-white outline-none placeholder:text-white/30 focus:border-accent/70 focus:ring-2 focus:ring-accent/10 ${Icon ? 'pl-10' : ''} ${className}`}
          {...props}
        />
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs text-rose-300">
          {error}
        </p>
      )}
    </div>
  );
});

export default Field;
