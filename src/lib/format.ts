/** 金额格式化：12345.6 -> ¥1.2万；<1万显示千分位 */
export function fmtMoney(n: number | string | null | undefined): string {
  if (n === null || n === undefined || n === '') return '-';
  const v = Number(n);
  if (Number.isNaN(v)) return '-';
  if (Math.abs(v) >= 10000) {
    return `¥${(v / 10000).toFixed(v % 10000 === 0 ? 0 : 1)}万`;
  }
  return `¥${v.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`;
}

/** 精确金额（表格用） */
export function fmtMoneyExact(n: number | string | null | undefined): string {
  if (n === null || n === undefined) return '-';
  const v = Number(n);
  if (Number.isNaN(v)) return '-';
  return `¥${v.toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

/** 百分比：0-100 的数值 */
export function fmtPct(n: number | null | undefined): string {
  if (n === null || n === undefined) return '-';
  return `${n}%`;
}

/** 文件体积 */
export function fmtBytes(n: number | null | undefined): string {
  if (!n) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}