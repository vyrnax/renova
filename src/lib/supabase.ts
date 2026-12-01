import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

if (!url || !key) {
  // 启动即失败，避免运行期一堆 undefined 报错难以定位
  throw new Error('缺少环境变量 VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY，请检查 .env 文件');
}

/** Supabase 客户端单例（纯前端使用 publishable key + RLS，严禁出现 service_role key） */
export const supabase = createClient(url, key, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
  global: { headers: { 'x-client-info': 'renova-web/0.1.0' } },
});