// Every review flag in one place.
//   3  do not use the line as it stands: text is missing or known to be incomplete
//   2  confirm before use: an inference or a gap that affects the reading
//   1  note: explained by the compiler or by the file itself
// Levels 2 and 3 count as flagged and make --strict fail.
const table = {
  'decompile-failed': [3, 'The engine could not produce this body.', '본문을 만들지 못했습니다.'],
  'decode-warning': [3, 'The decoder reported a problem.', '명령을 읽는 중에 문제가 있었습니다.'],
  'untranslated-instruction': [3, 'An instruction has no source form here. The comment keeps its name and address.', '소스로 옮기지 못한 명령입니다. 이름과 주소를 주석으로 남겼습니다.'],
  'unknown-argument': [3, 'A question mark occupies a value or argument position.', '값이나 인수 자리에 물음표가 남았습니다.'],
  'unresolved-expression': [3, 'An unresolved expression remains outside quoted text.', '풀지 못한 식이 남았습니다.'],
  'register': [3, 'A low-level register survives in the expression.', '식에 CPU 레지스터 이름이 남았습니다.'],
  'branch-target': [3, 'A branch or handler target has no unique local label.', '이동할 자리의 레이블이 없거나 둘 이상입니다.'],
  'lost-branch': [3, 'The code jumps through a table or a local subroutine that the text does not show.', '분기표나 GoSub가 있는데 소스에는 나타나지 않았습니다. 갈래들이 차례로 이어져 보입니다.'],
  'duplicate-label': [3, 'Two labels use the same identifier.', '같은 이름의 레이블이 둘 이상입니다.'],
  'encoding-loss': [3, 'A legacy encoding cannot represent this line. Use the UTF-8 copy.', '이 행을 옛 문자표로 옮길 수 없습니다. UTF-8 사본을 쓰세요.'],
  'missing-line-number': [2, 'The file records a line number whose place in the text is not known. Erl can return it.', '기록된 행 번호를 놓을 자리를 정하지 못했습니다. Erl이 그 번호를 돌려줄 수 있습니다.'],
  'dispatch': [2, 'A late-bound member or interface slot lacks a confirmed name.', '멤버 이름을 확정하지 못했습니다.'],
  'error-handler': [2, 'The error destination requires a separate source or table check.', '오류 처리 목적지를 확정하지 못했습니다.'],
  'empty-body': [2, 'No statement was recovered. Check the instruction record.', '복원된 문장이 없습니다. 명령 기록을 확인하세요.'],
  'engine-helper': [2, 'A compiler or runtime helper remains visible.', '컴파일러 보조 함수가 그대로 남았습니다.'],
  'unmapped-range': [2, 'Code outside the control-flow walk needs a separate check.', '흐름으로 도달하지 못한 코드가 있습니다.'],
  'owner-guess': [2, 'Container attribution was inferred from layout.', '속한 파일을 배치 순서로 추정했습니다.'],
  'missing-owner': [2, 'This procedure has no matched object.', '속한 객체를 찾지 못했습니다.'],
  'duplicate-name': [2, 'Two procedures of one object have the same name, or two modules of the project do. The later module got a number behind its name.', '한 객체의 두 프로시저나 프로젝트의 두 모듈이 같은 이름을 씁니다. 뒤에 나오는 모듈은 이름 끝에 번호를 붙였습니다.'],
  'generated-event': [2, 'An event slot still has a generic name.', '이벤트 이름을 확정하지 못했습니다.'],
  'inferred-member': [2, 'A member name comes from context, not from a type record.', '형식 기록이 아니라 앞뒤 문맥으로 정한 멤버 이름입니다.'],
  'transaction-review': [2, 'An explicit path ends or changes context before a matching action.', '커밋이나 롤백 없이 끝나는 경로가 있습니다.'],
  'transaction-offset': [2, 'The displayed transaction name and the call offset disagree.', '거래 호출의 이름과 호출 자리가 다릅니다.'],
  'embedded-control': [2, 'A name or a line contained characters that cannot stand there, such as control characters. A space, an underscore or U+FFFD stands in their place. A name that does not start with a letter got an n in front.', '이름이나 행에 쓸 수 없는 문자(제어 문자 등)가 있었습니다. 그 자리에 빈칸, 밑줄이나 U+FFFD를 적었습니다. 글자로 시작하지 않는 이름에는 앞에 n을 붙였습니다.'],
  'recovered-edit': [2, 'An input-bound manual edit needs independent review.', '사람이 고친 행입니다. 다른 사람이 확인해야 합니다.'],
  'incomplete-declaration': [2, 'The type of a parameter, a result or a variable is not known.', '매개변수나 반환값, 변수의 형식을 정하지 못했습니다.'],
  'unproven-line': [2, 'The machine code allows another reading of this line, or does not agree with it.', '기계어를 다르게 읽을 수 있거나, 기계어와 이 줄이 서로 맞지 않습니다.'],
  'inferred-declaration': [1, 'The file has no record of this declaration. Its types come from the code, and its scope is not known.', '파일에 기록이 없는 선언입니다. 형식은 명령의 쓰임으로 정했고 공개 범위는 알 수 없습니다.'],
  'cleanup-range': [1, 'Compiler cleanup code that releases temporary values.', '임시 값을 해제하는 컴파일러 정리 코드입니다.'],
};

export const flags = Object.freeze(Object.fromEntries(
  Object.entries(table).map(([kind,[level,en,ko]])=>[kind,Object.freeze({level,en,ko})])));
export const levelOf = kind => flags[kind]?.level ?? 2;
export const needsReview = kinds => kinds.some(kind=>levelOf(kind)>1);
