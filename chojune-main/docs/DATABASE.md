# DB 및 Notion 스키마 명세서 (Database Schema Documentation)

본 문서는 `chojune` 웹 애플리케이션에서 사용하는 통합 Notion Data Source / Database 컬럼 및 Supabase 테이블 스키마 명세서입니다.  
코드 작성 및 API 연동 시 exact 컬럼(프로퍼티)명과 데이터 타입을 참고하십시오.

---

## 1. Notion Data Sources / Databases

### 1.1 통합 프로젝트 DB (`Projects DB` / 포트폴리오 & 예약 통합)
- **환경 변수**: `NOTION_PROJECTS_DATASOURCE_ID`
- **관련 API**:
  - 포트폴리오/메인: [`chojune-main/app/api/notion/portfolio/route.ts`](chojune-main/app/api/notion/portfolio/route.ts:12)
  - 예약: [`chojune-main/app/api/notion/reservation/route.ts`](chojune-main/app/api/notion/reservation/route.ts:79)

| 프로퍼티명 (컬럼명) | Notion Type | 필수 여부 | 설명 |
| :--- | :--- | :--- | :--- |
| `프로젝트명` | `title` | 필수 | 프로젝트/프로그램 제목 |
| `project_id` | `rich_text` | 선택 | 커스텀 식별자 ID (프로젝트 번호/코드) |
| `메인노출순서` | `number` | 선택 | 숫자가 있으면 진행 중이며 메인에 숫자 오름차순으로 노출. 비어 있으면 완료이며 메인 미노출. 0도 입력된 값으로 취급하며 음수/소수도 숫자순으로 정렬. 순서가 같으면 프로젝트명 오름차순. 운영 시 1, 2, 3 등의 양의 정수 사용 권장 |
| `날짜` | `date` | 선택 | 프로젝트 진행 기간 (`start`, `end` 또는 단일 날짜) |
| `휴무일` | `rich_text` | 선택 | 예약에서 제외할 날짜. 한 줄에 `YYYY-MM-DD` 또는 `YYYY-MM-DD~YYYY-MM-DD` 입력. 범위는 양 끝 날짜 포함 |
| `장소` | `rich_text` | 선택 | 진행 장소 |
| `주관기관` | `rich_text` | 선택 | 주관 기관명 |
| `안내문구` | `rich_text` | 선택 | 메인 페이지 및 포트폴리오 카드/모달 설명 문구 |
| `예약Open` | `checkbox` | 필수 | 예약 Open 여부 (`true`일 때 예약 페이지 노출 및 이동 버튼 표시) |
| `예약설명` | `rich_text` | 선택 | 예약 페이지 상세 안내 문구 |
| `예약주의사항` | `rich_text` | 선택 | 예약 시 유의사항 / 동의 체크 문구 |
| `메인사진` | `files` | 선택 | 대표 메인 썸네일/포스터 이미지 |
| `활동사진` | `files` | 선택 | 활동 갤러리 이미지 목록 |
| `참여인원` | `rich_text` | 선택 | 참여 인원 수 |
| `만족도` | `rich_text` | 선택 | 만족도 점수 |
| `예약제한시간` | `rich_text` | 선택 | 현재시각 기준, 써있는 숫자 값 이내의 예약을 제한함  |

진행 상태와 메인 노출은 `메인노출순서`로 통합 관리합니다. 기존 `Ongoing` 컬럼은 사용하지 않습니다.
API 응답의 `isOngoing`은 이 숫자의 존재 여부에서 계산하며, 포트폴리오의 `active`는 진행 중/완료 표시용 값입니다.
예약 페이지의 프로젝트 노출 여부는 진행 상태와 별개로 `예약Open` 체크박스를 사용합니다.

#### 휴무일 입력과 예약 검증

- 예약 가능 날짜는 프로젝트 진행 기간에서 휴무일을 제외한 날짜입니다. 휴무일이 비어 있으면 기존처럼 기간 전체를 운영합니다.
- 단일 날짜와 연속 범위를 섞어 한 줄에 하나씩 입력합니다. 예: `2026-10-01~2026-10-05`, 다음 줄 `2026-10-12`.
- 줄 앞뒤와 `~` 주변 공백, 빈 줄을 허용합니다. 중복 및 겹치는 범위는 같은 날짜를 한 번만 제외합니다.
- 프로젝트 기간 밖 휴무는 기간과 겹치는 부분만 적용하며 서버 로그에 경고합니다.
- 형식 오류, 존재하지 않는 날짜, 역순 범위가 있으면 해당 프로젝트의 신규 예약을 막고 서버 로그에 오류 줄 번호를 남깁니다.
- 프로젝트 기간도 유효해야 하며, 응답 크기 보호를 위해 시작일과 종료일 간격을 최대 3660일로 제한합니다.
- 서버가 계산한 예약 가능 날짜로 달력을 표시하며, 제출 시 최신 프로젝트의 예약Open, 진행 기간, 휴무일, 회차 연결 및 마감을 다시 검증합니다.
- 예약 날짜는 시간 없는 달력 날짜로 취급합니다. 오늘 및 프로그램 시작 4시간 전 마감은 한국 시간 기준입니다.
- 휴무일 변경은 기존 예약을 자동 취소하지 않습니다. 기존 예약의 변경·취소 안내는 운영자가 별도로 처리해야 합니다.

---

### 1.2 예약 - 회차 DB (`Timeslots DB`)
- **환경 변수**: `NOTION_RESERVATION_TIMESLOTS_DATASOURCE_ID`
- **관련 API**: [`chojune-main/app/api/notion/reservation/route.ts`](chojune-main/app/api/notion/reservation/route.ts:80)

| 프로퍼티명 (컬럼명) | Notion Type | 필수 여부 | 설명 |
| :--- | :--- | :--- | :--- |
| `프로젝트명` | `title` | 필수 | 프로그램/프로젝트 제목 |
| `project_id` | `relation` / `rich_text` | 선택 | Projects DB 연동 Relation 또는 프로젝트 ID |
| `회차` | `rich_text` | 필수 | 회차 이름 (예: `10:00`) |
| `시간` | `rich_text` | 선택 | 회차 상세 시간 정보 |
| `정원` | `number` / `rich_text` | 필수 | 회차당 최대 신청 가능 정원 수 |
| `팀정원` | `number` / `rich_text` | 필수 | 회차 내 팀당 최대 신청 가능 정원 수 |
| `팀신청여부` | `checkbox` | 필수 | `true`일 경우 인원 합계가 아닌 예약 건수로 차감 |

---

### 1.3 예약 - 신청 목록 DB (`Reservations DB`)
- **환경 변수**: `NOTION_RESERVATION_RESERVATIONS_DATASOURCE_ID`
- **관련 API**: [`chojune-main/app/api/notion/reservation/route.ts`](chojune-main/app/api/notion/reservation/route.ts:81)

| 프로퍼티명 (컬럼명) | Notion Type | 필수 여부 | 설명 |
| :--- | :--- | :--- | :--- |
| `프로젝트명` | `title` | 필수 | 신청한 프로그램 제목 |
| `project_id` | `rich_text` | 필수 | 프로그램 ID |
| `예약자` | `rich_text` | 필수 | 신청자 이름 |
| `연락처` | `rich_text` | 필수 | 신청자 전화번호 |
| `예약날짜` | `date` | 선택 | 예약 날짜 |
| `회차` | `rich_text` | 필수 | 고객이 선택한 회차 시간대(예: `10:00`). 서버에서 회차 DB의 `회차` 값을 확인해 저장하며 예약날짜는 포함하지 않음. |
| `created_at` | `date` | 필수 | 예약 생성 일시 (ISO 8601 문자열) |
| `인원` | `number` | 필수 | 신청 인원 (예: `2`) |
| `요청사항` | `rich_text` | 선택 | 추가 전달 메시지 |
| `예약상태` | `multi_select` | 필수 | 상태 (`예약신청`,`입금완료`,`예약취소`,`사용완료`) |

---

## 2. Supabase Client Configuration

- **클라이언트 파일**: [`chojune-main/app/lib/supabase.js`](chojune-main/app/lib/supabase.js:8)
- **환경 변수**:
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  - `SUPABASE_SECRET_KEY`: 서버 전용 방탈출 기록 생성·수정·조회 키
  - 관리자 비밀번호는 현재 행사 운영 요청에 따라 서버 전용 관리자 API 내부에서 고정 설정한다. 클라이언트에는 포함하지 않는다. 공개 운영 후에는 별도 인증으로 교체하는 것을 권장한다.

### 우주비행사 선발시험 2단계 인증

- 적용 SQL: [astronaut-selection-stages.sql](sql/astronaut-selection-stages.sql). 앱이 사용하는 Supabase 프로젝트의 SQL Editor에서 한 번 실행한다.
- 기존 `escape_game_runs` 테이블에 다음 nullable 시각 컬럼을 추가한다.
  - `selection_completed_at`: 1차 선발 인증에 성공한 서버 시각.
  - `leader_completed_at`: 1차 통과 후 리더 인증에 성공한 서버 시각.
- 1차 통과 후에도 `status = playing`으로 남으며, 처음 시작한 30분 마감은 연장되지 않는다.
- `created_at`은 인증 시각과 같은 앱 서버 시계로 명시적으로 저장한다. DB 기본 시각과 앱 서버 시각의 차이 때문에 즉시 통과한 기록이 음수 소요 시간으로 제외되는 것을 방지한다.
- 리더 통과 시 `status = completed`, `elapsed_tm` 및 `leader_completed_at`을 저장한다.
- 현재 실제 테이블의 `elapsed_tm`은 `timestamptz` 형식이며 전체 종료 시각을 저장한다. 시간 초과는 시작 시각 + 30분, 운영자 종료는 처리 시각이다. 삭제된 기존 `completed_at` 컬럼에는 의존하지 않는다.
- 리더 미션 중 시간 초과가 되어도 1차 통과 시각은 유지한다.
- 인증 코드·단계 순서·마감은 서버에서 검증한다. 재전송은 최초 통과 시각을 바꾸지 않는다.
- TV의 두 표는 소요 시간(밀리초) → 정답 확인 횟수 → 힌트 사용 횟수 오름차순으로 정렬한다. 앞선 조건이 같을 때 다음 조건을 비교하며, 모두 같으면 인증 시각과 기록 ID로 안정적으로 정렬한다. 각 단계 소요 시간은 팀별 시작 시각부터 해당 인증까지 계산한다.
- 기존 완료 기록에는 1차/리더 통과 시각을 임의로 채우지 않으므로 새 두 결과표에 자동 편입하지 않는다.
- 관리자 진행 종료는 인증 통과를 만들어 내지 않는다. 이미 획득한 1차 기록만 보존한다.
- 참가자 상태 응답 및 관리자 목록에는 서버 현재 시각을 포함한다. 학생·데스크 기기의 시계 차이를 보정하며, 서버 마감 전의 클라이언트 시간 초과 요청은 진행 상태로 유지한다.
- 힌트/정답 카운트는 기존 값 비교 후 갱신하고 충돌 시 재시도해 동시 요청으로 줄어들지 않게 한다.
- 결과표 후보와 관리자 목록은 안정적인 ID 순서를 포함해 페이지 조회한다. DB 응답 상한 때문에 빠른 팀이나 오래된 진행 팀이 누락되지 않도록 전체 후보를 읽는다.
