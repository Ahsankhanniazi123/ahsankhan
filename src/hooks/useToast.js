import { useToastContext } from '../components/ui/Toast';

/**
 * const toast = useToast();
 * toast.success('Saved'); toast.error('Failed'); toast.info('Heads up');
 */
export function useToast() {
  const push = useToastContext();
  return {
    success: (msg) => push('success', msg),
    error: (msg) => push('error', msg),
    info: (msg) => push('info', msg)
  };
}
