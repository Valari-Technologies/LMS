import { api, setTokens, clearTokens } from './client';

export async function register({ name, email, password, phoneNumber, dateOfBirth }) {
  const res = await api.post('/auth/register', { name, email, password, phoneNumber, dateOfBirth });
  return res.data;
}

export async function login({ email, password }) {
  const res = await api.post('/auth/login', { email, password });
  setTokens(res.data.data);
  return res.data.data;
}

export async function logout() {
  const refreshToken = localStorage.getItem('refreshToken');
  const accessToken = localStorage.getItem('accessToken');
  try {
    if (refreshToken || accessToken) {
      await api.post('/auth/logout', refreshToken ? { refreshToken } : {});
    }
  } finally {
    clearTokens();
  }
}

export async function verifyEmail(token) {
  const res = await api.get('/auth/verify-email', { params: { token } });
  return res.data;
}

export async function forgotPassword(email) {
  const res = await api.post('/auth/forgot-password', { email });
  return res.data;
}

export async function resetPassword({ token, newPassword }) {
  const res = await api.post('/auth/reset-password', { token, newPassword });
  return res.data;
}

export async function prepareGoogleAuth({ idToken, email, name, picture }) {
  const res = await api.post('/auth/google/prepare', { idToken, email, name, picture });
  return res.data.data;
}

export async function googleLogin({ idToken, email, name, picture, phoneNumber, dateOfBirth }) {
  const res = await api.post('/auth/google', { idToken, email, name, picture, phoneNumber, dateOfBirth });
  setTokens(res.data.data);
  return res.data.data;
}

export async function sendRegisterOtp(email) {
  const res = await api.post('/auth/register-otp/send', { email });
  return res.data.data;
}

export async function verifyRegisterOtp({ name, email, password, otp, phoneNumber, dateOfBirth }) {
  const res = await api.post('/auth/register-otp/verify', { name, email, password, otp, phoneNumber, dateOfBirth });
  setTokens(res.data.data);
  return res.data.data;
}

export async function sendForgotPasswordOtp(email) {
  const res = await api.post('/auth/forgot-password-otp/send', { email });
  return res.data.data;
}

export async function verifyForgotPasswordOtp({ email, otp, newPassword }) {
  const res = await api.post('/auth/forgot-password-otp/verify', { email, otp, newPassword });
  return res.data;
}

export async function sendLoginOtp(email) {
  const res = await api.post('/auth/login-otp/send', { email });
  return res.data.data;
}

export async function verifyLoginOtp({ email, otp }) {
  const res = await api.post('/auth/login-otp/verify', { email, otp });
  setTokens(res.data.data);
  return res.data.data;
}

export async function sendTestEmail(email) {
  const res = await api.post('/auth/test-email', null, { params: { email } });
  return res.data;
}

export async function getCurrentUser() {
  const res = await api.get('/users/me');
  return res.data.data;
}

