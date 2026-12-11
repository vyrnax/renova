import { useEffect, useState } from 'react';
import { useUpsertExpense, useCategories, usePhases } from '@/hooks/queries';
import { PAYMENT_METHOD } from '@/lib/dict';
import { today } from '@/lib/dates';
import { friendlyError } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { DateInput, Field, Input, Select } from '@/components/ui/input';
import { Dialog } from '@/components/ui/dialog';
import { SpaceInput } from '@/components/SpaceInput';
import type { Expense, MaterialRow } from '@/types';

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  pid: string;
  expense?: Expense | null;
  /** 从明细行「记一笔」进入：预关联 material/phase */
  presetMaterial?: MaterialRow | null;
}

/** 支出流水编辑抽屉：金额必填，其余尽量省事（默认今天、默认微信） */
export function ExpenseSheet({ open, onOpenChange, pid, expense, presetMaterial }: Props) {
  const [form, setForm] = useState({
    title: '', amount: '', paid_date: today(), category_id: '',
    payment_method: 'wechat', supplier: '', phase_id: '', material_id: '', notes: '',
    space: '', is_adjustment: false,
  });
  const [err, setErr] = useState('');
  const upsert = useUpsertExpense();
  const { data: categories } = useCategories();
  const { data: phases } = usePhases(pid || null);

  useEffect(() => {
    if (!open) return;
    setErr('');
    if (expense) {
      setForm({
        title: expense.title, amount: String(expense.amount), paid_date: expense.paid_date,
        category_id: expense.category_id ?? '', payment_method: expense.payment_method,
        supplier: expense.supplier ?? '', phase_id: expense.phase_id ?? '',
        material_id: expense.material_id ?? '', notes: expense.notes ?? '',
        space: expense.space ?? '', is_adjustment: expense.is_adjustment,
      });
    } else if (presetMaterial) {
      setForm((f) => ({
        ...f,
        title: presetMaterial.name,
        amount: presetMaterial.actual_amount > 0 ? String(presetMaterial.actual_amount) : String(presetMaterial.budget_amount || ''),
        category_id: presetMaterial.category_id ?? '',
        phase_id: presetMaterial.phase_id, material_id: presetMaterial.id,
      }));
    } else {
      setForm((f) => ({ ...f, title: '', amount: '', paid_date: today(), material_id: '', notes: '' }));
    }
  }, [open, expense, presetMaterial]);

  async function save() {
    const amount = Number(form.amount);
    if (!form.title.trim()) { setErr('请填写支出标题'); return; }
    if (!(amount > 0)) { setErr('金额必须大于 0'); return; }
    setErr('');
    try {
      await upsert.mutateAsync({
        id: expense?.id, project_id: pid,
        title: form.title.trim(), amount, paid_date: form.paid_date,
        category_id: form.category_id || null,
        payment_method: form.payment_method as Expense['payment_method'],
        supplier: form.supplier || null,
        phase_id: form.phase_id || null, material_id: form.material_id || null,
        notes: form.notes || null,
        space: form.space || null, is_adjustment: form.is_adjustment,
      });
      onOpenChange(false);
    } catch (e) { setErr(friendlyError(e)); }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={expense ? '编辑支出' : '记一笔支出'}>
      <div className="space-y-4">
        <Field label="标题"><Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="如：厨房墙砖货款" autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="金额（元）"><Input type="number" min={0.01} step="0.01" inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
          <Field label="日期"><DateInput value={form.paid_date} onChange={(e) => setForm({ ...form, paid_date: e.target.value })} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="类别">
            <Select value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })}>
              <option value="">未分类</option>
              {categories?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="支付方式">
            <Select value={form.payment_method} onChange={(e) => setForm({ ...form, payment_method: e.target.value })}>
              {Object.entries(PAYMENT_METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="关联阶段（选填）">
            <Select value={form.phase_id} onChange={(e) => setForm({ ...form, phase_id: e.target.value })}>
              <option value="">不关联</option>
              {phases?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
          <Field label="商家"><Input value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })} /></Field>
        </div>
        <SpaceInput value={form.space} onChange={(v) => setForm({ ...form, space: v })} />

        <label className="flex items-start gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-sm">
          <input type="checkbox" className="mt-0.5" checked={form.is_adjustment}
            onChange={(e) => setForm({ ...form, is_adjustment: e.target.checked })} />
          <span>
            合同外增项
            <span className="block text-xs text-slate-400">勾选后单独汇总，用来盯"钱是怎么多出去的"</span>
          </span>
        </label>

        <Field label="备注"><Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
        {presetMaterial && <p className="text-xs text-primary-600">将关联到明细「{presetMaterial.name}」，计入其实际支出</p>}
        {err && <p className="text-sm text-red-500">{err}</p>}
        <Button className="w-full" onClick={save} disabled={upsert.isPending}>{upsert.isPending ? '保存中…' : '保存'}</Button>
      </div>
    </Dialog>
  );
}