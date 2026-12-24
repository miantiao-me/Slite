import { create } from 'zustand'

import type { AuthMethod, VerifyResponse } from '@/types'

interface AuthState {
  authMethod: AuthMethod | null
  userID: string | null
  userEmail: string | null
  displayName: string | null
  accessEnabled: boolean
  accessLogoutUrl: string | null
  isAdmin: boolean
  disableOg: boolean
  redirectWithQuery: boolean
  verified: boolean
  setAuthSession: (response: VerifyResponse) => void
  clearAuthSession: () => void
}

export const useAuthStore = create<AuthState>((set) => ({
  authMethod: null,
  userID: null,
  userEmail: null,
  displayName: null,
  accessEnabled: false,
  accessLogoutUrl: null,
  isAdmin: false,
  disableOg: false,
  redirectWithQuery: false,
  verified: false,

  setAuthSession(response) {
    set({
      authMethod: response.authMethod,
      userID: response.userID,
      userEmail: response.userEmail,
      displayName: response.displayName ?? null,
      accessEnabled: response.accessEnabled,
      accessLogoutUrl: response.accessLogoutUrl ?? null,
      isAdmin: response.isAdmin,
      disableOg: response.disableOg,
      redirectWithQuery: response.redirectWithQuery,
      verified: true,
    })
  },

  clearAuthSession() {
    set({
      authMethod: null,
      userID: null,
      userEmail: null,
      displayName: null,
      accessEnabled: false,
      accessLogoutUrl: null,
      isAdmin: false,
      disableOg: false,
      redirectWithQuery: false,
      verified: false,
    })
  },
}))
