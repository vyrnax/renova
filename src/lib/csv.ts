/** CSV 单元格转义：含逗号/引号/换行时用双引号包裹 */
function esc(s: unknown): string {
  const v = s === null || s === undefined ? '' : String(s);
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/**
 * 生成 CSV 并触发浏览器下载。
 * 注意：为兼容 Excel 中文显示，输出流开头必须写 UTF-8 BOM（数据文件例外于源码无 BOM 规范）。
 */
export function downloadCsv(filename: string, headers: string[], rows: unknown[][]): void {
  const body = [headers, ...rows].map((r) => r.map(esc).join(',')).join('\r\n');
  const blob = new Blob(['\uFEFF' + body], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  // 锚点与 blob 都要存活到下载真正接管，否则会触发"下载已取消"
  setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 30_000);
}