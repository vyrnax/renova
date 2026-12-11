import { useEffect, useState } from 'react';
import { useUpsertMaterial, useDeleteMaterial, useCategories } from '@/hooks/queries';
import { PROCUREMENT_TYPE, PROCUREMENT_STATUS } from '@/lib/dict';
import { friendlyError } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { DateInput, Field, Input, Select } from '@/components/ui/input';
import { Dialog } from '@/components/ui/dialog';
import { SpaceInput } from '@/components/SpaceInput';
import type { MaterialRow, ProcurementType, ProcurementStatus } from '@/types';
import { confirmDialog } from '@/components/ui/dialog';

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  pid: string;
  phaseId: string;
  material: MaterialRow | null; // null = 新建
}

const EMPTY = {
  name: '', category_id: '', brand_model: '', spec: '', quantity: '', unit: '',
  unit_price: '', budget_amount: '', procurement_type: 'pending' as ProcurementType,
  procurement_status: 'to_select' as ProcurementStatus, supplier: '', supplier_url: '',
  order_date: '', arrival_date: '', install_date: '', counts_in_budget: true, notes: '',
  space: '', lead_time: '', order_deadline: '', is_active: true,
};

/** 明细编辑抽屉：新建/编辑合一；预算金额默认 = 数量 × 单价，可手动覆盖 */
export function MaterialSheet({ open, onOpenChange, pid, phaseId, material }: Props) {
  const [form, setForm] = useState({ ...EMPTY });
  const [err, setErr] = useState('');
  const [touchedBudget, setTouchedBudget] = useState(false);
  const upsert = useUpsertMaterial();
  const del = useDeleteMaterial();
  const { data: categories } = useCategories();
  const selectedCat = categories?.find((c) => c.id === form.category_id) ?? null;

  useEffect(() => {
    if (!open) return;
    setErr(''); setTouchedBudget(!!material);
    setForm(material ? {
      name: material.name, category_id: material.category_id ?? '',
      brand_model: material.brand_model ?? '', spec: material.spec ?? '',
      quantity: material.quantity?.toString() ?? '', unit: material.unit ?? '',
      unit_price: material.unit_price?.toString() ?? '', budget_amount: material.budget_amount?.toString() ?? '',
      procurement_type: material.procurement_type, procurement_status: material.procurement_status,
      supplier: material.supplier ?? '', supplier_url: material.supplier_url ?? '',
      order_date: material.order_date ?? '', arrival_date: material.arrival_date ?? '', install_date: material.install_date ?? '',
      counts_in_budget: material.counts_in_budget, notes: material.notes ?? '',
      space: material.space ?? '', lead_time: material.lead_time ?? '',
      order_deadline: material.order_deadline ?? '', is_active: material.is_active,
    } : { ...EMPTY });
  }, [open, material]);

  const qty = Number(form.quantity) || 0;
  const price = Number(form.unit_price) || 0;
  const autoBudget = qty * price;
  const shownBudget = touchedBudget ? form.budget_amount : (autoBudget ? autoBudget.toFixed(2) : form.budget_amount);

  async function save() {
    if (!form.name.trim()) { setErr('请填写名称'); return; }
    setErr('');
    try {
      await upsert.mutateAsync({
        id: material?.id, project_id: pid, phase_id: phaseId,
        name: form.name.trim(), category_id: form.category_id || null,
        brand_model: form.brand_model || null, spec: form.spec || null,
        quantity: qty || null, unit: form.unit || null, unit_price: price || null,
        budget_amount: Number(shownBudget) || 0,
        procurement_type: form.procurement_type, procurement_status: form.procurement_status,
        supplier: form.supplier || null, supplier_url: form.supplier_url || null,
        order_date: form.order_date || null, arrival_date: form.arrival_date || null, install_date: form.install_date || null,
        counts_in_budget: form.counts_in_budget, notes: form.notes || null,
        is_active: form.is_active,
        sort_order: material?.sort_order ?? 0,
      } as never);
      onOpenChange(false);
    } catch (e) { setErr(friendlyError(e)); }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={material ? '编辑明细' : '添加明细'}>
      <div className="space-y-4">
        <Field label="名称"><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="如：客厅地砖 800×800" autoFocus /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="类别">
            <Select value={form.category_id} onChange={(e) => setForm({ ...form, category_id: e.target.value })}>
              <option value="">未分类</option>
              {categories?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="品牌型号"><Input value={form.brand_model} onChange={(e) => setForm({ ...form, brand_model: e.target.value })} placeholder="如：马可波罗" /></Field>
        </div>
        {selectedCat?.guidance && (
          <div className="rounded-xl border border-primary-100 bg-primary-50/60 px-3 py-2.5">
            <p className="text-[11px] font-medium tracking-wide text-primary-700">
              {selectedCat.name} · 选购要点
            </p>
            <p className="mt-1 text-xs leading-5 text-stone-600">{selectedCat.guidance}</p>
          </div>
        )}

        <Field label="规格 / 尺寸"><Input value={form.spec} onChange={(e) => setForm({ ...form, spec: e.target.value })} placeholder="如：800×800mm 哑光" /></Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="数量"><Input type="number" min={0} step="0.01" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} /></Field>
          <Field label="单位"><Input value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="片/个/㎡" /></Field>
          <Field label="单价"><Input type="number" min={0} step="0.01" value={form.unit_price} onChange={(e) => setForm({ ...form, unit_price: e.target.value })} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="采购归属">
            <Select value={form.procurement_type} onChange={(e) => setForm({ ...form, procurement_type: e.target.value as ProcurementType })}>
              {Object.entries(PROCUREMENT_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="采购状态">
            <Select value={form.procurement_status} onChange={(e) => setForm({ ...form, procurement_status: e.target.value as ProcurementStatus })}>
              {Object.entries(PROCUREMENT_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
        </div>
        <Field label="预算金额（元）">
          <Input type="number" min={0} step="0.01" value={shownBudget}
            onChange={(e) => { setTouchedBudget(true); setForm({ ...form, budget_amount: e.target.value }); }} />
          {!touchedBudget && autoBudget > 0 && <p className="mt-1 text-xs text-slate-400">自动 = 数量 × 单价，可直接修改覆盖</p>}
        </Field>
        <SpaceInput value={form.space} onChange={(v) => setForm({ ...form, space: v })} />

        <div className="grid grid-cols-2 gap-3">
          <Field label="预计交期">
            <Input value={form.lead_time} onChange={(e) => setForm({ ...form, lead_time: e.target.value })} placeholder="如：定制 45 天" />
          </Field>
          <Field label="最晚下单日">
            <DateInput value={form.order_deadline} onChange={(e) => setForm({ ...form, order_deadline: e.target.value })} />
          </Field>
        </div>
        {form.order_deadline && (
          <p className="-mt-2 text-xs text-slate-400">过了这天还没下单，仪表盘会提醒你影响工期</p>
        )}

        <Field label="商家 / 链接"><Input value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })} placeholder="店名或购买链接" /></Field>
        <div className="grid grid-cols-3 gap-3">
          <Field label="下单日"><DateInput value={form.order_date} onChange={(e) => setForm({ ...form, order_date: e.target.value })} /></Field>
          <Field label="到货日"><DateInput value={form.arrival_date} onChange={(e) => setForm({ ...form, arrival_date: e.target.value })} /></Field>
          <Field label="安装日"><DateInput value={form.install_date} onChange={(e) => setForm({ ...form, install_date: e.target.value })} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.counts_in_budget} onChange={(e) => setForm({ ...form, counts_in_budget: e.target.checked })} />
            计入预算（甲供/赠品可取消勾选）
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
            启用（不买就先关掉）
          </label>
        </div>
        {!form.is_active && (
          <p className="-mt-2 text-xs leading-5 text-slate-400">
            停用后这条不进预算、待办、风险与超支判定，随时可以再打开；
            已经付过的钱仍会保留在总支出里。
          </p>
        )}
        <Field label="备注"><Input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>

        {material && Number(material.actual_amount) > 0 && (
          <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500">
            实际已支出 <b className="text-slate-700">¥{material.actual_amount}</b>（来自关联流水，不可手改）。差额：
            <b className={material.is_over_budget ? 'text-red-500' : 'text-emerald-600'}> ¥{material.budget_diff}</b>
          </p>
        )}

        {err && <p className="text-sm text-red-500">{err}</p>}
        <div className="flex gap-2">
          {material && (
            <Button variant="danger" onClick={async () => {
              if (!(await confirmDialog('删除该明细？关联支出流水会保留但解除关联', { danger: true, title: '确认删除' }))) return;
              void del.mutateAsync({ id: material.id, projectId: pid }).then(() => onOpenChange(false));
            }}>删除</Button>
          )}
          <Button className="flex-1" onClick={save} disabled={upsert.isPending}>{upsert.isPending ? '保存中…' : '保存'}</Button>
        </div>
      </div>
    </Dialog>
  );
}