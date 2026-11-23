import { createContext, useContext, useState, type ReactNode } from 'react';

/** Inside a settings page the page itself is the heading: sections there show their contents only. */
export const FlatSections = createContext(false);

/** A panel section with a clickable header; remembers whether it was open. */
export function Collapsible({ id, title, children, defaultOpen = true, extra, tour }: { id: string; title: string; children: ReactNode; defaultOpen?: boolean; extra?: ReactNode; tour?: string }) {
  const flat = useContext(FlatSections);
  const key = `stage-builder:open:${id}`;
  const [open, setOpen] = useState(() => {
    try {
      const v = localStorage.getItem(key);
      return v === null ? defaultOpen : v === '1';
    } catch {
      return defaultOpen;
    }
  });
  const toggle = () => {
    setOpen(!open);
    try {
      localStorage.setItem(key, open ? '0' : '1');
    } catch {
      // ignore
    }
  };
  if (flat)
    return (
      <section className="flat-section" data-tour={tour}>
        {extra && <div className="flat-section__extra">{extra}</div>}
        {children}
      </section>
    );
  return (
    <section className={`collapsible ${open ? 'is-open' : ''}`} data-tour={tour}>
      <div className="collapsible__head">
        <button className="collapsible__toggle" onClick={toggle} aria-expanded={open}>
          {title}
        </button>
        {extra}
        <button className="collapsible__chevron" onClick={toggle} tabIndex={-1} aria-hidden>
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
      </div>
      {open && <div className="collapsible__body">{children}</div>}
    </section>
  );
}
