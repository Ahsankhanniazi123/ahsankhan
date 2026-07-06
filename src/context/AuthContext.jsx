import { createContext, useContext, useState, useCallback } from 'react';
import { api, call, rememberToken } from '../api';

const AuthContext = createContext(null);

// Session lives in memory only — closing the app logs you out.
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);

  const login = useCallback(async (username, password) => {
    const data = await call(api.post('/auth/login', { username, password }));
    rememberToken(data.token);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } catch {
      /* session is being discarded anyway */
    }
    rememberToken(null);
    setUser(null);
  }, []);

  const changePassword = useCallback(async (currentPassword, newPassword) => {
    await call(api.post('/auth/change-password', { currentPassword, newPassword }));
    setUser((u) => (u ? { ...u, mustChangePassword: false } : u));
  }, []);

  return (
    <AuthContext.Provider value={{ user, login, logout, changePassword }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuthContext() {
  return useContext(AuthContext);
}
