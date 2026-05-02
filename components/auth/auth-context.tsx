"use client";

import { createContext, useContext } from "react";

export type ApplyPilotUser = {
  id: string;
  email: string;
  fullName: string | null;
  phone?: string | null;
  avatarUrl?: string | null;
  createdAt?: string | null;
  authMethod?: string | null;
};

export const AuthUserContext = createContext<ApplyPilotUser | null>(null);

export function useAuthUser() {
  return useContext(AuthUserContext);
}
