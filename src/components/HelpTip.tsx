import { useId, useState } from 'react';

/** A (?) whose text shows on hover, focus or tap. Its parent must be `relative`. */
export function HelpTip({ label, text }: { label: string; text: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button
        type="button"
        className="peer relative flex size-5 shrink-0 cursor-help items-center justify-center rounded-full border border-neutral-500 text-xs text-neutral-400 after:absolute after:-inset-3 hover:text-white"
        aria-label={label}
        aria-describedby={id}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          setOpen(false);
          e.currentTarget.blur();
        }}
      >
        ?
      </button>
      <span
        id={id}
        role="tooltip"
        className={`absolute top-full left-0 z-20 w-max max-w-[min(22rem,100%)] rounded-lg border border-line bg-raised p-3 text-xs text-neutral-200 shadow-lg hover:block peer-hover:block peer-focus-visible:block ${open ? 'block' : 'hidden'}`}
      >
        {text}
      </span>
    </>
  );
}
