import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { readJson, route } from '@/lib/http';
import { createRecommender } from '@/lib/recommend-model';
import { recommendAdvisors } from '@/lib/services/recommendations';
import { adminDb } from '@/lib/supabase/admin';

export const maxDuration = 60;

const Body = z.object({
  problem: z.string().trim().min(1, '請描述想處理的問題').max(500, '問題描述最多 500 字'),
});

export const POST = route(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const user = await requireUser(req);
  const body = await readJson(req, Body);
  return recommendAdvisors(adminDb(), user.id, (await params).id, body.problem, createRecommender());
});
