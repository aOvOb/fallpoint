# 오케스트레이션 메모

웨이브 4 이후 coder 지시에 반드시 넣을 주의사항이다(웨이브 0~2 리뷰, opus).

1. `rollHit`은 `stats.condDmgPct`를 안에서 더한다. 호출자는 잿더미 4의 버프 같은 상황 값만 넘긴다. `flatDamage`는 `coef = amount / stats.atk`로 `rollHit`을 쓴다.
2. `rollDrop`과 `createItem`은 할당한다. `combat.dropLoot`에서 호출하는 줄에 `// alloc-ok: 드롭`을 붙인다.
3. `spawnEnemy`는 재사용 레코드의 모든 필드를 초기화하고 `serial++` 한다. 대상 필드는 `sealRef`, 상태 이상, 보호막, `despawnT`, `isElite`, `variant`, `beams`다. `resetStagePools`는 `alive`만 끈다.
4. `segmentBlocked`의 대상 끝점은 적의 발이 아니라 몸 중심 `y + height x 0.5`로 준다.
5. `stage.js`는 `buildStageLayout` 결과를 `stageIndex`별로 캐시한다. `Interactable.sealAlive`는 수, `kind`는 `CHEST_KINDS` 문자열이다.

기타:
- Git Bash에서 스모크는 `MSYS_NO_PATHCONV=1`을 붙인다. 끝나면 `npm run smoke:sweep`.
- 탄 궤적이 1픽셀 선(LineSegments)이라 휴대폰에서 가늘 수 있다. 조립 후 화면 확인.
- 아티팩트 하위 폴더 모듈 로드는 시험 게시(https://claude.ai/artifact/XhCThBK4t5r7v1SgdCoupw)로 사용자 확인 대기.
- hud.js가 장비 이름을 자체로 만든다. items.js의 itemName과 중복이므로 G3 후 itemName을 쓰도록 정리한다.
- view.js 규약(T25 bosses에 전달): 보스 `beams[i].angle`은 xz 평면에서 `Math.atan2(dz, dx)`, 방향 벡터 `(cos, sin)`. yaw는 0이면 -z를 본다. 보스 광선과 뜬눈 조준선은 view.js가 그린다(fx 이벤트 불필요).
- combat 규약(T21 effects): `onCrit` 사건은 기본 공격 적중마다 발행되고 `ev.isCrit`로 구분한다. 처리기는 반드시 isCrit를 확인한다.
- combat 규약(T26 stage, T28 main): 플레이어 체력이 0이 되어도 combat은 phase를 바꾸지 않는다. stage나 main이 `hp<=0`을 감지해 사망 처리한다.
- 공방 다시 뽑기: 굴린 뒤 고르기 전 후보가 탭 메모리에만 있어 새로고침하면 재료만 사라진다. 최종 리뷰 때 저장에 대기 후보를 둘지 결정.
- smoke:sweep은 다른 coder가 돌리는 스모크 Chrome까지 끈다. 병렬 웨이브 중에는 각자 sweep 대신 자기 스모크 종료만 확인하게 하고, sweep은 관문에서만.
- screens 규약(T28 main): 완주 화면 "거점으로"와 일반 "귀환"은 둘 다 `onReturn`을 부른다. main이 `mode.isFinalDepth`로 `settleRunEnd`에 'clear' 또는 'return'을 준다. `onEquip(bagIndex)`는 `bagSecured` 기준 인덱스이고 main이 `equipFromBag` 뒤 `refreshPlayerStats`를 한다. 설정 변경은 save.settings에만 쓰이므로 main이 입력 감도와 오디오 볼륨에 반영한다. sim은 `stageTime`, `stageKills`를 채워야 한다.
- effects 규약(T28 main, sim): 시작과 장착 변경 때 `buildEffects(run.player.stats, run.effects)`. (setFireWeapon 주입은 제거됨, effects가 fireWeapon을 직접 import). 처리기가 `run.scratch.effect`와 combat 버퍼를 쓴다.
- player 규약(T25~T28): 한 프레임 순서는 stepPlayer, stepPlayerShots, 적 처리, stepStrikes, stepZones. stepPlayer는 카메라 pose를 갱신하지 않으므로 main이 cameraPose를 호출한다. 보스나 stage가 ENEMY_AREA 타격을 만들 때 s.variant(0~3)를 정하면 정예 변형 효과가 붙는다. 플레이어에게 주는 피해는 모두 damagePlayer를 거친다.
- enemies 규약: stepEnemies는 보스를 건드리지 않는다(bosses.js 담당). stepSpawner 첫 호출에서 spawn.timer<=0이면 바로 무리 생성, 스테이지 시작 때 spawn.timer는 stage.js가 정한다. stage.js는 spawnEnemy 반환 적에 sealRef를 직접 붙인다. 적 탄 variant 0 없음, 1 작열, 2 서리, 3 차폐.
- 정리 거리: effects.js L10이 spawnStrike에 radius*aoe를 넘기지만 player가 무시한다. 리뷰 때 effects에서 *aoe 제거.
- bosses 규약(T26 stage): startStage에서 run.bossEnhanced를 채운 뒤 spawnBoss. run.threat는 보스 등장 순간 값이 fixedC로 고정된다. 에이론은 분화구 중앙 좌표로 spawnBoss. 보스 사망 시 combat.killEnemy가 beacon.bossDead를 세운다. fadeAllEnemies는 보스를 지우지 않는다.
- 프레임 순서(T27 sim, 보스 포함): stepPlayer, stepPlayerShots, stepEnemies, stepBoss, stepEnemyShots, stepStrikes, stepZones, stepEnemyStatus.
- 확인 필요: 보스 광선 판정은 플레이어 발밑 지면 기준인데 view는 보스 아래 지면 +0.5에 그린다(언덕에서 보이는 위치와 판정이 어긋날 수 있음). 에이론 소환과 탄막 예고는 boss.tele로만 노출되니 view.js가 읽는지 확인.

## 웨이브 3~5 리뷰(opus) 결과, T26~T28 연결 체크리스트

1. stepSim 순서는 설계 4.20 그대로. stage가 `outcome === 'stageResult'`를 내면 main이 결과 화면 전에 `runlogic.secureStage(save, run)`를 부르고 저장한다(바닥 드롭 자동 수령, bagStage를 bagSecured로, pendingRun 갱신).
2. `startStage` 초기화: run의 `spawn.timer`, `beacon` 전 필드, `prompt`, `phase`, `outcome=null`, `stageTime`, `stageKills`, `pendingSettle=false`, `deadT=0`. player의 x, y, z, `onGround=true`, vy, dashT, burnT, burnDps, slowT, slowPct, `target=null`. 스킬 쿨다운은 유지.
3. 사망: hp<=0이면 `PHASE.DEAD`, `deadT`를 0부터 올림(view가 씀). `DEATH_DELAY` 뒤 `outcome='dead'`.
4. 비컨: COMPLETE 때 `state=DONE`, `fadeAllEnemies`(적 탄, 적 타격, 적 지대까지 정리), `pendingSettle=true`. 결과 진입은 그다음 비컨 상호작용 때. HUD는 `phase === COMPLETE`를 본다.
5. 봉인함: stage가 `sealRef`를 직접 연결. `sealAlive`는 killEnemy만 줄인다. 처치로 0이 될 때 sealed 드롭을 한 번만(`Interactable.claimed`). 봉인함 정예 종류에서 seed(씨앗폭)는 뺀다.
6. 지정 보급함은 `rollDrop(..., run.qBonus, { category })` 다음 `spawnDrop`. `dropLoot`는 opts를 받지 않는다. 대형 보급함의 추가분 출처는 'small'.
7. variant 표기: 적 탄과 타격은 숫자 0~3, `damagePlayer`와 Enemy.variant는 문자열. 보스 ENEMY_AREA 피해는 `enemyDmgScale(tier, fixedC)`를 곱한 절대값.
8. sim: `newRun`에서 `buildEffects`. 결과 화면 장착 뒤 `runlogic.refreshRun(run, save)`(run.equipped 재구성, refreshPlayerStats, buildEffects, pendingRun.securedItems 갱신) 후 저장. 자동 플레이 중에는 `input.enabled=false`.
9. main: 출격은 `canSortie` 확인, 통계 증가. 프레임마다 pendingSettle이면 정산 후 저장, `cameraPose`, 그리기, `clearFx`. `run.camera.halfFovH = engine.halfFovH`. 마지막 깊이 결과 진입 때 secureStage 다음 바로 `settleRunEnd('clear')`와 저장(완주 화면에서 앱을 닫아도 보상 유지). 완주 화면에는 장착 버튼이 없다.
10. effects는 player 위 층으로 올라가 fireWeapon을 직접 import한다(완료, 1b563b5).
- 완주 처리 결정(T28 main): 마지막 깊이 완료 후 비컨 상호작용 때 main은 secureStage, settleRunEnd('clear'), 저장을 하고 스테이지 결과 화면 대신 원정 종료 화면(showRunEnd, RunSummary의 items와 완주 보상 표시)을 바로 띄운다. screens의 완주 카드("거점으로 돌아가면 정산합니다", bagSecured 목록)는 이 경로에서 쓰지 않는다. 마무리 단계에서 완주 카드 문구 정리.
- 정산 규약(T28 main, 수정 D 확정):
  - `secureStage(save, run) -> number`, `refreshRun(run, save) -> void`. refreshRun은 buildEffects를 부르지 않는다(순환). main이 직접 부른다.
  - 깊이 완료: settleDepthComplete(COMPLETE 순간) → 결과 진입 때 secureStage → 마지막 깊이면 settleRunEnd('clear') → 저장.
  - 결과 화면 장착: equipFromBag(save, run.bagSecured, i) → refreshRun → buildEffects → 저장.
  - settleRunEnd는 같은 run에 두 번 불려도 첫 결과를 돌려주고 중복 지급하지 않는다.
- stage 규약(T27 sim, T28 main, 6956690):
  - stageTime은 sim이 매 프레임 `run.stageTime += dt`. stageKills는 killEnemy가 올린다. sim은 stepStage보다 먼저 run.threat를 갱신한다.
  - stepStage는 outcome !== null이면 아무것도 안 한다. interact 입력은 stage가 소비한다.
  - 사망: hp<=0 본 프레임에 phase=DEAD, deadT=0. DEATH_DELAY 뒤 outcome='dead'.
  - 완료: phase=COMPLETE, beacon.state=DONE, pendingSettle=true(main이 settleDepthComplete 후 저장). 그다음 비컨 interact 때 outcome='stageResult'(main이 secureStage).
  - 레이아웃은 stageIndex별 모듈 캐시이고 원정 사이에 공유되므로 수정 금지.
  - fx: CHEST_OPEN, BEACON_ON, BEACON_DONE, ITEM_PICKUP, TOAST(ref에 고정 문구).
