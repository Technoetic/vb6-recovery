// A review view over one extraction. "Hits" are candidate procedures, never a
// completion score. A procedure may appear in several views or in none.
const schedule = [
  ['inventory','*','objects procedures pictures encoding','프로젝트 추출과 문자 인코딩','Project extraction and character set'],
  ['guarded','errors !error-handler','handlers labels','오류 처리 목적지 연결','Error handler destinations'],
  ['inventory','database @tx','transactions components receivers paths','데이터 접근과 거래 호출','Database calls and transactions'],
  ['guarded','control !dispatch','controls layout resolved','컨트롤 배열과 표의 행·열','Control arrays and grid cells'],
  ['guarded','branch !branch-target @calls','labels calls members','분기와 폼 내부 호출','Branches and local method calls'],
  ['review','strings','usage lines','문자열 연결과 리터럴 순서','String assembly and literal order'],
  ['guarded','arguments !unknown-argument','signatures arguments alternatives issues','인수 개수와 값·참조 전달','Argument count and passing convention'],
  ['review','members branch','members blocks lines','폼 변수와 분기별 대입','Form state across branches'],
  ['inventory','!empty-body !unmapped-range !decompile-failed','blocks gaps gapInstructions issues','빈 본문과 도달하지 못한 영역','Empty bodies and uncovered ranges'],
  ['review','arrays control','usage manualChecks','배열 차원과 그래프 인수','Array dimensions and graph inputs'],
  ['guarded','events !generated-event @event','events bindings signatures','이벤트 인수와 실행 경로','Event signatures and routes'],
  ['inventory','external @calls','calls declarations components','공통 함수와 외부 참조','Shared routines and external references'],
  ['inventory','strings members external','members declarations components','문자열 호출과 32비트 의존성','Text calls and 32-bit dependencies'],
  ['review','messages control','usage layout','메시지와 상태 표시','Messages and status updates'],
  ['review','dates arithmetic','usage manualChecks','날짜 범위와 경계 연산','Date boundaries and arithmetic'],
  ['review','branch control arithmetic','blocks lines manualChecks','배분 분기와 셀 쓰기','Allocation branches and grid writes'],
  ['review','arithmetic !unknown-argument @calls','signatures calls issues','공통 조회와 수치 인수','Common lookups and numeric arguments'],
  ['review','layout dates export','layout usage','달력 위치와 모달·인쇄 동작','Calendar layout, focus and printing'],
  ['review','fields export','usage lines','레코드 필드와 보고서 셀','Recordset fields and report cells'],
  ['review','@event branch layout','events labels switches layout','버튼 분기와 화면 배치','Button routes and view state'],
  ['review','format dates properties','usage controls','월별 표시와 입력값 검증','Monthly captions and input validation'],
  ['review','@tx fields arithmetic','transactions paths manualChecks','거래별 집계와 계산식','Transaction grouping and formulas'],
  ['review','loops branch fields','blocks manualChecks','처리 단위와 중복 판정','Batch bounds and duplicate checks'],
  ['review','office errors','usage handlers manualChecks','스프레드시트 오류와 차트','Spreadsheet failures and charts'],
  ['review','variants arithmetic loops','signatures usage manualChecks','수량 자료형과 반복문','Quantity types, variants and loops'],
  ['review','timing arithmetic office','usage manualChecks','분할·반올림·대기와 통합 문서','Splitting, rounding, timing and workbooks'],
  ['guarded','properties !dispatch members','resolved bindings changes','속성의 수신 객체 확인','Property receiver disambiguation'],
  ['inventory','*','procedures blocks paths routes manualChecks','전체 대조와 이관 검증 계획','Coverage, path review and migration checks'],
];

export const rounds=schedule.map(([mode,filter,evidence,ko,en],i)=>({
  id:i+1,mode,filter:filter.split(' '),evidence:evidence.split(' '),ko,en,
}));
export function assignRounds(rows,emit) {
  const matches=(q,k)=> k==='*' || (k==='@tx' && q.tx) || (k==='@calls' && q.calls) ||
    (k==='@event' && q.kind==='event') || (k.startsWith('!') ? q.issues.includes(k.slice(1)) : q.topics.includes(k));
  const counts=rounds.map(()=>0);
  for (const q of rows) {
    q.rounds=[];
    for (const r of rounds) if (r.filter.some(k=>matches(q,k))) {
      q.rounds.push(r.id);
      counts[r.id-1]++;
    }
  }
  for (const r of rounds) emit(r.id,r.mode,r.en,r.ko,counts[r.id-1],r.filter.join('|'),r.evidence.join('|'));
  return counts;
}
