-- AGO-WB-REAL-002 / #30 — 家长放行会话续接候选（20261214_override_session_continuity.sql）回滚脚本
-- 指令 7761876330 复审修正：候选只改 r5_override_active(3 参数) 并新增 r5_override_pause、
-- r5_game_action_v2(4 参数)、r5_game_action_md_v2(4 参数)；3 参数旧版 v2/md_v2 未被修改。
-- 回滚顺序：先回退网关（不再调用 4 参数/新 reason），再执行本脚本。
-- 本脚本：DROP 新增的两个 4 参数重载与 pause；把 r5_override_active 逐字恢复为生产
-- 20261113110500_session_binding.sql 的定义。零数据改动。

DROP FUNCTION IF EXISTS public.r5_game_action_v2(text, text, text, text);
DROP FUNCTION IF EXISTS public.r5_game_action_md_v2(text, text, text, text);
DROP FUNCTION IF EXISTS public.r5_override_pause(text, text, integer);

CREATE OR REPLACE FUNCTION public.r5_override_active(p_family_id text, p_device text, p_entry boolean)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public
AS $fn$
DECLARE
  today_date date := timezone('Asia/Shanghai', clock_timestamp())::date;
  hit boolean;
BEGIN
  IF p_entry THEN
    SELECT EXISTS (
      SELECT 1 FROM public.r5_game_override o
       WHERE o.family_id = p_family_id AND o.device_uid = p_device
         AND o.play_date = today_date AND o.scope = 'skip_learning_only'
         AND o.consumed_at IS NULL AND o.expires_at > clock_timestamp()
    ) INTO hit;
  ELSE
    SELECT EXISTS (
      SELECT 1 FROM public.r5_game_override o
        JOIN public.r5_usage_session s
          ON s.family_id = o.family_id
         AND s.play_date = o.play_date
         AND s.actor_key = md5(o.device_uid)
       WHERE o.family_id = p_family_id AND o.device_uid = p_device
         AND o.play_date = today_date AND o.scope = 'skip_learning_only'
         AND o.consumed_at IS NOT NULL
         AND o.session_until IS NOT NULL AND o.session_until > clock_timestamp()
         AND o.session_id IS NOT NULL AND s.session_id = o.session_id
         AND s.last_beat > clock_timestamp() - interval '45 seconds'
    ) INTO hit;
  END IF;
  RETURN COALESCE(hit, false);
END;
$fn$;
