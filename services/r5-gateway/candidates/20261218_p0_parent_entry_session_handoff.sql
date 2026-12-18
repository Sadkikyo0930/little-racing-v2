-- AGO-WB-REAL-002 / #30 — P0 家长放行回归修复：入口只认未消费票据；同会话内部跨页导航改凭一次性 sid handoff 续接（候选，未应用）
--
-- 指令 7826862371（OWNER P0 紧急正式版回归修复 A 项）+ 7826957553（SUPERVISOR 独立回读补充）：
--   缺陷：家长输入一次密码后再次进入游戏不再要求密码（即使余额仍 >0），因为 C4 的
--   r5_override_active(p_entry => true) 把「已消费票据 + session_until 仍存活」当作新的入口授权，
--   stop(navigate) 又留下 120 秒设备窗口，gate.html 的 child/entry 在窗口内直接放行并自动进入。
--   期望：家长密码只授权本次进入/当前合法游戏会话；退出/结束会话后从入口再次进入（关闭重开/PWA/Safari/
--   从学习平台进入），只要学习闸门未真实达标就必须重新正确输入家长密码；剩余分钟数不是授权。
--   同一次合法游戏会话内部的跨页随机跳转/换图不得因内部导航重复要密码或重复扣时；保留 C4 换图续接。
--
-- 本候选基于 C4 候选 20261214_override_session_continuity.sql（生产 1.9.3 实际定义）最小增量：
--   A. r5_override_active(entry=true)：恢复只承认「未消费且未过期的一次性票据」（+ 设备未撤销）。
--      已消费后的 session_until 窗口不再构成新的入口授权；正常学习达标由 r5_gate_status_core 的
--      study_ok 分支原样放行；运行判定口径保持生产 20261113110500 会话绑定，不放宽。
--   A2. 新增 r5_override_handoff_active(family, device, sid)：同会话内部跨页导航的一次性续接边界——
--      仅 service_role 可执行。旧页通过 sessionStorage 一次性交接自己内存里的服务端随机 sid 给新页，
--      新页跳过只读预检直接把该 sid 交给 game/action start，服务端校验通过才 open 新 sid 并轮换绑定；
--      失败即 SESSION_REQUIRED（guard 拒绝）。
--   A3. r5_override_close 同步清空 session_id：显式退出 / 时间用完 / 心跳失败后，即使旧 sid 被延迟
--      重放也不能续接。
--   B/C/D 沿用 C4：r5_override_pause、4 参数 r5_game_action_v2 / r5_game_action_md_v2 仅在 start
--      分支把「凭设备窗口续接」替换为「凭一次性 sid handoff 续接」；tick/stop/硬闸门/并发锁/计费、
--      周测/时区/MD 行为均不变；3 参数旧版保留不动。
--
-- 发布顺序（未经老板明确发布授权不得应用）：先 SQL 本候选 → 网关（沿用 C4 四参原因白名单，无需再改）
-- → 前端（r5-online.mjs / race-guard.mjs / guard-core.mjs / random-track.mjs / index.html）。
-- 回滚（反序）：先回滚前端到 main 版本 → 再执行 20261214_override_session_continuity.sql 恢复 C4
-- 旧入口口径（该步骤不改数据、不删表）。隔离测试专用。

-- ---------- A. 进入判定承认「已消费但窗口仍在」；运行判定保持生产会话绑定口径 ----------
CREATE OR REPLACE FUNCTION public.r5_override_active(p_family_id text, p_device text, p_entry boolean)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  today_date date := timezone('Asia/Shanghai', clock_timestamp())::date;
  hit boolean;
BEGIN
  IF p_entry THEN
    -- 入口判定（指令 7826862371 A 项，修复家长免密回归）：
    -- 只承认「尚未消费的一次性家长票据」；已消费后即使余额/窗口仍在也不再作为新的入口授权。
    -- 家长密码只授权本次进入/当前合法游玩会话；退出/结束会话后从入口再来必须重新输入密码；
    -- 正常学习达标的入口由 r5_gate_status_core 的 study_ok 分支放行，与此处无关。
    SELECT EXISTS (
      SELECT 1 FROM public.r5_game_override o
       WHERE o.family_id = p_family_id AND o.device_uid = p_device
         AND o.play_date = today_date AND o.scope = 'skip_learning_only'
         AND o.consumed_at IS NULL AND o.expires_at > clock_timestamp()
         AND EXISTS (SELECT 1 FROM public.r5_device d
                      WHERE d.device_uid = p_device AND d.family_id = p_family_id
                        AND d.revoked_at IS NULL)
    ) INTO hit;
  ELSE
    -- 运行判定：保持生产 20261113110500 的会话绑定口径——已消费 + 窗口仍在 +
    -- 已绑定会话仍存活（心跳 45s 内）+ 设备未撤销；不因入口收紧或内部续接而扩大运行态放行面。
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
         AND EXISTS (SELECT 1 FROM public.r5_device d
                      WHERE d.device_uid = p_device AND d.family_id = p_family_id
                        AND d.revoked_at IS NULL)
    ) INTO hit;
  END IF;
  RETURN COALESCE(hit, false);
END $function$;

-- ---------- A2. 同会话内部跨页导航一次性续接判定（服务端真实安全边界） ----------
-- 只有同时满足以下条件才允许携带旧 sid 的 start 续接：
--   1) 今日本设备 override 已消费且存在导航暂停窗口 session_until > now；
--   2) override 绑定的 session_id 正是请求携带的 p_session_id（仅旧页内存/一次性 handoff 持有）；
--   3) 该旧 sid 对应的 usage_session 行：
--      · 已按 navigate 关闭（不存在），或
--      · 仍是旧页那次 parent_override 会话（旧页 pagehide 的 keepalive stop 与新页 start 并发时
--        可能后到；此时续接会把 usage_session 行整体覆盖为新 sid 并重绑 override，旧 stop 因
--        sid 不匹配自然失效，不会误关新会话）；
--      其他 origin（非 parent_override）残留行一律不认。
--   4) 设备当日未撤销。续接成功即 open 新 sid 并 bind，旧 sid 立刻失效（一次性、不可重放）。
CREATE OR REPLACE FUNCTION public.r5_override_handoff_active(
  p_family_id text, p_device text, p_session_id text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  today_date date := timezone('Asia/Shanghai', clock_timestamp())::date;
  hit boolean;
BEGIN
  IF p_session_id IS NULL OR p_session_id !~ '^[a-f0-9]{32}$' THEN
    RETURN false;
  END IF;
  SELECT EXISTS (
    SELECT 1 FROM public.r5_game_override o
     WHERE o.family_id = p_family_id
       AND o.device_uid = p_device
       AND o.play_date = today_date
       AND o.scope = 'skip_learning_only'
       AND o.consumed_at IS NOT NULL
       AND o.session_until IS NOT NULL
       AND o.session_until > clock_timestamp()
       AND o.session_id IS NOT NULL
       AND o.session_id = p_session_id
       AND EXISTS (SELECT 1 FROM public.r5_device d
                    WHERE d.device_uid = p_device AND d.family_id = p_family_id
                      AND d.revoked_at IS NULL)
       AND NOT EXISTS (
         SELECT 1 FROM public.r5_usage_session s
          WHERE s.family_id = p_family_id
            AND s.play_date = today_date
            AND s.actor_key = md5(p_device)
            AND s.session_id = p_session_id
            AND s.origin IS DISTINCT FROM 'parent_override')
  ) INTO hit;
  RETURN COALESCE(hit, false);
END $function$;

-- ---------- A3. 显式退出/时间用完关闭窗口时同时解除 sid 绑定（旧 sid 不能再续接） ----------
CREATE OR REPLACE FUNCTION public.r5_override_close(p_family_id text, p_device text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  today_date date := timezone('Asia/Shanghai', clock_timestamp())::date;
BEGIN
  PERFORM public.r5_override_internal_only();
  UPDATE public.r5_game_override
     SET session_until = NULL,
         session_id = NULL
   WHERE family_id = p_family_id AND device_uid = p_device AND play_date = today_date;
END $function$;

-- ---------- B. 导航离开：仅对仍存活的窗口做限时封顶保留（不复活已关闭/过期窗口，不延长原窗口） ----------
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
             THEN least(o.session_until, clock_timestamp() + make_interval(secs => grace))
             ELSE NULL END
   WHERE o.family_id = p_family_id
     AND o.device_uid = p_device
     AND o.play_date = today_date
     AND o.scope = 'skip_learning_only'
     AND o.consumed_at IS NOT NULL
     AND o.session_until IS NOT NULL
     AND o.session_until > clock_timestamp()
     AND EXISTS (SELECT 1 FROM public.r5_device d
                  WHERE d.device_uid = p_device AND d.family_id = p_family_id
                    AND d.revoked_at IS NULL)
  RETURNING 1 INTO hit;
  RETURN hit IS NOT NULL;
END $function$;

-- ---------- C. 4 参数版（普通家庭）：基于生产 3 参数定义改造 ----------
CREATE OR REPLACE FUNCTION public.r5_game_action_v2(
  p_family_id text, p_action text, p_session_id text, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public'
AS $function$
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
  IF p_action NOT IN ('start','tick','stop','status') THEN RAISE EXCEPTION 'R5_INVALID_ACTION' USING ERRCODE='22023'; END IF;
  IF p_action = 'status' THEN RETURN public.r5_weekly_gate_status(p_family_id, false, false); END IF;
  IF p_session_id IS NOT NULL AND p_session_id !~ '^[a-f0-9]{32}$' THEN RAISE EXCEPTION 'R5_INVALID_SESSION_ID' USING ERRCODE='22023'; END IF;
  INSERT INTO public.r5_daily_usage(family_id, play_date) VALUES (p_family_id, today_date) ON CONFLICT DO NOTHING;
  SELECT * INTO u FROM public.r5_daily_usage WHERE family_id = p_family_id AND play_date = today_date FOR UPDATE;
  study_s := public.r5_weekly_gate_status(p_family_id, false, true);
  max_ms := ((study_s->>'daily_seconds')::bigint + (study_s->>'bonus_seconds')::bigint) * 1000;
  IF u.active AND u.last_beat IS NOT NULL THEN
    elapsed_ms := least(20000, greatest(0, floor(extract(epoch FROM (now_ts - u.last_beat)) * 1000)::bigint));
  END IF;
  u.used_ms := u.used_ms + least(elapsed_ms, greatest(0, max_ms - u.used_ms));

  SELECT s2.session_id, s2.origin INTO sid, origin
    FROM public.r5_usage_session s2
   WHERE s2.family_id = p_family_id AND s2.play_date = today_date AND s2.actor_key = md5(uid);
  IF NOT FOUND THEN
    sid := NULL; origin := NULL; live := false;
  ELSE
    live := public.r5_session_live(p_family_id, uid, sid);
    IF origin = 'parent_override' THEN live := live AND public.r5_override_active(p_family_id, uid, false); END IF;
  END IF;

  IF p_action = 'start' THEN
    consumed := public.r5_override_consume(p_family_id, uid);
    IF consumed THEN
      sid := public.r5_session_open(p_family_id, uid, 'parent_override');
      PERFORM public.r5_override_bind_session(p_family_id, uid, sid);
      origin := 'parent_override'; live := true; known := true; session_ok := (u.used_ms < max_ms);
    /* 指令 7826862371 A 项：取消「仅凭设备窗口免密续接」。同一次合法游戏会话内部的
       跨页导航（随机换图等）必须携带旧页内存 sid（一次性 handoff），且服务端确认
       该 sid 是当前 override 绑定、窗口仍存活；续接成功立刻轮换 sid。先于同 sid 活会话
       分支判定，避免旧页 keepalive stop 晚于新页 start 到达时误关新会话。
       外部重新进入没有该 sid，未真实学习达标时一律重新要求家长密码。 */
    ELSIF p_session_id IS NOT NULL
          AND public.r5_override_handoff_active(p_family_id, uid, p_session_id) THEN
      sid := public.r5_session_open(p_family_id, uid, 'parent_override');
      PERFORM public.r5_override_bind_session(p_family_id, uid, sid);
      PERFORM public.r5_override_pause(p_family_id, uid, 150);
      origin := 'parent_override'; live := true; resumed := true; known := true;
      session_ok := (u.used_ms < max_ms);
    ELSIF p_session_id IS NOT NULL AND sid = p_session_id AND live THEN
      PERFORM public.r5_session_beat(p_family_id, uid, p_session_id);
      resumed := true; known := true; session_ok := (u.used_ms < max_ms);
    ELSIF COALESCE((study_s->>'allowed')::boolean, false) THEN
      sid := public.r5_session_open(p_family_id, uid, 'study');
      origin := 'study'; live := true; known := true; session_ok := true;
    ELSE
      IF NOT live THEN
        PERFORM public.r5_session_close(p_family_id, uid, NULL);
        PERFORM public.r5_override_close(p_family_id, uid);
        sid := NULL; origin := NULL;
      END IF;
      session_ok := false; why := COALESCE(study_s->>'reason','SESSION_REQUIRED');
    END IF;
  ELSIF p_action = 'tick' THEN
    IF origin = 'parent_override' THEN
      IF p_session_id IS NOT NULL AND sid = p_session_id AND live THEN
        PERFORM public.r5_session_beat(p_family_id, uid, p_session_id);
        PERFORM public.r5_override_touch(p_family_id, uid);
        known := true; session_ok := (u.used_ms < max_ms);
      ELSE
        /* 指令 7763224522：旧/空/错配 session_id 的迟到 tick 只拒绝本次请求，
           绝不关闭当前有效会话、也不关闭/削弱续接窗口（重复/迟到请求幂等无副作用）。 */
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
      /* 指令 7763224522：无有效会话（如导航 pause 后的续接窗口）时，迟到 tick 不得关闭
         override 续接窗口；仅当本设备自身有存活的非 override 会话时才清理它。 */
      IF live AND sid IS NOT NULL AND p_session_id IS NOT NULL AND p_session_id = sid AND origin IS DISTINCT FROM 'parent_override' THEN
        PERFORM public.r5_session_close(p_family_id, uid, p_session_id);
        sid := NULL; origin := NULL; live := false;
      END IF;
      session_ok := false; why := COALESCE(study_s->>'reason','SESSION_REQUIRED');
    END IF;
  ELSE
    /* 指令 7763224522：stop 必须绑定当前存活的同一 session_id（今日本设备）。
       旧/空/重复/错配标识：只拒绝本次请求，不关闭当前有效会话，也不关闭/削弱续接窗口。 */
    IF p_session_id IS NOT NULL AND sid IS NOT NULL AND p_session_id = sid AND live THEN
      PERFORM public.r5_session_close(p_family_id, uid, NULL);
      /* 导航离开（pagehide / PWA 被系统回收 / 换地图前离开）只做限时封顶保留；
         显式退出与时间用完仍是 close，立即失效。 */
      IF lower(COALESCE(p_reason, 'exit')) = 'navigate' THEN
        PERFORM public.r5_override_pause(p_family_id, uid, 120);
      ELSE
        PERFORM public.r5_override_close(p_family_id, uid);
      END IF;
      sid := NULL; origin := NULL; live := false; session_ok := false;
    ELSE
      session_ok := false; why := 'SESSION_REQUIRED';
    END IF;
  END IF;

  IF u.used_ms >= max_ms THEN
    PERFORM public.r5_session_close(p_family_id, uid, NULL);
    PERFORM public.r5_override_close(p_family_id, uid);
    sid := NULL; origin := NULL; live := false; session_ok := false; known := false;
    why := 'TIME_LIMIT_REACHED';
  END IF;

  u.active := (session_ok AND live);
  UPDATE public.r5_daily_usage SET used_ms = u.used_ms, active = u.active, last_beat = now_ts
   WHERE family_id = p_family_id AND play_date = today_date;

  s := public.r5_weekly_gate_status(p_family_id, false, true);
  s := jsonb_set(s, '{allowed}', to_jsonb(COALESCE(u.active, false)));
  s := jsonb_set(s, '{active}', to_jsonb(COALESCE(u.active, false)));
  s := jsonb_set(s, '{parent_override}', to_jsonb(origin = 'parent_override' AND COALESCE(u.active, false)));
  IF COALESCE(u.active, false) THEN
    s := jsonb_set(s, '{reason}', to_jsonb(CASE WHEN origin = 'parent_override' THEN 'STUDY_PASSED_WITH_WAIVER' ELSE COALESCE(s->>'reason','WEEKLY_ASSESSMENT_PASSED') END));
  ELSE
    s := jsonb_set(s, '{reason}', to_jsonb(COALESCE(why, s->>'reason', 'SESSION_REQUIRED')));
  END IF;
  RETURN s || jsonb_build_object(
    'api','r5_status','action',p_action,'charged_ms',elapsed_ms,
    'active', COALESCE(u.active,false),'active_devices', CASE WHEN u.active THEN 1 ELSE 0 END,
    'session_id', CASE WHEN known THEN sid ELSE NULL END,
    'session_origin', CASE WHEN known THEN origin ELSE NULL END,
    'session_resumed', resumed,'session_bound', known,
    'stop_reason', CASE WHEN p_action = 'stop' THEN lower(COALESCE(p_reason, 'exit')) ELSE NULL END,
    'override_consumed', consumed,
    'heartbeat_seconds', 10,'engine','bound-weekly-1');
END $function$;

-- ---------- D. 4 参数版（MD 多设备家庭）：基于生产 3 参数定义改造 ----------
CREATE OR REPLACE FUNCTION public.r5_game_action_md_v2(p_family_id text, p_action text, p_session_id text, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  today_date date := timezone('Asia/Shanghai', clock_timestamp())::date;
  now_ts timestamptz := clock_timestamp();
  uid text; key text; u record; s jsonb; study_s jsonb;
  max_ms bigint; elapsed_ms bigint := 0;
  consumed boolean := false; resumed boolean := false; known boolean := false;
  sid text; origin text; live boolean := false; session_ok boolean := false;
  playing boolean := false; live_cnt integer := 0; why text;
BEGIN
  uid := public.r5_assert_member(p_family_id, false);
  IF p_action NOT IN ('start','tick','stop','status') THEN
    RAISE EXCEPTION 'R5_INVALID_ACTION' USING ERRCODE='22023';
  END IF;
  IF p_action = 'status' THEN RETURN public.r5_weekly_gate_status(p_family_id, false, false); END IF;
  IF p_session_id IS NOT NULL AND p_session_id !~ '^[a-f0-9]{32}$' THEN
    RAISE EXCEPTION 'R5_INVALID_SESSION_ID' USING ERRCODE='22023';
  END IF;
  key := md5(uid);
  INSERT INTO public.r5_daily_usage(family_id, play_date)
  VALUES (p_family_id, today_date) ON CONFLICT DO NOTHING;
  SELECT * INTO u FROM public.r5_daily_usage
   WHERE family_id = p_family_id AND play_date = today_date FOR UPDATE;
  study_s := public.r5_weekly_gate_status(p_family_id, false, true);
  max_ms := ((study_s->>'daily_seconds')::bigint + (study_s->>'bonus_seconds')::bigint) * 1000;
  SELECT EXISTS (
    SELECT 1 FROM public.r5_usage_session
     WHERE family_id = p_family_id AND play_date = today_date
       AND last_beat > now_ts - interval '45 seconds'
  ) INTO playing;
  IF playing AND u.last_beat IS NOT NULL THEN
    elapsed_ms := least(20000, greatest(0,
      floor(extract(epoch FROM (now_ts - u.last_beat)) * 1000)::bigint));
  END IF;
  u.used_ms := u.used_ms + least(elapsed_ms, greatest(0, max_ms - u.used_ms));
  DELETE FROM public.r5_usage_session
   WHERE family_id = p_family_id AND play_date = today_date
     AND last_beat <= now_ts - interval '45 seconds';

  SELECT s2.session_id, s2.origin INTO sid, origin
    FROM public.r5_usage_session s2
   WHERE s2.family_id = p_family_id AND s2.play_date = today_date
     AND s2.actor_key = key;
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
    /* 指令 7826862371 A 项：仅凭旧 sid 一次性 handoff 续接同一次合法游戏会话内部导航，
       先于同 sid 活会话分支判定（旧页 keepalive stop 晚到也不会误关新会话）；
       外部重新进入无 sid，未达标必须重新家长密码（不重置已扣时长）。 */
    ELSIF p_session_id IS NOT NULL
          AND public.r5_override_handoff_active(p_family_id, uid, p_session_id) THEN
      sid := public.r5_session_open(p_family_id, uid, 'parent_override');
      PERFORM public.r5_override_bind_session(p_family_id, uid, sid);
      PERFORM public.r5_override_pause(p_family_id, uid, 150);
      origin := 'parent_override'; live := true; resumed := true; known := true;
      session_ok := (u.used_ms < max_ms);
    ELSIF p_session_id IS NOT NULL AND sid = p_session_id AND live THEN
      PERFORM public.r5_session_beat(p_family_id, uid, p_session_id);
      resumed := true; known := true; session_ok := (u.used_ms < max_ms);
    ELSIF COALESCE((study_s->>'allowed')::boolean, false) THEN
      sid := public.r5_session_open(p_family_id, uid, 'study');
      origin := 'study'; live := true; known := true; session_ok := true;
    ELSE
      IF NOT live THEN
        PERFORM public.r5_session_close(p_family_id, uid, NULL);
        PERFORM public.r5_override_close(p_family_id, uid);
        sid := NULL; origin := NULL;
      END IF;
      session_ok := false; why := COALESCE(study_s->>'reason', 'SESSION_REQUIRED');
    END IF;
  ELSIF p_action = 'tick' THEN
    IF origin = 'parent_override' THEN
      IF p_session_id IS NOT NULL AND sid = p_session_id AND live THEN
        PERFORM public.r5_session_beat(p_family_id, uid, p_session_id);
        PERFORM public.r5_override_touch(p_family_id, uid);
        known := true; session_ok := (u.used_ms < max_ms);
      ELSE
        /* 指令 7763224522：旧/空/错配 session_id 的迟到 MD tick 只拒绝本次请求，
           不得关闭当前有效会话或 override 续接窗口（此前无条件 close 会误杀新换图会话）。 */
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
      /* 指令 7763224522：无有效会话（如导航 pause 后的续接窗口）时，迟到 MD tick 不得关闭
         override 续接窗口；仅当本设备自身有存活的非 override 会话时才清理它。 */
      IF live AND sid IS NOT NULL AND p_session_id IS NOT NULL AND p_session_id = sid AND origin IS DISTINCT FROM 'parent_override' THEN
        PERFORM public.r5_session_close(p_family_id, uid, p_session_id);
        sid := NULL; origin := NULL; live := false;
      END IF;
      session_ok := false; why := COALESCE(study_s->>'reason', 'SESSION_REQUIRED');
    END IF;
  ELSE
    /* 指令 7763224522：MD stop 同样必须绑定当前存活的同一 session_id（今日本设备）；
       旧/空/重复/错配标识只拒绝本次请求，不关闭当前有效会话，也不关闭/削弱续接窗口。 */
    IF p_session_id IS NOT NULL AND sid IS NOT NULL AND p_session_id = sid AND live THEN
      PERFORM public.r5_session_close(p_family_id, uid, NULL);
      /* 导航离开只对存活窗口做限时封顶保留；显式退出与时间用完仍是 close，立刻失效。 */
      IF lower(COALESCE(p_reason, 'exit')) = 'navigate' THEN
        PERFORM public.r5_override_pause(p_family_id, uid, 120);
      ELSE
        PERFORM public.r5_override_close(p_family_id, uid);
      END IF;
      sid := NULL; origin := NULL; live := false; session_ok := false;
    ELSE
      session_ok := false; why := COALESCE(study_s->>'reason', 'SESSION_REQUIRED');
    END IF;
  END IF;

  IF u.used_ms >= max_ms THEN
    PERFORM public.r5_session_close(p_family_id, uid, NULL);
    PERFORM public.r5_override_close(p_family_id, uid);
    sid := NULL; origin := NULL; live := false; session_ok := false; known := false;
    why := 'TIME_LIMIT_REACHED';
  END IF;

  SELECT count(*)::integer INTO live_cnt
    FROM public.r5_usage_session
   WHERE family_id = p_family_id AND play_date = today_date;
  UPDATE public.r5_daily_usage
     SET used_ms = u.used_ms, active = (live_cnt > 0), last_beat = now_ts
   WHERE family_id = p_family_id AND play_date = today_date;

  s := public.r5_weekly_gate_status(p_family_id, false, true);
  s := jsonb_set(s, '{allowed}', to_jsonb(COALESCE(session_ok AND live, false)));
  s := jsonb_set(s, '{active}', to_jsonb(live_cnt > 0));
  s := jsonb_set(s, '{parent_override}',
        to_jsonb(origin = 'parent_override' AND COALESCE(session_ok AND live, false)));
  IF COALESCE(session_ok AND live, false) THEN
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
    'active', (live_cnt > 0),
    'active_devices', live_cnt,
    'session_id', CASE WHEN known THEN sid ELSE NULL END,
    'session_origin', CASE WHEN known THEN origin ELSE NULL END,
    'session_resumed', resumed,
    'session_bound', known,
    'stop_reason', CASE WHEN p_action = 'stop' THEN lower(COALESCE(p_reason, 'exit')) ELSE NULL END,
    'override_consumed', consumed,
    'heartbeat_seconds', 10,
    'engine', 'bound-md-1');
END;
$function$;

GRANT EXECUTE ON FUNCTION public.r5_game_action_md_v2(text, text, text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.r5_game_action_md_v2(text, text, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.r5_game_action_v2(text, text, text, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.r5_game_action_v2(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.r5_override_pause(text, text, integer) TO service_role;
REVOKE ALL ON FUNCTION public.r5_override_pause(text, text, integer) FROM PUBLIC, anon, authenticated;


GRANT EXECUTE ON FUNCTION public.r5_override_handoff_active(text, text, text) TO service_role;
REVOKE ALL ON FUNCTION public.r5_override_handoff_active(text, text, text) FROM PUBLIC, anon, authenticated;
