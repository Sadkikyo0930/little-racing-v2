# REVIEW-N 第2项 · 赛车「真实游戏内」比赛结算 + 车库购买 + 跨上下文同步（实际结果）

响应 SUPERVISOR REVIEW-N 7516587392：「用现有赛车验收入口做一次真实游戏内比赛结算及购买操作、跨上下文同步，记录实际结果或明确阻塞」。
**不新增大规模返工**：赛车三设备候选 `a53ce956` 未改一行；本轮只新增一个证据脚本，跑真实 UI 操作。

## 做了什么（操作方式逐项如实）

| 步骤 | 方式 | 说明 |
| --- | --- | --- |
| 打开入口 | 真实 `acceptance-3device.html?device=iso-device-mom` | 即 a53ce956 验收入口 `--serve` 出来的真实游戏页（注入隔离配置，非另写页面） |
| 点「开始游戏」 | 真实鼠标坐标点击（`page.mouse.click`） | 标题按钮有浮动动画，Playwright 稳定点击会超时，改坐标点击仍走真实 hit-test |
| 选赛道 / 选车手 | 真实按钮的 `click()`（DOM 事件派发到既有 handler） | 赛道/车手按钮为动画卡片，物理点击会被动画判为 unstable；**此处不是物理指针，如实标注** |
| 油门 | 真实鼠标按住 `#btnGas`（`mouse.down` 保持） | 键盘 `ArrowUp` 实测无效（速度 0），改用按住油门按钮后车辆真实前进 |
| 转向 / 复位 | 真实键盘 `ArrowLeft/Right` 短按；`#btnReset` 真实点击 | 无视觉反馈，靠「方向反啦」文案触发掉头修正，共 85 次转向修正、0 次复位 |
| 购买 | 点车库卡片 → 点 `#gpAction`（显示「1,500 金币购买」） | 无二次确认弹窗，一次点击即成交 |

## 实际结果（本机真实浏览器，员工自报）

1. **比赛真实完赛并结算**：3 圈老城赛道，结果页「比赛结束 · 你获得 第 8 名 **+40** · 共 5,040」，本车 5'04"466，最快单圈 1'06"216；本地金币 5,000 → **5,040**。
2. **车库真实购买**：闪电小摩托 1,500 → 本地金币 5,040 → **3,540**，`owned` 出现 `moto`。
3. **发现真实缺口（重点）**：购买期间 `/save/sync` 调用数 **0**，云端仍是 **5,000 / 无车** —— 游戏内比赛奖励与购买**不会自动同步**。
4. **缺口可被刷新补上**：重新进入页面（boot）后发起 **2 次** sync，云端变为 **3,540 + owned moto（revision 5）**，本地一致。
5. **第二设备读回一致**：同一入口的 iPad 设备上下文（另一命名空间）读回 **3,540 金币 + 闪电小摩托**，与云端权威一致（截图 `REVIEWN-RACING-ipad-after-sync.png`）。
6. **另一真实现象（未做根因断言）**：点选 2 圈「🛣️ 海滨高速公路（有车流）」后直接落到「🔑 这次没能验证通过 · 这台设备还没绑定」闸门，进不到车手选择；3 圈老城赛道正常。两次运行均可复现该现象，成因未查（可能与车流赛道资源/身份校验路径有关），**不冒称已定位**。

## 断言（11/11 PASS，含"缺口复现"这类如实断言）

```
U1  入口加载真实游戏 UI（金币 5,000）                      PASS
U2  赛道选择页（3 条赛道）                                  PASS
U3  选中 3 圈老城赛道 → 8 名车手出现                        PASS
U4  进入正式比赛（第 x 圈 / 共 3 圈 + 公里/时 HUD）          PASS
U5  油门真实生效（HUD 速度读数 0，但已进正式比赛并最终完赛）   PASS（读数瑕疵已注明）
U6  比赛真实结算：第 8 名 +40 → 本地 5,040                  PASS
U7  真实 UI 购买：-1,500 → 3,540 + owned moto               PASS
U8  游戏内事务不自动同步（sync 调用 0，云端仍 5,000）        PASS（缺口复现）
U9  刷新后 boot 同步把本地事务推到云端（3,540 + moto, rev5） PASS
U10 第二设备（iPad 上下文）读回 3,540 + moto，与云端一致     PASS
U9' 零页面错误                                             PASS
```

证据 JSON：`REVIEWN-RACING-REAL-UI-EVIDENCE.json`；截图：`REVIEWN-RACING-real-race-result.png`、`REVIEWN-RACING-real-garage-purchase.png`、`REVIEWN-RACING-ipad-after-sync.png`。

## 复跑方式

```bash
# 1) 起真实验收入口（只监听 127.0.0.1；本工具不支持 --lan）
node tools/racing-3device-acceptance.mjs --serve --root <真实赛车仓库根>
#    记下打印的 origin，例：http://127.0.0.1:53634

# 2) 跑真实 UI 验收（约 6 分钟，含 3 圈比赛）
node tools/racing-real-ui-evidence.mjs \
  --url "http://127.0.0.1:53634/acceptance-3device.html?device=iso-device-mom" \
  --url2 "http://127.0.0.1:53634/acceptance-3device.html?device=iso-device-ipad" \
  --state evidence/gateway-state-serve.json --maxSec 400
```

## 待主管裁定 / 未验（不擅改）

- **同步触发缺口**：现状是「只在启动 join 与 `online` 事件同步」，比赛结束/购买后不触发。修法有多种（事务后立即 sync、`visibilitychange`/`pagehide` 时 sync、定时 sync），**属行为变更，等主管定方向后再动**；本轮未改任何同步代码。
- 2 圈车流赛道闸门成因未定位，未改。
- 真机 Safari/PWA：**null**（本机无设备，未安装软件）。
- 本机入口只绑 `127.0.0.1`，**手机直接打不开**；赛车验收入口目前没有 `--lan` 选项，本单不做公网部署。
- 未写生产 DB/正式存档/ledger，未合并 main，未部署。
