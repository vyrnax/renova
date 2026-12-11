import { useEffect, useRef, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { Camera, Plus, Trash2, Image as ImageIcon, ImageOff } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useSiteLogs, useUpsertSiteLog, useDeleteSiteLog, usePhases, useInvalidate, qk } from '@/hooks/queries';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { compressImage } from '@/lib/image';
import { friendlyError } from '@/lib/utils';
import { today } from '@/lib/dates';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { DateInput, Field, Select, Textarea } from '@/components/ui/input';
import { Dialog } from '@/components/ui/dialog';
import { PageHeader, EmptyState, Skeleton } from '@/components/ui/misc';
import { SpaceInput } from '@/components/SpaceInput';
import type { ProjectRow, SiteLog, ProjectFile } from '@/types';
import { alertDialog, confirmDialog } from '@/components/ui/dialog';

/** 某条现场记录名下的照片 */
function useLogPhotos(pid: string | null) {
  return useQuery({
    queryKey: [...qk.files(pid ?? ''), 'site-log'],
    enabled: !!pid,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('project_files').select('*').eq('project_id', pid!).not('site_log_id', 'is', null);
      if (error) throw error;
      return (data ?? []) as ProjectFile[];
    },
  });
}

/** 现场记录：今天做了什么、发现什么问题，配照片留证（吸收筑记"记录"模块） */
export default function RecordsPage() {
  const { pid = '' } = useParams();
  const { project } = useOutletContext<{ project: ProjectRow }>();
  const canEdit = project.my_role === 'admin' || project.my_role === 'editor';
  const { data: logs, isLoading } = useSiteLogs(pid || null);
  const { data: photos } = useLogPhotos(pid || null);
  const { data: phases } = usePhases(pid || null);
  const inv = useInvalidate();
  const qc = useQueryClient();
  const upsert = useUpsertSiteLog();
  const del = useDeleteSiteLog();

  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ content: '', phase_id: '', space: '', log_date: today() });
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  async function save() {
    if (!form.content.trim()) { setErr('写点什么吧'); return; }
    setErr('');
    try {
      // 这里用裸插入而非 mutation hook：需要先拿到新记录 id 才能把照片挂上去
      const { data: created, error } = await supabase
        .from('site_logs')
        .insert({
          project_id: pid, phase_id: form.phase_id || null, space: form.space || null,
          log_date: form.log_date, content: form.content.trim(),
          created_by: (await supabase.auth.getUser()).data.user?.id,
        })
        .select('id').single();
      if (error) throw error;

      // 照片挂到这条记录下（复用压缩 + 私有桶链路）
      for (const f of pendingFiles) {
        setBusy(`上传 ${f.name}`);
        const c = await compressImage(f);
        const ext = (c.name.split('.').pop() ?? 'jpg').toLowerCase();
        const path = `${pid}/${form.phase_id || 'general'}/log/${crypto.randomUUID()}.${ext}`;
        const { error: ue } = await supabase.storage.from('project-files').upload(path, c, { contentType: c.type || 'image/jpeg' });
        if (ue) { void alertDialog(friendlyError(ue)); continue; }
        await supabase.from('project_files').insert({
          project_id: pid, phase_id: form.phase_id || null, site_log_id: created.id,
          file_type: 'site_photo', storage_path: path, file_name: f.name,
          mime_type: c.type, size_bytes: c.size,
          uploaded_by: (await supabase.auth.getUser()).data.user?.id,
        });
      }
      setBusy(''); setPendingFiles([]); setForm({ content: '', phase_id: '', space: '', log_date: today() });
      setOpen(false);
      inv(pid);
      qc.invalidateQueries({ queryKey: [...qk.files(pid), 'site-log'] });
    } catch (e) { setBusy(''); setErr(friendlyError(e)); }
  }

  /** 按日期分组倒序 */
  const groups = (logs ?? []).reduce<Map<string, SiteLog[]>>((m, l) => {
    const arr = m.get(l.log_date) ?? [];
    arr.push(l); m.set(l.log_date, arr); return m;
  }, new Map());
  const days = [...groups.entries()].sort((a, b) => b[0].localeCompare(a[0]));

  return (
    <div>
      <PageHeader title="现场记录" sub={logs?.length ? `${logs.length} 条记录` : undefined}
        extra={canEdit && <Button size="icon" onClick={() => setOpen(true)}><Plus size={18} /></Button>} />

      {!canEdit && <p className="mb-3 text-xs text-slate-400">当前角色为只读，可查看记录但不能新增。</p>}

      {isLoading ? <Skeleton className="h-64" /> : !days.length ? (
        <EmptyState icon={<Camera size={36} />} title="还没有现场记录"
          hint={canEdit ? '每天收工花一分钟记一句，附现场照片，日后扯皮有据可查' : undefined}
          action={canEdit && <Button className="mt-2" onClick={() => setOpen(true)}>记第一条</Button>} />
      ) : (
        <div className="space-y-5">
          {days.map(([date, list]) => (
            <section key={date}>
              <h3 className="mb-2 px-1 text-xs font-semibold text-slate-500">
                {date}
                {date === today() && <span className="ml-1.5 text-primary-600">今天</span>}
              </h3>
              <div className="space-y-3">
                {list.map((l) => {
                  const mine = (photos ?? []).filter((p) => p.site_log_id === l.id);
                  return (
                    <Card key={l.id} className="p-4">
                      <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                        {l.phase_id && (
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">
                            {phases?.find((p) => p.id === l.phase_id)?.name ?? '阶段'}
                          </span>
                        )}
                        {l.space && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">{l.space}</span>}
                      </div>
                      <p className="whitespace-pre-wrap text-sm leading-6 text-slate-700">{l.content}</p>
                      {mine.length > 0 && <PhotoRow files={mine} />}
                      {canEdit && (
                        <div className="mt-2 flex justify-end">
                          <button className="text-xs text-slate-300 hover:text-red-400" onClick={async () => {
                            if (!(await confirmDialog('删除这条现场记录？附带的照片也会删除', { danger: true, title: '确认删除' }))) return;
                            void del.mutateAsync({ id: l.id, projectId: pid });
                          }}>
                            <Trash2 size={12} className="mr-0.5 inline" />删除
                          </button>
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen} title="记一笔现场">
        <div className="space-y-4">
          <Field label="日期">
            <DateInput value={form.log_date} onChange={(e) => setForm({ ...form, log_date: e.target.value })} />
          </Field>
          <Field label="相关阶段（选填）">
            <Select value={form.phase_id} onChange={(e) => setForm({ ...form, phase_id: e.target.value })}>
              <option value="">不关联阶段</option>
              {phases?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
          <SpaceInput value={form.space} onChange={(v) => setForm({ ...form, space: v })} compact />
          <Textarea rows={5} value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })}
            placeholder={'今天做了什么、发现了什么、明天要跟进什么\n例如：主卫第二次闭水，楼下干燥；客厅地砖铺贴完成 60%'} autoFocus />

          <div>
            <div className="flex flex-wrap gap-2">
              {pendingFiles.map((f, i) => (
                <span key={i} className="flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-600">
                  <ImageIcon size={12} />{f.name.slice(0, 14)}
                  <button onClick={() => setPendingFiles(pendingFiles.filter((_, j) => j !== i))}><Trash2 size={11} /></button>
                </span>
              ))}
              <button className="rounded-full border border-dashed border-slate-300 px-3 py-1 text-xs text-slate-500 hover:border-primary-500 hover:text-primary-600"
                onClick={() => fileRef.current?.click()}>
                <Camera size={12} className="mr-1 inline" />加照片
              </button>
            </div>
            <input ref={fileRef} type="file" accept="image/*" multiple hidden
              onChange={(e) => { if (e.target.files) setPendingFiles((p) => [...p, ...Array.from(e.target.files!)]); e.target.value = ''; }} />
            <p className="mt-1.5 text-xs text-slate-400">大图自动压缩到 1600px，不占存储额度</p>
          </div>

          {err && <p className="text-sm text-red-500">{err}</p>}
          <Button className="w-full" onClick={save} disabled={!!upsert.isPending || !!busy}>
            {busy || '保存记录'}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

/** 记录附带的照片：拉签名 URL 显示 */
function PhotoRow({ files }: { files: ProjectFile[] }) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  const [tried, setTried] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const map: Record<string, string> = {};
      for (const f of files) {
        const { data } = await supabase.storage.from('project-files').createSignedUrl(f.storage_path, 3600);
        if (data?.signedUrl) map[f.id] = data.signedUrl;
      }
      if (alive) { setUrls(map); setTried(true); }
    })();
    return () => { alive = false; };
  }, [files]);
  if (!files.length) return null;
  return (
    <>
      <div className="mt-2 grid grid-cols-4 gap-1.5">
        {files.map((f) => {
          const lost = (tried && !urls[f.id]) || broken[f.id];
          return lost ? (
            // 备份导入只带元数据、不带文件本体，必须说清楚而不是留个空格子
            <div key={f.id} title="照片文件不随备份迁移"
              className="flex aspect-square flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-stone-300 bg-stone-50 px-1 text-center">
              <ImageOff size={15} className="text-stone-300" />
              <span className="text-[10px] leading-3 text-stone-400">照片已丢失</span>
            </div>
          ) : (
            <button key={f.id} className="aspect-square overflow-hidden rounded-lg bg-stone-100"
              onClick={() => urls[f.id] && setZoom(urls[f.id])}>
              {urls[f.id]
                ? <img src={urls[f.id]} alt={f.file_name} loading="lazy" className="h-full w-full object-cover"
                    onError={() => setBroken((b) => ({ ...b, [f.id]: true }))} />
                : <span className="flex h-full items-center justify-center text-stone-300"><ImageIcon size={16} /></span>}
            </button>
          );
        })}
      </div>
      {zoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90" onClick={() => setZoom(null)}>
          <img src={zoom} alt="现场照片" className="max-h-full max-w-full object-contain" />
        </div>
      )}
    </>
  );
}