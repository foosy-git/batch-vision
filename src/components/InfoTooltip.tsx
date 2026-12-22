import React, { useState } from 'react';
import { HelpCircle } from 'lucide-react';

interface Props {
  title: string;
  body: string;
  align?: 'left' | 'right' | 'center';
}

export const InfoTooltip: React.FC<Props> = ({ title, body, align = 'center' }) => {
  const [open, setOpen] = useState(false);

  const posClass =
    align === 'right'
      ? 'right-0'
      : align === 'left'
      ? 'left-0'
      : 'left-1/2 -translate-x-1/2';

  return (
    <span
      className="relative inline-flex items-center"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onBlur={() => setOpen(false)}
        aria-label={`Explain ${title}`}
        className="inline-flex items-center text-slate-400 transition hover:text-teal-700 focus:outline-none"
      >
        <HelpCircle className="h-3.5 w-3.5" />
      </button>
      {open && (
        <span
          role="tooltip"
          className={`pointer-events-none absolute bottom-full z-50 mb-2 w-64 rounded-xl border border-slate-200 bg-slate-900 p-3 text-left text-[11px] font-normal leading-relaxed text-slate-100 shadow-xl ${posClass}`}
        >
          <span className="block font-semibold text-white">{title}</span>
          <span className="mt-1 block text-slate-300">{body}</span>
        </span>
      )}
    </span>
  );
};
