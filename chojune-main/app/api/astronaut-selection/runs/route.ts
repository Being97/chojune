import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

const PROJECT_NAME = "우주비행사 선발시험";

interface TestRunInput {
  teamName?: unknown;
  hintCount?: unknown;
  answerCount?: unknown;
}

function getSupabaseAdmin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) return null;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function POST(request: Request) {
  // 임의 완료 기록 생성은 로컬 테스트 전용이다. 실제 운영에서는 팀 세션 검증 API로 교체한다.
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { error: "테스트 기록 API는 운영 환경에서 사용할 수 없습니다." },
      { status: 403 },
    );
  }

  try {
    const input = (await request.json()) as TestRunInput;
    const teamName = typeof input.teamName === "string" ? input.teamName.trim() : "";
    const hintCount = typeof input.hintCount === "number" ? input.hintCount : 0;
    const answerCount = typeof input.answerCount === "number" ? input.answerCount : 0;

    if (teamName.length < 2 || teamName.length > 20) {
      return NextResponse.json(
        { error: "팀명은 2자 이상 20자 이하로 입력해 주세요." },
        { status: 400 },
      );
    }
    if (!Number.isInteger(hintCount) || hintCount < 0 || hintCount > 100) {
      return NextResponse.json(
        { error: "힌트 횟수는 0 이상 100 이하의 정수여야 합니다." },
        { status: 400 },
      );
    }
    if (!Number.isInteger(answerCount) || answerCount < 0 || answerCount > 100) {
      return NextResponse.json(
        { error: "정답 횟수는 0 이상 100 이하의 정수여야 합니다." },
        { status: 400 },
      );
    }

    const completedAt = new Date();
    const supabase = getSupabaseAdmin();

    if (!supabase) {
      return NextResponse.json(
        {
          error:
            "NEXT_PUBLIC_SUPABASE_URL 또는 Supabase 서버 비밀키가 설정되지 않았습니다.",
        },
        { status: 500 },
      );
    }

    const { data, error } = await supabase
      .from("escape_game_runs")
      .insert({
        project: PROJECT_NAME,
        team_name: teamName,
        status: "completed",
        completed_at: completedAt.toISOString(),
        hint_count: hintCount,
        answer_count: answerCount,
      })
      .select(
        "id, project, team_name, status, hint_count, answer_count, completed_at, created_at",
      )
      .single();

    if (error) {
      console.error("테스트 방탈출 기록 생성 실패:", error);
      return NextResponse.json(
        {
          error: "테스트 기록을 저장하지 못했습니다.",
          detail: error.message,
        },
        { status: 500 },
      );
    }

    return NextResponse.json({ run: data }, { status: 201 });
  } catch (error) {
    console.error("테스트 방탈출 기록 API 오류:", error);
    return NextResponse.json({ error: "요청을 처리하지 못했습니다." }, { status: 500 });
  }
}
