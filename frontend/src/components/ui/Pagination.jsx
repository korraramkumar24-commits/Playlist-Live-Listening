import { ChevronLeft, ChevronRight } from 'lucide-react';
import Button from './Button';

export default function Pagination({ page, totalPages, onPageChange, className = '' }) {
  const pages = Math.max(1, Number(totalPages) || 1);
  const current = Math.min(pages, Math.max(1, Number(page) || 1));
  return (
    <nav aria-label="Pagination" className={`flex items-center justify-center gap-3 ${className}`}>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label="Previous page"
        disabled={current <= 1}
        onClick={() => onPageChange(current - 1)}
      >
        <ChevronLeft size={16} />
      </Button>
      <span aria-live="polite" className="text-sm text-white/55">
        Page {current} of {pages}
      </span>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label="Next page"
        disabled={current >= pages}
        onClick={() => onPageChange(current + 1)}
      >
        <ChevronRight size={16} />
      </Button>
    </nav>
  );
}
