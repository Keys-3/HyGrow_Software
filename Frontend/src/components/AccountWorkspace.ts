import { createContext, useContext } from 'react';

export interface AccountWorkspace {
  actorId: string;
  deviceSelections?: Map<string, string>;
  aiHistory?: {
    conversations: { id: string; title: string; updatedAt?: string }[];
    loading: boolean;
    error?: string;
    retry: () => void;
  };
  account: { id: string; name: string; email: string; role: 'farmer' | 'customer'; sensors?: Record<string, boolean> };
}

export const AccountWorkspaceContext = createContext<AccountWorkspace | null>(null);
export const useAccountWorkspace = () => useContext(AccountWorkspaceContext);
