import { useState } from 'react';
import { Cross, KeyRound } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';

export default function Login({ forceChange = false }) {
  const { login, changePassword, logout } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [current, setCurrent] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submitLogin = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await login(username, password);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const submitChange = async (e) => {
    e.preventDefault();
    setError('');
    if (newPassword !== confirm) {
      setError('New passwords do not match');
      return;
    }
    setBusy(true);
    try {
      await changePassword(current, newPassword);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-sidebar flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-8">
        <div className="flex flex-col items-center mb-6">
          <div className="w-14 h-14 rounded-2xl bg-primary text-white flex items-center justify-center mb-3">
            {forceChange ? <KeyRound size={26} /> : <Cross size={26} />}
          </div>
          <h1 className="text-2xl font-bold text-slate-800">MedPOS</h1>
          <p className="text-sm text-slate-500 mt-1">
            {forceChange ? 'Set a new password to continue' : 'Pharmacy POS & Management'}
          </p>
        </div>

        {error && <div className="mb-4 text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</div>}

        {!forceChange ? (
          <form onSubmit={submitLogin} className="space-y-4">
            <div>
              <label className="label">Username</label>
              <input className="input" placeholder="Enter username" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus />
            </div>
            <div>
              <label className="label">Password</label>
              <input className="input" type="password" placeholder="Enter password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <button className="btn-primary w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign In'}</button>
          </form>
        ) : (
          <form onSubmit={submitChange} className="space-y-4">
            <div>
              <label className="label">Current password</label>
              <input className="input" type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoFocus />
            </div>
            <div>
              <label className="label">New password</label>
              <input className="input" type="password" placeholder="At least 6 characters" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
            </div>
            <div>
              <label className="label">Confirm new password</label>
              <input className="input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            </div>
            <button className="btn-primary w-full" disabled={busy}>{busy ? 'Saving…' : 'Change Password'}</button>
            <button type="button" className="btn-ghost w-full" onClick={logout}>Back to login</button>
          </form>
        )}
      </div>
    </div>
  );
}
