import type { User } from '@supabase/supabase-js';
import { cache } from 'react';
import { HttpError } from '@/lib/http';
import { isRuntimeAccount } from '@/lib/runtime-session';
import { adminDb } from '@/lib/supabase/admin';
import { createSessionClient } from '@/lib/supabase/server';

export async function currentUser(req?: Request): Promise<User | null> {
  const user = await sessionUser(req);
  // runtime 帳號只給 Sprite 存取資料庫用，不能當網站使用者（Sprite 被攻破時不能拿來建專案等）
  return user && !isRuntimeAccount(user) ? user : null;
}

async function sessionUser(req?: Request): Promise<User | null> {
  const token = req?.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (token) {
    const { data, error } = await adminDb().auth.getUser(token);
    return error ? null : data.user;
  }
  return cookieUser();
}

/** 用 cookie 的登入狀態：同一次頁面渲染只問一次 Supabase Auth（導覽列、頁面、page guard 都會呼叫） */
const cookieUser = cache(async (): Promise<User | null> => {
  const supabase = await createSessionClient();
  const { data } = await supabase.auth.getUser();
  return data.user;
});

export async function requireUser(req?: Request): Promise<User> {
  const user = await currentUser(req);
  if (!user) throw new HttpError(401, '請先登入');
  return user;
}
