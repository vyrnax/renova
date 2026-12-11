import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useOutletContext } from 'react-router-dom';
import { diffDays } from '@/lib/dates';
import { useUpdateProject, useDeleteProject, useTemplates } from '@/hooks/queries';
import { Card, CardHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { DateInput, Input, Field, Select } from '@/components/ui/input';
import { PageHeader } from '@/components/ui/misc';
import { PROGRESS_MODE, WEIGHT_MODE, PROJECT_STATUS } from '@/lib/dict';
import { supabase } from '@/lib/supabase';
import { friendlyError } from '@/lib/utils';
import type { ProjectRow } from '@/types';
import { alertDialog, confirmDialog } from '@/components/ui/dialog';

/** 项目设置（计划书 3.10）：预算/日期/进度口径/模板追加/危险操作 */
export default function SettingsPage() {
  const { pid = '' } = useParams();
  const { project } = useOutletContext<{ project: ProjectRow }>();
  const isAdmin = project.my_role === 'admin';
  const nav = useNavigate();
  const update = useUpdateProject();
  const del = useDeleteProject();
  const [form, setForm] = useState({
    name: project.name, address: project.address ?? '', total_budget: String(project.total_budget),
    start_date: project.start_date ?? '', expected_end_date: project.expected_end_date ?? '',
    actual_start_date: project.actual_start_date ?? '', actual_end_date: project.actual_end_date ?? '',
  });
  const [storageUsed, setStorageUsed] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const { data: templates } = useTemplates();

  /**
   * 工期天数：含首尾两天，与项目默认口径 include_start_day 一致。
   * 10-12 开工、10-15 完工 = 4 天，不是 date-fns 直接算出来的 3 天。
   * 注意只用于"工期"；"晚几天/提前几天"是日历差，用 diffDays 原值。
   */
  const spanDays = (from: string, to: string) => Math.abs(diffDays(from, to)) + 1;

  useEffect(() => {
    if (!isAdmin) return;
    // Storage 用量：遍历桶统计（文件量小，MVP 够用）
    void (async () => {
      try {
        const { data } = await supabase.storage.from('project-files').list(pid, { limit: 1000 });
        setStorageUsed((data ?? []).length);
      } catch { setStorageUsed(null); }
    })();
  }, [pid, isAdmin]);

  async function save() {
    setErr('');
    try {
      await update.mutateAsync({
        id: pid,
        patch: {
          name: form.name.trim(), address: form.address || null,
          total_budget: Number(form.total_budget) || 0,
          start_date: form.start_date || null, expected_end_date: form.expected_end_date || null,
          actual_start_date: form.actual_start_date || null, actual_end_date: form.actual_end_date || null,
        },
      });
      void alertDialog('已保存');
    } catch (e) { setErr(friendlyError(e)); }
  }

  async function patch(p: Record<string, unknown>) {
    try { await update.mutateAsync({ id: pid, patch: p }); } catch (e) { void alertDialog(friendlyError(e)); }
  }

  return (
    <div>
      <PageHeader title="项目设置" sub={isAdmin ? undefined : '仅管理员可修改'} />
      <div className="space-y-4">
        <Card>
          <CardHeader title="基本信息" />
          <div className="space-y-3">
            <Field label="项目名称"><Input disabled={!isAdmin} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
            <Field label="地址"><Input disabled={!isAdmin} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
            <Field label="总预算（元）"><Input disabled={!isAdmin} type="number" min={0} value={form.total_budget} onChange={(e) => setForm({ ...form, total_budget: e.target.value })} /></Field>
            {/* 计划 vs 实际：装修里这两个几乎永远不一样，并排放才好复盘 */}
            <div className="grid grid-cols-2 gap-3">
              <Field label="预计开工"><DateInput disabled={!isAdmin} value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} /></Field>
              <Field label="预计完工"><DateInput disabled={!isAdmin} value={form.expected_end_date} onChange={(e) => setForm({ ...form, expected_end_date: e.target.value })} /></Field>
              <Field label="实际开工"><DateInput disabled={!isAdmin} value={form.actual_start_date} onChange={(e) => setForm({ ...form, actual_start_date: e.target.value })} /></Field>
              <Field label="实际完工"><DateInput disabled={!isAdmin} value={form.actual_end_date} onChange={(e) => setForm({ ...form, actual_end_date: e.target.value })} /></Field>
            </div>
            {form.actual_start_date && form.actual_end_date && (
              <p className="text-xs text-slate-400">
                实际工期 {spanDays(form.actual_start_date, form.actual_end_date)} 天
                {(() => {
                  if (!form.expected_end_date) return null;
                  // 偏差是"晚了几天的日历差"，不能含首尾，否则正好按期完工也会显示"晚 1 天"
                  const late = diffDays(form.expected_end_date, form.actual_end_date);
                  if (late === 0) return <span> · 与预计一致</span>;
                  return <> · 比预计{late > 0 ? '晚' : '提前'} {Math.abs(late)} 天</>;
                })()}
              </p>
            )}
            {err && <p className="text-sm text-red-500">{err}</p>}
            {isAdmin && <Button onClick={save} disabled={update.isPending}>保存基本信息</Button>}
          </div>
        </Card>

        <Card>
          <CardHeader title="计算口径" />
          <div className="space-y-3">
            <Field label="阶段进度：是否包含开工当天">
              <Select disabled={!isAdmin} value={project.progress_mode} onChange={(e) => void patch({ progress_mode: e.target.value })}>
                {Object.entries(PROGRESS_MODE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
            <p className="text-xs text-slate-400">含开工当天：11-01 开工工期 10 天，11-05 进度 50%；不含则为 40%</p>
            <Field label="总进度算法">
              <Select disabled={!isAdmin} value={project.weight_mode} onChange={(e) => void patch({ weight_mode: e.target.value })}>
                {Object.entries(WEIGHT_MODE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
            <Field label="项目状态">
              <Select disabled={!isAdmin} value={project.status} onChange={(e) => void patch({ status: e.target.value })}>
                {Object.entries(PROJECT_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
          </div>
        </Card>

        {isAdmin && (
          <Card>
            <CardHeader title="从模板追加阶段" />
            <p className="mb-2 text-xs text-slate-400">创建项目已自动生成标准阶段；这里可追加遗漏的阶段或你的自建模板。</p>
            <div className="flex flex-wrap gap-2">
              {templates?.map((t) => (
                <button key={t.id} className="rounded-full border border-slate-200 px-3 py-1.5 text-xs hover:border-primary-500 hover:text-primary-600"
                  onClick={async () => {
                    try {
                      const { error } = await supabase.rpc('instantiate_templates', { p_project: pid, p_template_ids: [t.id] });
                      if (error) throw error;
                      void alertDialog(`已追加阶段「${t.name}」`);
                    } catch (e) { void alertDialog(friendlyError(e)); }
                  }}>
                  + {t.name}
                </button>
              ))}
            </div>
          </Card>
        )}

        {storageUsed !== null && (
          <Card>
            <CardHeader title="存储用量" />
            <p className="text-sm text-slate-500">本阶段对象约 {storageUsed} 个文件（免费桶上限 1GB，图片已自动压缩）</p>
          </Card>
        )}

        {isAdmin && (
          <Card className="border-red-100">
            <CardHeader title={<span className="text-red-500">危险操作</span>} />
            <Button variant="danger" size="sm" disabled={del.isPending} onClick={async () => {
              if (!(await confirmDialog('删除整个项目？所有阶段、明细、支出、图纸将不可恢复', { danger: true, title: '确认删除' }))) return;
              if (!(await confirmDialog('再次确认：真的要删除吗？', { danger: true, title: '确认删除' }))) return;
              void del.mutateAsync(pid).then(() => nav('/projects'));
            }}>删除项目</Button>
          </Card>
        )}
      </div>
    </div>
  );
}