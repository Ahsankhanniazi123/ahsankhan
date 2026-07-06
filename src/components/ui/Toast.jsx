import { createContext, useContext, useState, useCallback, useRef } from 'react';
import { CheckCircle2, XCircle, Info, X } from 'lucide-react';

const ToastContext = createContext(null);

const STYLES = {
  success: { border: 'border-green-500', icon: <CheckCircle2 size={18} className="text-green-500" /> },
  error: { border: 'border-red-500', icon: <XCircle size={18} className="text-red-500" /> },
  info: { border: 'border-blue-500', icon: <Info size={18} className="text-blue-500" /> }
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const idRef = useRef(0);

  const push = useCallback((type, message) => {
    const id = ++idRef.current;
    setToasts((t) => [...t, { id, type, message }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4000);
  }, []);

  const remove = (id) => setToasts((t) => t.filter((x) => x.id !== id));

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="fixed bottom-4 right-4 z-[100] space-y-2 no-print">
        {toasts.map((t) => {
          const s = STYLES[t.type] || STYLES.info;
          return (
            <div key={t.id} className={`flex items-start gap-2 bg-white shadow-lg rounded-lg border-l-4 ${s.border} px-4 py-3 w-80`}>
              {s.icon}
              <div className="text-sm text-slate-700 flex-1 break-words">{t.message}</div>
              <button onClick={() => remove(t.id)} className="text-slate-400 hover:text-slate-600">
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToastContext() {
  return useContext(ToastContext);
}
