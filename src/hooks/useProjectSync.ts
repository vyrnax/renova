import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { isMock } from '@/lib/mock';
import { useQueryClient } from '@tanstack/react-query';
import { qk } from '@/hooks/queries';
import { scopeKey } from '@/lib/queryScope';

/**
 * 进入项目时的状态同步门（需求26）。
 *
 * 没有后端定时任务，"延期"只能在前端进入项目时算一次。关键在时序：
 * 必须在阶段/仪表盘查询发出【之前】把超期阶段打成 delayed，否则子组件
 * 会先缓存一份"进行中"，一两秒后又跳成"延期"，像数据自己在动。
 *
 * 所以这里在 ready=false 期间让 AppShell 不渲染内容区（子组件不挂载、
 * 不发查询），sync 完成或失败后才放行：
 * - sync 改了状态 -> invalidate 阶段与仪表盘缓存，保证拿到同步后的值；
 * - 只读成员没有 can_edit，sync 会报 FORBIDDEN -> 直接放行，不阻塞浏览。
 * 同一项目本次会话只跑一次（syncedRef 记住 pid），切走再回来不重复。
 */
// key = 作用域 + 项目：换账号后同项目也要重新同步一次，
// 否则上个用户同步过、这个用户直接放行拿到旧状态。
const synced = new Set<string>();
const syncKey = (pid: string) => scopeKey() + ':' + pid;

export function useProjectSyncGate(pid: string): boolean {
  const qc = useQueryClient();
  const [ready, setReady] = useState(() => isMock() || synced.has(syncKey(pid)));

  useEffect(() => {
    if (isMock()) { setReady(true); return; }
    if (synced.has(syncKey(pid))) { setReady(true); return; }
    let cancelled = false;
    setReady(false);
    (async () => {
      try {
        const { data, error } = await supabase.rpc('sync_phase_delayed', { p_project: pid });
        // 有阶段状态被改动：把会过期的缓存作废，子组件挂载时重新查
        if (!error && Number(data) > 0) {
          qc.invalidateQueries({ queryKey: qk.phases(pid) });
          qc.invalidateQueries({ queryKey: qk.dashboard(pid) });
          qc.invalidateQueries({ queryKey: qk.projects });
        }
      } catch { /* 只读或离线：不阻塞，照常渲染 */ }
      if (!cancelled) { synced.add(syncKey(pid)); setReady(true); }
    })();
    return () => { cancelled = true; };
  }, [pid, qc]);

  return ready;
}
