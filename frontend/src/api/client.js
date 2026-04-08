import axios from 'axios';

const resolveApiBaseUrl = () => {
  const envUrl = import.meta.env.VITE_API_URL;
  if (envUrl && String(envUrl).trim()) {
    return envUrl;
  }

  const configuredPort = localStorage.getItem('api_port');
  if (configuredPort && String(configuredPort).trim()) {
    return `http://localhost:${configuredPort}/api`;
  }

  return 'http://localhost:8000/api';
};

const getAlternateLocalBaseUrl = (baseURL) => {
  if (!baseURL) return null;
  const match = baseURL.match(/^(https?:\/\/)(localhost|127\.0\.0\.1):(\d+)(\/api)?/i);
  if (!match) return null;

  const protocol = match[1];
  const host = match[2];
  const port = match[3];
  const altPort = port === '8000' ? '1200' : port === '1200' ? '8000' : null;
  if (!altPort) return null;
  return `${protocol}${host}:${altPort}/api`;
};

const saveApiPortFromBaseUrl = (baseURL) => {
  const match = baseURL?.match(/:(\d+)\/api$/i);
  if (!match) return;
  localStorage.setItem('api_port', match[1]);
};

const api = axios.create({
  baseURL: resolveApiBaseUrl(),
  headers: {
    'Content-Type': 'application/json',
  },
});

// Add a request interceptor to include the JWT token
api.interceptors.request.use(
  (config) => {
    // Keep base URL in sync with runtime env/local configuration.
    config.baseURL = resolveApiBaseUrl();

    const token = localStorage.getItem('access_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Add a response interceptor to handle token refresh or logout on 401
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    if (!error.response && originalRequest && !originalRequest._retryNetwork) {
      originalRequest._retryNetwork = true;
      const altBase = getAlternateLocalBaseUrl(resolveApiBaseUrl());
      if (altBase) {
        try {
          originalRequest.baseURL = altBase;
          const response = await api(originalRequest);
          saveApiPortFromBaseUrl(altBase);
          return response;
        } catch (altError) {
          // fall through to regular error handling
        }
      }
    }
    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;
      const refreshToken = localStorage.getItem('refresh_token');
      if (refreshToken) {
        try {
          const baseURL = resolveApiBaseUrl();
          let response;
          try {
            response = await axios.post(`${baseURL}/accounts/refresh/`, {
              refresh: refreshToken,
            });
          } catch (primaryError) {
            if (primaryError?.response?.status === 404) {
              response = await axios.post(`${baseURL}/accounts/token/refresh/`, {
                refresh: refreshToken,
              });
            } else {
              throw primaryError;
            }
          }
          localStorage.setItem('access_token', response.data.access);
          api.defaults.headers.common['Authorization'] = `Bearer ${response.data.access}`;
          originalRequest.baseURL = baseURL;
          originalRequest.headers = {
            ...originalRequest.headers,
            Authorization: `Bearer ${response.data.access}`,
          };
          return api(originalRequest);
        } catch (refreshError) {
          // Refresh token expired, logout user
          localStorage.removeItem('access_token');
          localStorage.removeItem('refresh_token');
          window.location.href = '/login';
        }
      }
    }
    return Promise.reject(error);
  }
);

export default api;
