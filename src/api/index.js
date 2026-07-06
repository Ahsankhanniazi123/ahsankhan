import axios from 'axios';

export const api = axios.create();
let apiPort = 5178; // dev:web fallback; real port comes from Electron IPC

// Resolve the embedded server's dynamic port before the app renders
export async function initApi() {
  if (window.medpos?.getApiPort) {
    try {
      const port = await window.medpos.getApiPort();
      if (port) apiPort = port;
    } catch {
      /* fall back to default dev port */
    }
  }
  api.defaults.baseURL = `http://localhost:${apiPort}/api`;
}

export function getApiBase() {
  return `http://localhost:${apiPort}/api`;
}

export function setAuthToken(token) {
  if (token) api.defaults.headers.common.Authorization = `Bearer ${token}`;
  else delete api.defaults.headers.common.Authorization;
}

let currentToken = null;
export function rememberToken(token) {
  currentToken = token;
  setAuthToken(token);
}
export function getToken() {
  return currentToken;
}

// Unwraps { success, data | error } and throws a plain Error with the server message
export async function call(promise) {
  try {
    const res = await promise;
    if (res.data && res.data.success === false) throw new Error(res.data.error || 'Request failed');
    return res.data.data;
  } catch (err) {
    if (err.response?.data?.error) throw new Error(err.response.data.error);
    throw err;
  }
}
