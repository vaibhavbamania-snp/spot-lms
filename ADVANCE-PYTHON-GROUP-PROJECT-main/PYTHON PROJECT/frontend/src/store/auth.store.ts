'use client';

import { create } from 'zustand';
import { apiFetch, setAccessToken } from '@/lib/api';
import { disconnectSocket } from '@/lib/socket';

export type UserRole = 'STUDENT' | 'TEACHER' | 'ADMIN';

export interface UserSession {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: string;
  permissions?: string[];
  studentId?: string;
  rollNumber?: string;
  teacherId?: string;
  employeeId?: string;
  department?: string;
  course?: { id: string; code: string; name: string } | null;
}

interface AuthState {
  user: UserSession | null;
  loading: boolean;
  initialized: boolean;
  hydrate: () => Promise<void>;
  loginStudent: (payload: { rollNumber: string; email: string; password: string }) => Promise<UserSession>;
  loginStaff: (payload: { email: string; password: string; role?: 'TEACHER' | 'ADMIN' }) => Promise<UserSession>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  loading: false,
  initialized: false,

  hydrate: async () => {
    set({ loading: true });
    try {
      const data = await apiFetch<{
        user: {
          id: string;
          email: string;
          fullName: string;
          role: UserRole;
          status: string;
          permissions?: string[];
          studentProfile?: { id: string; rollNumber: string; course?: { id: string; code: string; name: string } | null };
          teacherProfile?: { id: string; employeeId: string; department: string };
        };
      }>('/auth/me');
      const u = data.user;
      set({
        user: {
          id: u.id,
          email: u.email,
          fullName: u.fullName,
          role: u.role,
          status: u.status,
          permissions: u.permissions,
          studentId: u.studentProfile?.id,
          rollNumber: u.studentProfile?.rollNumber,
          course: u.studentProfile?.course,
          teacherId: u.teacherProfile?.id,
          employeeId: u.teacherProfile?.employeeId,
          department: u.teacherProfile?.department,
        },
        initialized: true,
        loading: false,
      });
    } catch {
      setAccessToken(null);
      set({ user: null, initialized: true, loading: false });
    }
  },

  loginStudent: async (payload) => {
    const res = await apiFetch<{ accessToken: string; user: UserSession }>('/auth/login/student', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    disconnectSocket();
    setAccessToken(res.accessToken);
    set({ user: res.user, initialized: true });
    return res.user;
  },

  loginStaff: async (payload) => {
    const res = await apiFetch<{ accessToken: string; user: UserSession }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    disconnectSocket();
    setAccessToken(res.accessToken);
    set({ user: res.user, initialized: true });
    return res.user;
  },

  logout: async () => {
    await apiFetch('/auth/logout', { method: 'POST' }).catch(() => {});
    setAccessToken(null);
    disconnectSocket();
    set({ user: null, initialized: true });
  },
}));
