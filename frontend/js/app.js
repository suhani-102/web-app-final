// Shared utilities for all frontend pages

const API_BASE = '/api';

function getToken() {
  return localStorage.getItem('token');
}

function getUser() {
  const data = localStorage.getItem('user');
  return data ? JSON.parse(data) : null;
}

function setAuth(token, user) {
  localStorage.setItem('token', token);
  localStorage.setItem('user', JSON.stringify(user));
}

function clearAuth() {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
}

function logout() {
  clearAuth();
  window.location.href = '/index.html';
}

async function apiCall(endpoint, options = {}) {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const response = await fetch(API_BASE + endpoint, {
    ...options,
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  });

  if (response.status === 401) {
    clearAuth();
    window.location.href = '/index.html';
    return;
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Request failed: ${response.status}`);
  }
  return data;
}

async function apiUpload(endpoint, file) {
  const token = getToken();
  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch(API_BASE + endpoint, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${token}` },
    body: formData,
  });

  if (response.status === 401) {
    clearAuth();
    window.location.href = '/index.html';
    return;
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || `Upload failed: ${response.status}`);
  }
  return data;
}

async function apiDownload(endpoint, fallbackName) {
  const token = getToken();
  const response = await fetch(API_BASE + endpoint, {
    headers: { 'Authorization': `Bearer ${token}` },
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || 'Download failed');
  }

  const blob = await response.blob();
  const disposition = response.headers.get('Content-Disposition');
  let filename = fallbackName || 'download.pdf';
  if (disposition) {
    const match = disposition.match(/filename="?(.+?)"?$/);
    if (match) filename = match[1];
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// Redirect helpers
function requireAuth(requiredRole) {
  const user = getUser();
  if (!user || !getToken()) {
    window.location.href = '/index.html';
    return null;
  }
  if (requiredRole && user.role !== requiredRole) {
    // Redirect to correct dashboard
    window.location.href = user.role === 'teacher'
      ? '/pages/teacher-dashboard.html'
      : '/pages/student-dashboard.html';
    return null;
  }
  return user;
}

function redirectToDashboard(user) {
  window.location.href = user.role === 'teacher'
    ? '/pages/teacher-dashboard.html'
    : '/pages/student-dashboard.html';
}

// Helpers
function initials(name) {
  return name.split(' ').map(p => p[0]).slice(0, 2).join('').toUpperCase();
}

function formatDate(dateStr) {
  return new Date(dateStr).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric'
  });
}

function todayStr() {
  return new Date().toISOString().split('T')[0];
}

function percentageClass(pct) {
  if (pct >= 75) return 'success';
  if (pct >= 50) return 'warning';
  return 'danger';
}

// Render navbar
function renderNavbar(user) {
  return `
    <nav class="navbar">
      <div class="navbar-brand">📋 Attendance</div>
      <div class="navbar-user">
        <div class="avatar">${initials(user.name)}</div>
        <div>
          <div style="font-weight:500">${user.name}</div>
          <span class="badge badge-${user.role}">${user.role}</span>
        </div>
        <button class="btn btn-secondary" onclick="logout()">Logout</button>
      </div>
    </nav>
  `;
}
