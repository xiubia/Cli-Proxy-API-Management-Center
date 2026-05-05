import { apiClient } from './client';
import { normalizeServerStatus, type NormalizedServerStatus } from '@/utils/serverStatus';

export const serverStatusApi = {
  getStatus: async (): Promise<NormalizedServerStatus> => {
    const data = await apiClient.get<unknown>('/server-status');
    return normalizeServerStatus(data);
  },
};
