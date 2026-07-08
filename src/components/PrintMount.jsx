import { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';

/**
 * Renders its children into a <div class="print-portal"> appended directly to
 * <body>, so printable content escapes any modal / overflow ancestors that
 * would otherwise be hidden (the Modal wrapper is `no-print` → display:none) or
 * clip a tall invoice. Hidden on screen; shown only when printing (see index.css).
 */
export default function PrintMount({ children }) {
  const [el] = useState(() => {
    const d = document.createElement('div');
    d.className = 'print-portal';
    return d;
  });
  useEffect(() => {
    document.body.appendChild(el);
    return () => { document.body.removeChild(el); };
  }, [el]);
  return createPortal(children, el);
}
