// Review filters over one extraction, not steps that run in turn. A count is
// the number of candidate procedures, never a completion score, and one
// procedure may appear under several filters or under none.
//
// A filter is a list of terms, and one matching term is enough. "a+b" needs
// both. "!flag" is a review flag, "@…" a property of the procedure, "*" every
// procedure, and any other word a topic from review.mjs.
const schedule = [
  ['inventory','*','objects procedures pictures encoding','프로젝트 추출과 문자 인코딩','Project extraction and character set'],
  ['guarded','errors !error-handler','handlers labels','오류 처리 목적지 연결','Error handler destinations'],
  ['inventory','database @tx','transactions components receivers paths','데이터 접근과 거래 호출','Database calls and transactions'],
  ['guarded','control !dispatch','controls layout resolved','컨트롤 배열과 표의 행·열','Control arrays and grid cells'],
  ['guarded','branch !branch-target','labels calls members','분기와 폼 내부 호출','Branches and local method calls'],
  ['review','strings','usage lines','문자열 연결과 리터럴 순서','String assembly and literal order'],
  ['guarded','@parameters !unknown-argument','prototypes signatures arguments alternatives','인수 개수와 값·참조 전달','Argument count and passing convention'],
  ['review','members+branch','members blocks lines','폼 변수와 분기별 대입','Form state across branches'],
  ['inventory','!empty-body !unmapped-range !decompile-failed !untranslated-instruction','blocks gaps gapInstructions issues','빈 본문과 옮기지 못한 코드','Empty bodies and code that was not translated'],
  ['review','arrays','usage manualChecks','배열 차원과 그래프 인수','Array dimensions and graph inputs'],
  ['guarded','events !generated-event @event','events bindings prototypes','이벤트 인수와 실행 경로','Event signatures and routes'],
  ['inventory','external @calls','calls declarations components','공통 함수와 외부 참조','Shared routines and external references'],
  ['inventory','external strings+members','members declarations components','문자열 호출과 32비트 의존성','Text calls and 32-bit dependencies'],
  ['review','messages','usage layout','메시지와 상태 표시','Messages and status updates'],
  ['review','dates','usage manualChecks','날짜 범위와 경계 연산','Date boundaries and arithmetic'],
  ['review','branch+control+arithmetic','blocks lines manualChecks','배분 분기와 셀 쓰기','Allocation branches and grid writes'],
  ['review','@calls+arithmetic','prototypes calls issues','공통 조회와 수치 인수','Common lookups and numeric arguments'],
  ['review','layout+dates export','layout usage','달력 위치와 모달·인쇄 동작','Calendar layout, focus and printing'],
  ['review','fields','usage lines','레코드 필드와 보고서 셀','Recordset fields and report cells'],
  ['review','@event+branch @event+layout','events labels switches layout','버튼 분기와 화면 배치','Button routes and view state'],
  ['review','format+dates format+properties','usage controls','월별 표시와 입력값 검증','Monthly captions and input validation'],
  ['review','@tx fields+arithmetic','transactions paths manualChecks','거래별 집계와 계산식','Transaction grouping and formulas'],
  ['review','loops+branch loops+fields','blocks manualChecks','처리 단위와 중복 판정','Batch bounds and duplicate checks'],
  ['review','office','usage handlers manualChecks','스프레드시트 오류와 차트','Spreadsheet failures and charts'],
  ['review','variants loops+arithmetic','prototypes usage manualChecks','수량 자료형과 반복문','Quantity types, variants and loops'],
  ['review','timing office+arithmetic','usage manualChecks','분할·반올림·대기와 통합 문서','Splitting, rounding, timing and workbooks'],
  ['guarded','properties+members !inferred-member','resolved bindings changes','속성의 수신 객체 확인','Property receiver disambiguation'],
  ['inventory','*','procedures blocks paths routes manualChecks','전체 대조와 이관 검증 계획','Coverage, path review and migration checks'],
];

export const rounds=schedule.map(([mode,filter,evidence,ko,en],i)=>({
  id:i+1,mode,filter:filter.split(' '),evidence:evidence.split(' '),ko,en,
}));
const structural={
  '*':()=>true, '@tx':q=>q.tx>0, '@calls':q=>q.calls>0,
  '@event':q=>q.kind==='event', '@parameters':q=>q.parameters>0,
};
export const matches=(q,term)=>term.split('+').every(k=>structural[k]?structural[k](q):
  k.startsWith('!')?q.issues.includes(k.slice(1)):q.topics.includes(k));
export function assignRounds(rows,emit) {
  const counts=rounds.map(()=>0);
  for (const q of rows) {
    q.rounds=[];
    for (const r of rounds) if (r.filter.some(term=>matches(q,term))) {
      q.rounds.push(r.id);
      counts[r.id-1]++;
    }
  }
  for (const r of rounds) emit(r.id,r.mode,r.en,r.ko,counts[r.id-1],r.filter.join('|'),r.evidence.join('|'));
  return counts;
}
