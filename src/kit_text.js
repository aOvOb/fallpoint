// 인양사의 스킬과 패시브 설명 문구. 거점 인양사 탭(hub_crew.js)과 일시정지 화면(screens.js)이 같이 쓴다.
// 순수 모듈이다. 스킬 설명은 skilldefs.js의 desc를 쓰고, 표에 설명이 없는 하람의 스킬과 활공만 여기서 채운다.
import { CHARACTERS } from './kits.js';
import { SKILL_DEFS } from './skilldefs.js';

// 하람의 스킬 설명과 활공 설명(기본 스킬 표 data.js에는 설명이 없다)
export const BASE_DESC = {
  shatter: '조준한 곳으로 파쇄탄을 쏜다. 터지면서 주변의 적에게 피해를 준다.',
  orbital: '조준한 곳에 잠시 뒤 궤도 포격이 떨어진다. 맞은 적은 잠깐 멈춘다.',
  dive: '높은 곳에서 아래의 적에게 내리꽂는다. 높이 떨어질수록 세다.',
  dash: '조이스틱 방향으로 짧게 점멸한다. 달리는 동안 잠깐 피해를 받지 않는다.',
  glide: '공중에서 점프를 누르면 2.5초 동안 이동 속도가 70% 오르고 천천히 떨어지며 난다.',
};
// 패시브 설명. 값은 CHARACTERS[id].passive.p와 맞춘다.
export const PASSIVE_DESC = {
  haram: '특별한 패시브는 없다. 장비와 카드로 키운다.',
  noeul: '맞붙기: 5 m 안에 적이 있으면 받는 피해가 20% 줄고, 기본 공격으로 처치하면 체력을 조금 되찾는다. 표식 붙은 적에게는 치명타 확률이 15% 오른다.',
  garam: '자리 잡기: 1.5초 동안 가만히 서 있으면 주는 피해가 15% 오르고 받는 피해가 10% 줄어든다. 움직이면 사라진다. 버티기 자세 중에는 늘 켜져 있다.',
  narae: '높이 뜨기: 떠 있는 동안 주는 피해가 25% 오르고 받는 피해가 15% 줄어든다.',
  yeoul: '사냥감: 묶이거나 느려진 모든 적에게 주는 피해가 25% 오른다. 보스는 묶이거나 느려지지 않아 해당하지 않는다.',
  daon: '불어나는 떼: 적을 5마리 처치할 때마다 달려드는 반디가 하나 저절로 나간다.',
};

// 일시정지 화면용 목록: A, B, C, 이동기, 공중 기술, 패시브 순서. 항목은 { tag, id(스킬 id, 패시브는 null), name, desc }.
// 패시브 문구는 "이름: 설명" 꼴이면 이름과 설명으로 나눈다.
export function kitSkillList(charId) {
  const ch = CHARACTERS[charId] || CHARACTERS.haram;
  const tags = ['A', 'B', 'C'];
  const out = [];
  for (let i = 0; i < ch.skills.length; i++) {
    const d = SKILL_DEFS[ch.skills[i]];
    out.push({ tag: tags[i], id: ch.skills[i], name: d.name, desc: d.desc || BASE_DESC[ch.skills[i]] || '' });
  }
  const dd = SKILL_DEFS[ch.dash];
  out.push({ tag: '이동기', id: ch.dash, name: dd.name, desc: dd.desc || BASE_DESC[ch.dash] || '' });
  const ad = SKILL_DEFS[ch.air];
  out.push({ tag: '공중', id: ch.air, name: ad.name, desc: ad.desc || BASE_DESC[ch.air] || '' });
  const text = PASSIVE_DESC[CHARACTERS[charId] ? charId : 'haram'] || '';
  const cut = text.indexOf(': ');
  out.push({ tag: '패시브', id: null, name: cut > 0 && cut <= 10 ? text.slice(0, cut) : '패시브', desc: cut > 0 && cut <= 10 ? text.slice(cut + 2) : text });
  return out;
}
