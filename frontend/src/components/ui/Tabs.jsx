export default function Tabs({ items, value, onChange, ariaLabel = 'Sections', className = '' }) {
  const handleKeyDown = (event, currentIndex) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
    event.preventDefault();
    const direction = event.key === 'ArrowRight' ? 1 : -1;
    const enabled = items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => !(typeof item === 'object' && item.disabled));
    const nextIndex = enabled.findIndex(({ index }) => index === currentIndex) + direction;
    const wrappedIndex = (nextIndex + enabled.length) % enabled.length;
    const target = enabled[wrappedIndex];
    if (!target) return;
    const key = typeof target.item === 'string' ? target.item : target.item.value;
    onChange(key);
    document.getElementById(`tab-${key}`)?.focus();
  };

  return (
    <div role="tablist" aria-label={ariaLabel} className={`flex gap-1 ${className}`}>
      {items.map((item) => {
        const key = typeof item === 'string' ? item : item.value;
        const label = typeof item === 'string' ? item : item.label;
        const active = value === key;
        return (
          <button
            key={key}
            id={`tab-${key}`}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            disabled={typeof item === 'object' && item.disabled}
            onClick={() => onChange(key)}
            onKeyDown={(event) =>
              handleKeyDown(
                event,
                items.findIndex(
                  (candidate) =>
                    (typeof candidate === 'string' ? candidate : candidate.value) === key
                )
              )
            }
            className={`rounded-xl px-3 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pink disabled:opacity-40 ${active ? 'bg-pink/15 text-pink' : 'text-white/50 hover:bg-white/[.05] hover:text-white'}`}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
