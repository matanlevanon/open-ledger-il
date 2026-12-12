import { type ReactNode, createContext, useContext } from 'react';
import type { Role } from '../api/client';

/** The signed-in user's role, read from GET /api/me by the app shell. Undefined until it loads. */
const RoleContext = createContext<Role | undefined>(undefined);

export function RoleProvider({ value, children }: { value: Role | undefined; children: ReactNode }) {
  return <RoleContext.Provider value={value}>{children}</RoleContext.Provider>;
}

export function useRole(): Role | undefined {
  return useContext(RoleContext);
}
