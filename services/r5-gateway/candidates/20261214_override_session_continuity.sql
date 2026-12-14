-- AGO-WB-REAL-002 / #30 — 家长密码放行后「再进入又弹学习闸门」最小修复（候选，未应用）
--
-- 缺陷（老板真机反馈，指令 7672376160 §2 / 7672503324 §4）：
--   家长密码放行 → 进入游戏 → 换地图 / 回菜单 / 重新开赛 → 又弹「先去学习再来赛车」。
--
-- 根因（两处，均在服务端，客户端无法绕过）：
--   1) r5_override_active(..., p_entry => true) 只承认「未消费票据」；
--      票据在首次 start 被 r5_override_consume() 消费后，r5_child_entry ⇒ r5_gate_status(entry=true)
--      立刻回到 STUDY_INCOMPLETE_OR_SUBMITTED ⇒ 守卫 deny() ⇒ 学习闸门（并 clearGrant，孩子要重走家长密码）。
--   2) r5_game_action_v2 的 stop 分支无条件 r5_override_close()，把 session_until 清空；
--      即便窗口未到期，重新进入也无法续接（且 start 无「窗口仍在就该续接」的分支）。
--
-- 本迁移只做三件事，零 DROP / 零 DELETE / 零 UPDATE 存量数据 / 零新增表 / 零放宽课程闸门：
--   A. r5_override_active：entry 分支与非 entry 分支同口径 —— 未消费票据 或 已消费但会话窗口仍在；
--   B. 新增 r5_override_pause(family, device, grace)：导航离开时把窗口限时保留 grace 秒（默认 120）；
--   C. 新增 4 参数版 r5_game_action_v2(..., p_reason)：
--        · start：窗口仍活 ⇒ 重开 parent_override 会话（resumed=true，不要求新家长密码、不重置已扣时长）；
--        · stop 且 p_reason='navigate' ⇒ pause（窗口限时保留）；其余（exit / 时间用完）⇒ close（立刻失效）。
--      3 参数旧版保持原样（不带 reason 的调用方行为零变化）。
--
-- 边界（不擅自永久绕过闸门）：
--   · 票据仍是一次性；窗口只由 consume/pause 打开，最长 SESSION_WINDOW=150s，导航保留最长 grace=120s；
--   · 每日剩余额度 > 0 仍是硬前提；时间用完一律 close(0) + TIME_LIMIT_REACHED；
--   · 设备撤销 / 跨家庭 / 跨天一律不续接（沿用既有 EXISTS 校验与 play_date 过滤）。
--
-- 回退：db/candidates/20261214_r5_override_session_continuity_rollback.sql
--       （把三个函数逐字退回 20261113101500 / 20261113111500 的版本）

-- ---------- A. entry 分支承认「已消费但窗口仍在」 ----------
CREATE OR REPLACE FUNCTION public.r5_override_active(p_family_id text, p_device text, p_entry boolean)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  today_date date := timezone('Asia/Shanghai', clock_timestamp())::date;
  hit boolean;
BEGIN
  -- p_entry 仅保留签名兼容：进入判定与运行判定同口径。
  -- 差别不再是「有没有票据」，而是「窗口还在不在」——窗口只在
  -- consume（首次 start）或 pause（导航离开，限时）时打开，close（退出/时间到）立即关闭。
  SELECT EXISTS (
    SELECT 1 FROM public.r5_game_override o
     WHERE o.family_id = p_family_id AND o.device_uid = p_device
       AND o.play_date = today_date AND o.scope = 'skip_learning_only'
       AND (
         (o.consumed_at IS NULL AND o.expires_at > clock_timestamp())
         OR (o.consumed_at IS NOT NULL AND o.session_until IS NOT NULL
             AND o.session_until > clock_timestamp())
       )
       AND EXISTS (SELECT 1 FROM public.r5_device d
                    WHERE d.device_uid = p_device AND d.family_id = p_family_id
                      AND d.revoked_at IS NULL)
  ) INTO hit;
  RETURN COALESCE(hit, false);
END $function$;

-- ---------- B. 导航离开：窗口限时保留 ----------
CREATE OR REPLACE FUNCTION public.r5_override_pause(
  p_family_id text, p_device text, p_grace_seconds integer DEFAULT 120)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  today_date date := timezone('Asia/Shanghai', clock_timestamp())::date;
  grace integer := greatest(0, least(300, COALESCE(p_grace_seconds, 120)));
  hit integer;
BEGIN
  PERFORM public.r5_override_internal_only();
  UPDATE public.r5_game_override o
     SET session_until = CASE WHEN grace > 0
             THEN clock_timestamp() + make_interval(secs => grace) ELSE NULL END
   WHERE o.family_id = p_family_id
     AND o.device_uid = p_device
     AND o.play_date = today_date
     AND o.scope = 'skip_learning_only'
     AND o.consumed_at IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.r5_device d
                  WHERE d.device_uid = p_device AND d.family_id = p_family_id
                    AND d.revoked_at IS NULL)
  RETURNING 1 INTO hit;
  RETURN hit IS NOT NULL;
END $function$;

-- ---------- C. 4 参数版：start 可续接、stop 区分导航与退出 ----------
CREATE OR REPLACE FUNCTION public.r5_game_action_v2(
  p_family_id text, p_action text, p_session_id text, p_reason text DEFAULT 'exit')
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public
AS $fn$
DECLARE
  today_date date := timezone('Asia/Shanghai', clock_timestamp())::date;
  now_ts timestamptz := clock_timestamp();
  uid text; u record; s jsonb; study_s jsonb;
  max_ms bigint; elapsed_ms bigint := 0;
  consumed boolean := false; resumed boolean := false; known boolean := false;
  sid text; origin text; live boolean := false; session_ok boolean := false;
  why text;
BEGIN
  uid := public.r5_assert_member(p_family_id, false);
  IF p_action NOT IN ('start','tick','stop','status') THEN
    RAISE EXCEPTION 'R5_INVALID_ACTION' USING ERRCODE='22023';
  END IF;
  IF p_action = 'status' THEN RETURN public.r5_status(p_family_id); END IF;
  IF p_session_id IS NOT NULL AND p_session_id !~ '^[a-f0-9]{32}$' THEN
    RAISE EXCEPTION 'R5_INVALID_SESSION_ID' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.r5_daily_usage(family_id, play_date)
  VALUES (p_family_id, today_date) ON CONFLICT DO NOTHING;
  SELECT * INTO u FROM public.r5_daily_usage
   WHERE family_id = p_family_id AND play_date = today_date FOR UPDATE;
  study_s := public.r5_gate_status_core(p_family_id, false, true);
  max_ms := ((study_s->>'daily_seconds')::bigint + (study_s->>'bonus_seconds')::bigint) * 1000;
  IF u.active AND u.last_beat IS NOT NULL THEN
    elapsed_ms := least(20000, greatest(0,
      floor(extract(epoch FROM (now_ts - u.last_beat)) * 1000)::bigint));
  END IF;
  u.used_ms := u.used_ms + least(elapsed_ms, greatest(0, max_ms - u.used_ms));

  SELECT s2.session_id, s2.origin INTO sid, origin
    FROM public.r5_usage_session s2
   WHERE s2.family_id = p_family_id AND s2.play_date = today_date
     AND s2.actor_key = md5(uid);
  IF NOT FOUND THEN
    sid := NULL; origin := NULL; live := false;
  ELSE
    live := public.r5_session_live(p_family_id, uid, sid);
    IF origin = 'parent_override' THEN
      live := live AND public.r5_override_active(p_family_id, uid, false);
    END IF;
  END IF;

  IF p_action = 'start' THEN
    consumed := public.r5_override_consume(p_family_id, uid);
    IF consumed THEN
      sid := public.r5_session_open(p_family_id, uid, 'parent_override');
      PERFORM public.r5_override_bind_session(p_family_id, uid, sid);
      origin := 'parent_override'; live := true; known := true;
      session_ok := (u.used_ms < max_ms);
    ELSIF p_session_id IS NOT NULL AND sid = p_session_id AND live THEN
      PERFORM public.r5_session_beat(p_family_id, uid, p_session_id);
      resumed := true; known := true; session_ok := (u.used_ms < max_ms);
    /* 新增：家长放行会话窗口仍在（换地图 / 回菜单 / 刷新后重进）⇒ 续接同一会话，
       不再要求家长重新输密码，也不重置已扣时长。窗口不在则落到下面的分支，行为不变。 */
    ELSIF public.r5_override_active(p_family_id, uid, true) THEN
      sid := public.r5_session_open(p_family_id, uid, 'parent_override');
      PERFORM public.r5_override_bind_session(p_family_id, uid, sid);
      PERFORM public.r5_override_pause(p_family_id, uid, 150);
      origin := 'parent_override'; live := true; known := true; resumed := true;
      session_ok := (u.used_ms < max_ms);
    ELSIF COALESCE((study_s->>'allowed')::boolean, false) THEN
      sid := public.r5_session_open(p_family_id, uid, 'study');
      origin := 'study'; live := true; known := true; session_ok := true;
    ELSE
      IF NOT live THEN
        PERFORM public.r5_session_close(p_family_id, uid, NULL);
        PERFORM public.r5_override_close(p_family_id, uid);
        sid := NULL; origin := NULL;
      END IF;
      session_ok := false; why := 'SESSION_REQUIRED';
    END IF;
  ELSIF p_action = 'tick' THEN
    IF origin = 'parent_override' THEN
      IF p_session_id IS NOT NULL AND sid = p_session_id AND live THEN
        PERFORM public.r5_session_beat(p_family_id, uid, p_session_id);
        PERFORM public.r5_override_touch(p_family_id, uid);
        known := true; session_ok := (u.used_ms < max_ms);
      ELSE
        IF NOT live THEN
          PERFORM public.r5_session_close(p_family_id, uid, NULL);
          PERFORM public.r5_override_close(p_family_id, uid);
          sid := NULL; origin := NULL;
        END IF;
        session_ok := false; why := 'SESSION_REQUIRED';
      END IF;
    ELSIF COALESCE((study_s->>'allowed')::boolean, false) THEN
      IF sid IS NOT NULL AND p_session_id IS NOT NULL AND p_session_id = sid AND live THEN
        PERFORM public.r5_session_beat(p_family_id, uid, p_session_id);
        origin := COALESCE(origin, 'study');
      ELSE
        sid := public.r5_session_open(p_family_id, uid, 'study');
        origin := 'study';
      END IF;
      live := true; known := true; session_ok := true;
    ELSE
      IF NOT live THEN
        PERFORM public.r5_session_close(p_family_id, uid, NULL);
        PERFORM public.r5_override_close(p_family_id, uid);
        sid := NULL; origin := NULL;
      END IF;
      session_ok := false; why := 'SESSION_REQUIRED';
    END IF;
  ELSE
    IF origin = 'parent_override' AND live
       AND (p_session_id IS NULL OR p_session_id <> sid) THEN
      session_ok := false; why := 'SESSION_REQUIRED';
    ELSE
      PERFORM public.r5_session_close(p_family_id, uid, NULL);
      /* 导航离开（pagehide / PWA 被系统回收 / 换地图前离开）只做限时保留；
         显式退出与时间用完仍是 close(0)，连接管立刻失效。 */
      IF lower(COALESCE(p_reason, 'exit')) = 'navigate' THEN
        PERFORM public.r5_override_pause(p_family_id, uid, 120);
      ELSE
        PERFORM public.r5_override_close(p_family_id, uid);
      END IF;
      sid := NULL; origin := NULL; live := false; session_ok := false;
    END IF;
  END IF;

  IF u.used_ms >= max_ms THEN
    PERFORM public.r5_session_close(p_family_id, uid, NULL);
    PERFORM public.r5_override_close(p_family_id, uid);
    sid := NULL; origin := NULL; live := false; session_ok := false; known := false;
    why := 'TIME_LIMIT_REACHED';
  END IF;

  u.active := (session_ok AND live);
  UPDATE public.r5_daily_usage
     SET used_ms = u.used_ms, active = u.active, last_beat = now_ts
   WHERE family_id = p_family_id AND play_date = today_date;

  s := public.r5_gate_status_core(p_family_id, false, true);
  s := jsonb_set(s, '{allowed}', to_jsonb(COALESCE(u.active, false)));
  s := jsonb_set(s, '{active}', to_jsonb(COALESCE(u.active, false)));
  s := jsonb_set(s, '{parent_override}',
        to_jsonb(origin = 'parent_override' AND COALESCE(u.active, false)));
  IF COALESCE(u.active, false) THEN
    s := jsonb_set(s, '{reason}', to_jsonb(
      CASE WHEN origin = 'parent_override' THEN 'STUDY_PASSED_WITH_WAIVER'
           ELSE COALESCE(s->>'reason', 'STUDY_PASSED') END));
  ELSE
    s := jsonb_set(s, '{reason}', to_jsonb(COALESCE(why, s->>'reason', 'SESSION_REQUIRED')));
  END IF;
  RETURN s || jsonb_build_object(
    'api', 'r5_status',
    'action', p_action,
    'charged_ms', elapsed_ms,
    'active', COALESCE(u.active, false),
    'active_devices', CASE WHEN u.active THEN 1 ELSE 0 END,
    'session_id', CASE WHEN known THEN sid ELSE NULL END,
    'session_origin', CASE WHEN known THEN origin ELSE NULL END,
    'session_resumed', resumed,
    'session_bound', known,
    'stop_reason', CASE WHEN p_action = 'stop' THEN lower(COALESCE(p_reason, 'exit')) ELSE NULL END,
    'override_consumed', consumed,
    'heartbeat_seconds', 10,
    'engine', 'bound-1');
END;
$fn$;

GRANT EXECUTE ON FUNCTION public.r5_game_action_v2(text, text, text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.r5_game_action_v2(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.r5_override_pause(text, text, integer) TO service_role;
REVOKE ALL ON FUNCTION public.r5_override_pause(text, text, integer) FROM PUBLIC, anon, authenticated;
