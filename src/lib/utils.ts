import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Tailwind class 合并（shadcn 约定） */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** 从 supabase 错误映射为中文提示；RLS 拒绝单独提示 */
export function friendlyError(e: unknown): string {
  const err = e as { message?: string; code?: string } | null;
  const msg = err?.message ?? '';
  if (/row-level security|42501/i.test(msg)) return '你没有该操作的权限（当前角色可能为只读）';
  if (/duplicate key/i.test(msg)) return '该记录已存在，请勿重复添加';
  if (/foreign key/i.test(msg)) return '关联数据不存在或已被删除，请刷新后重试';
  if (/RENOVA_FORBIDDEN/.test(msg)) return '你没有该操作的权限';
  if (/Failed to fetch|NetworkError/i.test(msg)) return '网络异常，请检查连接后重试';
  return msg || '操作失败，请重试';
}

/**
 * 明细批量导入专用报错翻译（需求29）。
 * 导入是「清空 + 写入」，用户最怕的是"我的账是不是被清了一半"，
 * 所以除了说清原因，还要明确告诉他数据没动、该怎么改。
 */
export function importError(e: unknown): string {
  const msg = (e as { message?: string } | null)?.message ?? '';
  // 函数里主动抛出的定位错误：RENOVA_IMPORT_UNMAPPED:行号:明细名
  const unmapped = /RENOVA_IMPORT_UNMAPPED:(\d+):(.*)/.exec(msg);
  if (unmapped) {
    return `导入失败，原有明细已自动还原，没有丢数据。原因：第 ${unmapped[1]} 行「${unmapped[2]}」的阶段或类别在本项目里不存在。请在表格里改用下拉里已有的阶段/类别名称，或先去「阶段」页创建该阶段，然后重新导入。`;
  }
  if (/RENOVA_FORBIDDEN|row-level security|42501/i.test(msg)) {
    return '导入失败，原有明细没有变动：你在这个项目里是只读成员，无法批量导入。';
  }
  if (/RENOVA_BAD_ROWS/i.test(msg)) return '导入失败，原有明细没有变动：文件内容没有被正确读取，请重新下载模板后再填。';
  if (/null value .* violates/i.test(msg)) return '导入失败，原有明细已自动还原：有必填项为空（一般是名称或采购归属），请检查后重新导入。';
  if (/value too long|too long for type/i.test(msg)) return '导入失败，原有明细已自动还原：有单元格内容超出长度限制（名称最多 200 字）。';
  if (/invalid input value for enum/i.test(msg)) return '导入失败，原有明细已自动还原：阶段/类别/归属/状态里有不在选项内的值，请用下拉选择。';
  if (/numeric field overflow/i.test(msg)) return '导入失败，原有明细已自动还原：数量或金额过大（金额上限约 99 亿）。';
  if (/Failed to fetch|NetworkError|Network request failed/i.test(msg)) {
    return '导入失败：网络中断。若导入前已发出请求，请刷新页面确认明细是否已替换；未完成的话原有明细不会丢失。';
  }
  return `导入失败，原有明细已自动回滚，没有丢数据。数据库返回：${msg || '未知错误'}`;
}
