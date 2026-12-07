import { useEffect, useState } from 'react';
import type { AccountWorkspace } from '../components/AccountWorkspace';
import { fetchOwnedDeviceLatest } from '../services/ownedDevices';
import { appendHistory, mergeArchivedTelemetry, normalizeTelemetry, type HistoryPoint, type Telemetry } from '../utils/telemetry';

type Snapshot = { boardId: string; current: Telemetry | null; history: HistoryPoint[]; error: string | null };

export function useWorkspaceTelemetry(workspace: AccountWorkspace | null, boardId?: string | null, focused = true) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  useEffect(() => {
    if (!workspace || !focused || !boardId) return;
    const controller = new AbortController();
    async function refresh() {
      try {
        const { latest, serverTimeMs, recent = [] } = await fetchOwnedDeviceLatest(boardId!, controller.signal, true, workspace!);
        const current = latest ? normalizeTelemetry(latest, boardId!, 'cloud', Date.now(), serverTimeMs) : null;
        if (!controller.signal.aborted) setSnapshot({
          boardId: boardId!, current, history: current ? mergeArchivedTelemetry(appendHistory([], current), recent, current) : [], error: null,
        });
      } catch (error) {
        if (!controller.signal.aborted) setSnapshot(previous => ({
          boardId: boardId!, current: previous?.boardId === boardId ? previous?.current ?? null : null,
          history: previous?.boardId === boardId ? previous?.history ?? [] : [],
          error: error instanceof Error ? error.message : 'Could not load device readings.',
        }));
      }
    }
    void refresh();
    const timer = setInterval(refresh, 30_000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [workspace, boardId, focused]);
  const data = snapshot?.boardId === boardId ? snapshot : null;
  return { current: data?.current ?? null, history: data?.history ?? [], error: data?.error ?? null,
    loading: Boolean(workspace && boardId && !data) };
}
