import { cloneElement, isValidElement, useEffect, useRef, useState } from 'react';
import { useId } from 'react';

export default function Dropdown({ trigger, children, align = 'right', className = '' }) {
  const [open, setOpen] = useState(false);
  const wrapperRef = useRef(null);
  const menuId = useId();
  const menuTrigger = isValidElement(trigger)
    ? cloneElement(trigger, {
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        'aria-controls': menuId,
        onClick: (event) => {
          trigger.props.onClick?.(event);
          setOpen((value) => !value);
        },
      })
    : trigger;

  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = (event) => {
      if (!wrapperRef.current?.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') {
        setOpen(false);
        wrapperRef.current?.querySelector('button')?.focus();
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  return (
    <div ref={wrapperRef} className={`relative ${className}`}>
      <div>{menuTrigger}</div>
      {open && (
        <div
          id={menuId}
          role="menu"
          onClick={(event) => {
            if (event.target.closest('[role="menuitem"]')) setOpen(false);
          }}
          className={`absolute z-[70] mt-2 min-w-48 rounded-xl border border-white/10 bg-[#211b2c] p-1.5 shadow-2xl ${align === 'left' ? 'left-0' : 'right-0'}`}
        >
          {children}
        </div>
      )}
    </div>
  );
}
