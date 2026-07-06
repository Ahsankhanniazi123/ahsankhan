import { useAuth } from './useAuth';

const ADMIN_ONLY = ['activity_logs', 'settings', 'users'];

/**
 * usePermission('medicines') -> 'full' | 'read_only' | 'none'
 * Admin always gets 'full'; dashboard is open to everyone.
 */
export function usePermission(module) {
  const { user } = useAuth();
  if (!user) return 'none';
  if (user.role === 'admin') return 'full';
  if (module === 'dashboard') return 'full';
  if (ADMIN_ONLY.includes(module)) return 'none';
  return user.permissions?.[module] || 'none';
}

export function useCanWrite(module) {
  return usePermission(module) === 'full';
}
