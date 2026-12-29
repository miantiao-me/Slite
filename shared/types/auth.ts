export type AuthMethod = 'site-token' | 'access-user' | 'access-service'

export interface VerifyResponse {
  name: string
  url: string
  authMethod: AuthMethod
  userID: string
  userEmail: string
  displayName?: string
  accessEnabled: boolean
  accessLogoutUrl?: string
  isAdmin: boolean
  disableOg: boolean
  redirectWithQuery: boolean
}
