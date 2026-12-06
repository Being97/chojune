import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

const PROJECT_NAME = "우주비행사 선발시험";
const TABLE_NAME = "escape_game_runs";

type RunStatus = "playing" | "completed" | "timeout";

interface CreateRunInput {
  teamName?: unknown;
}

interface UpdateRunInput {
  runToken?: unknown;
  status?: unknown;
  hintCount?: unknown;
  answerCount?: unknown;
}

function getServerConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !secret) return null;

  return {
    secret,
    supabase: createClient(url, secret, {
      auth: { persistSession: false, autoRefreshToken: false },
    }),
  };
}

function signRunId(id: string, secret: string) {
  const signature = createHmac("sha256", secret).update(id).digest("base64url");
  return `${id}.${signature}`;
}

function verifyRunToken(token: string, secret: string) {
  const separator = token.lastIndexOf(".");
  if (separator <= 0) return null;

  const id = token.slice(0, separator);
  const signature = token.slice(separator + 1);
  if (!/^\d+$/.test(id) || !signature) return null;

  const expected = createHmac("sha256", secret).update(id).digest("base64url");
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);

  if (
    actualBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(actualBuffer, expectedBuffer)
  ) {
    return null;
  }

  return id;
}

function isCount(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= 100
  );
}

function isRunStatus(value: unknown): value is RunStatus {
  return value === "playing" || value === "completed" || value === "timeout";
}

function missingConfigResponse() {
  return NextResponse.json(
    {
      error:
        "NEXT_PUBLIC_SUPABASE_URL 또는 Supabase 서버 비밀키가 설정되지 않았습니다.",
    },
    { status: 500 },
  );
}

export async function POST(request: Request) {
  try {
    const input = (await request.json()) as CreateRunInput;
    const teamName =
      typeof input.teamName === "string" ? input.teamName.trim() : "";

    if (teamName.length < 2 || teamName.length > 20) {
      return NextResponse.json(
        { error: "팀명은 2자 이상 20자 이하로 입력해 주세요." },
        { status: 400 },
      );
    }

    const config = getServerConfig();
    if (!config) return missingConfigResponse();

    const { data, error } = await config.supabase
      .from(TABLE_NAME)
      .insert({
        project: PROJECT_NAME,
        team_name: teamName,
        status: "playing",
        hint_count: 0,
        answer_count: 0,
      })
      .select(
        "id, project, team_name, status, hint_count, answer_count, completed_at, created_at",
      )
      .single();

    if (error) {
      console.error("방탈출 기록 생성 실패:", error);
      return NextResponse.json(
        { error: "게임 기록을 생성하지 못했습니다." },
        { status: 500 },
      );
    }

    return NextResponse.json(
      { run: data, runToken: signRunId(String(data.id), config.secret) },
      { status: 201 },
    );
  } catch (error) {
    console.error("방탈출 기록 생성 API 오류:", error);
    return NextResponse.json(
      { error: "요청을 처리하지 못했습니다." },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const input = (await request.json()) as UpdateRunInput;
    const runToken =
      typeof input.runToken === "string" ? input.runToken.trim() : "";

    if (
      !runToken ||
      !isRunStatus(input.status) ||
      !isCount(input.hintCount) ||
      !isCount(input.answerCount)
    ) {
      return NextResponse.json(
        { error: "올바른 게임 기록 정보를 입력해 주세요." },
        { status: 400 },
      );
    }

    const config = getServerConfig();
    if (!config) return missingConfigResponse();

    const runId = verifyRunToken(runToken, config.secret);
    if (!runId) {
      return NextResponse.json(
        { error: "게임 기록을 확인할 수 없습니다." },
        { status: 401 },
      );
    }

    const { data: current, error: readError } = await config.supabase
      .from(TABLE_NAME)
      .select("id, status, hint_count, answer_count")
      .eq("id", runId)
      .eq("project", PROJECT_NAME)
      .single();

    if (readError || !current) {
      console.error("방탈출 기록 조회 실패:", readError);
      return NextResponse.json(
        { error: "게임 기록을 찾을 수 없습니다." },
        { status: 404 },
      );
    }

    if (current.status === "completed" || current.status === "timeout") {
      return NextResponse.json({ run: current });
    }

    const status = input.status;
    const completedAt = status === "playing" ? null : new Date().toISOString();
    const { data, error } = await config.supabase
      .from(TABLE_NAME)
      .update({
        status,
        completed_at: completedAt,
        hint_count: Math.max(current.hint_count ?? 0, input.hintCount),
        answer_count: Math.max(current.answer_count ?? 0, input.answerCount),
      })
      .eq("id", runId)
      .eq("project", PROJECT_NAME)
      .select(
        "id, project, team_name, status, hint_count, answer_count, completed_at, created_at",
      )
      .single();

    if (error) {
      console.error("방탈출 기록 수정 실패:", error);
      return NextResponse.json(
        { error: "게임 기록을 저장하지 못했습니다." },
        { status: 500 },
      );
    }

    return NextResponse.json({ run: data });
  } catch (error) {
    console.error("방탈출 기록 수정 API 오류:", error);
    return NextResponse.json(
      { error: "요청을 처리하지 못했습니다." },
      { status: 500 },
    );
  }
}
