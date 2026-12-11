import { useEffect, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { ImagePlus, X, Download } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useFiles, useDeleteFile } from '@/hooks/queries';
import { compressImage } from '@/lib/image';
import { fmtBytes } from '@/lib/format';
import { friendlyError } from '@/lib/utils';
import { Card, CardHeader } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, Field } from '@/components/ui/input';
import { EmptyState, Skeleton } from '@/components/ui/misc';
import { FILE_TYPE, label, type FileType } from '@/lib/dict';
import type { ProjectRow, ProjectFile } from '@/types';
import { alertDialog, confirmDialog } from '@/components/ui/dialog';

/** 拉签名 URL 并缓存（1 小时有效，取 50 分钟提前刷新） */
function useSignedUrls(files: ProjectFile[] | undefined) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!files?.length) return;
    let alive = true;
    void (async () => {
      const map: Record<string, string> = {};
      for (const f of files) {
        const { data } = await supabase.storage.from('project-files').createSignedUrl(f.storage_path, 3600);
        if (data?.signedUrl) map[f.id] = data.signedUrl;
      }
      if (alive) setUrls(map);
    })();
    return () => { alive = false; };
  }, [files]);
  return urls;
}

/** 图纸 Tab（计划书 3.4）：上传（压缩）+ 类型筛选 + 网格预览 */
export default function DrawingsTab({ pid, phId }: { pid: string; phId: string }) {
  const { project } = useOutletContext<{ project: ProjectRow }>();
  const canEdit = project.my_role === 'admin' || project.my_role === 'editor';
  const { data: files, isLoading } = useFiles(pid || null, phId);
  const delFile = useDeleteFile();
  const inputRef = useRef<HTMLInputElement>(null);
  const [fileType, setFileType] = useState<FileType>('site_photo');
  const [progress, setProgress] = useState('');
  const [preview, setPreview] = useState<string | null>(null);
  const [filter, setFilter] = useState<string>('');
  const urls = useSignedUrls(files);

  async function onPick(list: FileList | null) {
    if (!list?.length) return;
    for (const file of Array.from(list)) {
      try {
        setProgress(`压缩 ${file.name} …`);
        const compressed = await compressImage(file);
        setProgress(`上传 ${compressed.name} …`);
        const ext = (compressed.name.split('.').pop() ?? 'jpg').toLowerCase();
        const path = `${pid}/${phId}/${crypto.randomUUID()}.${ext}`;
        const { error } = await supabase.storage.from('project-files').upload(path, compressed, { contentType: compressed.type || 'image/jpeg' });
        if (error) throw error;
        const { error: e2 } = await supabase.from('project_files').insert({
          project_id: pid, phase_id: phId, file_type: fileType,
          storage_path: path, file_name: file.name,
          mime_type: compressed.type, size_bytes: compressed.size,
          uploaded_by: (await supabase.auth.getUser()).data.user?.id,
        });
        if (e2) throw e2;
      } catch (e) { void alertDialog(friendlyError(e)); }
    }
    setProgress('');
    if (inputRef.current) inputRef.current.value = '';
  }

  const shown = (files ?? []).filter((f) => !filter || f.file_type === filter);
  const isImage = (f: ProjectFile) => (f.mime_type ?? '').startsWith('image/');

  return (
    <div className="space-y-4">
      {canEdit && (
        <Card>
          <CardHeader title="上传到本阶段" />
          <div className="flex items-end gap-2">
            <Field label="类型" className="w-32">
              <Select value={fileType} onChange={(e) => setFileType(e.target.value as FileType)}>
                {Object.entries(FILE_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </Select>
            </Field>
            <Button className="flex-1" disabled={!!progress} onClick={() => inputRef.current?.click()}>
              <ImagePlus size={16} /> {progress || '拍照 / 选择文件'}
            </Button>
          </div>
          <p className="mt-2 text-xs text-slate-400">超过 800KB 的图片自动压缩到 1600px，原图不上传</p>
          <input ref={inputRef} type="file" accept="image/*,.pdf" multiple hidden onChange={(e) => void onPick(e.target.files)} />
        </Card>
      )}

      <Card>
        <CardHeader title={`文件（${shown.length}）`} extra={
          <Select className="h-8 w-28 text-xs" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">全部类型</option>
            {Object.entries(FILE_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        } />
        {isLoading ? <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="aspect-square" />)}</div>
        : shown.length === 0 ? <EmptyState title="本阶段还没有图纸或照片" hint={canEdit ? '点击上方按钮上传现场照片、设计图' : '等待团队成员上传'} /> : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {shown.map((f) => (
              <div key={f.id} className="group relative aspect-square overflow-hidden rounded-xl border border-slate-100 bg-slate-50">
                {isImage(f) && urls[f.id] ? (
                  <img src={urls[f.id]} alt={f.file_name} loading="lazy" className="h-full w-full cursor-pointer object-cover" onClick={() => setPreview(urls[f.id])} />
                ) : (
                  <a href={urls[f.id]} target="_blank" rel="noreferrer" className="flex h-full w-full flex-col items-center justify-center gap-2 p-2 text-center">
                    <Download size={22} className="text-slate-400" />
                    <span className="line-clamp-2 text-xs text-slate-500">{f.file_name}</span>
                  </a>
                )}
                <span className="absolute left-1 top-1"><Badge code="in_progress" text={label(FILE_TYPE, f.file_type)} className="bg-white/85 text-[10px]" /></span>
                <span className="absolute bottom-1 right-1 rounded bg-black/40 px-1 text-[10px] text-white">{fmtBytes(f.size_bytes)}</span>
                {canEdit && (
                  <button className="absolute right-1 top-1 hidden rounded-full bg-black/40 p-1 text-white group-hover:block"
                    onClick={async () => { if (await confirmDialog(`删除「${f.file_name}」？`, { danger: true, title: '确认删除' })) void delFile.mutateAsync({ id: f.id, projectId: pid, storagePath: f.storage_path }); }}>
                    <X size={12} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* 全屏预览 */}
      {preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90" onClick={() => setPreview(null)}>
          <img src={preview} alt="预览" className="max-h-full max-w-full object-contain" />
          <button className="absolute right-4 top-4 rounded-full bg-white/20 p-2 text-white"><X size={20} /></button>
        </div>
      )}
    </div>
  );
}