import { differenceInCalendarDays, parseISO, format } from 'date-fns';

/** 统一时区口径：所有"今天"按北京时间取值 */
export function today(): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());
}

/** 两个 yyyy-MM-dd 日期相差天数（to - from） */
export function diffDays(from: string, to: string = today()): number {
  return differenceInCalendarDays(parseISO(to), parseISO(from));
}

/** 日期加减天数 */
export function addDays(date: string, days: number): string {
  const d = parseISO(date);
  d.setDate(d.getDate() + days);
  return format(d, 'yyyy-MM-dd');
}

/** 友好显示：今天/明天/N天后/N天前 */
export function humanDate(date: string | null | undefined): string {
  if (!date) return '-';
  const n = diffDays(today(), date);
  if (n === 0) return '今天';
  if (n === 1) return '明天';
  if (n === -1) return '昨天';
  if (n > 1 && n <= 30) return `${n} 天后`;
  if (n < -1 && n >= -30) return `${-n} 天前`;
  return date;
}

export function fmtDate(date: string | null | undefined): string {
  return date ?? '-';
}