import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, setAuthToken, setUnauthorizedHandler } from '../services/api';
import type { User } from '../types';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (fullName: string, email: string, password: string, organization: string) => Promise<void>;
  startDemoSession: () => Promise<void>;
  refreshUser: () => Promise<void>;
  updateUserLocal: (u: User) => void;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(false);

  const logout = useCallback(() => {
    setAuthToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setAuthToken(null);
      setUser(null);
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    setLoading(true);
    try {
      const res = await apiRequest<{ access_token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setAuthToken(res.access_token);
      setUser(res.user);
    } finally {
      setLoading(false);
    }
  }, []);

  const register = useCallback(
    async (fullName: string, email: string, password: string, organization: string) => {
      setLoading(true);
      try {
        const res = await apiRequest<{ access_token: string; user: User }>('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            full_name: fullName,
            email,
            password,
            organization,
          }),
        });
        setAuthToken(res.access_token);
        setUser(res.user);
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const startDemoSession = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ access_token: string; user: User }>('/api/auth/demo-session', {
        method: 'POST',
      });
      setAuthToken(res.access_token);
      setUser(res.user);
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshUser = useCallback(async () => {
    const res = await apiRequest<{ user: User }>('/api/auth/me');
    setUser(res.user);
  }, []);

  const updateUserLocal = useCallback((u: User) => {
    setUser(u);
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, loading, login, register, startDemoSession, refreshUser, updateUserLocal, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
