import axios from 'axios';

let abortController = new AbortController();

const rawBaseUrl = String(
  import.meta.env.VITE_API_BASE_URL || 'https://sorabyte-erp.onrender.com/api'
)
  .trim()
  .replace(/\/+$/, '');
const normalizedBaseUrl = /\/api$/i.test(rawBaseUrl)
  ? rawBaseUrl
  : `${rawBaseUrl}/api`;

const api = axios.create({
  baseURL: normalizedBaseUrl,
  timeout: 20000,
  headers: {
    'Content-Type': 'application/json',
  },
});

export const cancelAllPendingRequests = () => {
  abortController.abort();
  abortController = new AbortController();
};

// Request interceptor: attach JWT token and cancellation signal
api.interceptors.request.use(
  (config) => {
    if (!config.signal) {
      config.signal = abortController.signal;
    }
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor: handle cancellations and revoked/expired 401 sessions
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (axios.isCancel(error) || error.name === 'CanceledError' || error.name === 'AbortError') {
      return Promise.reject(error);
    }

    const status = error?.response?.status;
    const reqUrl = String(error?.config?.url || '');
    const isAuthCall =
      reqUrl.includes('/auth/login') ||
      reqUrl.includes('/auth/logout') ||
      reqUrl.includes('/auth/offline');

    if (status === 401 && !isAuthCall && typeof window !== 'undefined') {
      const hadToken = Boolean(localStorage.getItem('token'));
      if (hadToken) {
        window.dispatchEvent(new CustomEvent('lfes:session-expired'));
      }
    }

    return Promise.reject(error);
  }
);

export default api;
