import { createHmac, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { EXAM_DURATION_SECONDS } from "@/lib/space-exam";
import { getStageRanking, validateStageSubmission } from "@/lib/space-exam-stages";
import { stageSchemaErrorResponse } from "@/lib/space-exam-schema";
import { readAllExamPages } from "@/lib/space-exam-pages";

const PROJECT_NAME = "우주비행사 선발시험";
const TABLE_NAME = "escape_game_runs";
const RUN_FIELDS = "id, project, team_name, status, hint_count, answer_count, elapsed_tm, created_at, selection_completed_at, leader_completed_at";

type RunStatus = "playing" | "completed" | "timeout";

interface CreateRunInput {
  teamName?: unknown;
}

interface UpdateRunInput {
  runToken?: unknown;
  status?: unknown;
  hintCount?: unknown;
  answerCount?: unknown;
  stage?: unknown;
  code?: unknown;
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
    value <= 10000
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

export async function GET(request: Request) {
  try {
    const config = getServerConfig();
    if (!config) return missingConfigResponse();

    const authorization = request.headers.get("authorization");
    if (authorization) {
      const id = authorization.startsWith("Bearer ")
        ? verifyRunToken(authorization.slice(7), config.secret) : null;
      if (!id) return NextResponse.json({ error: "게임 기록을 확인할 수 없습니다." }, { status: 401 });
      const { data, error } = await config.supabase.from(TABLE_NAME)
        .select(RUN_FIELDS).eq("id", id).eq("project", PROJECT_NAME).single();
      const schemaError = stageSchemaErrorResponse(error);
      if (schemaError) return schemaError;
      if (error || !data) return NextResponse.json({ error: "게임 기록을 불러오지 못했습니다." }, { status: 404 });
      return NextResponse.json({ run: data, serverNow: Date.now() }, { headers: { "Cache-Control": "no-store" } });
    }

    const { data, error } = await readAllExamPages((from, to) => config.supabase
      .from(TABLE_NAME)
      .select(RUN_FIELDS, { count: "exact" })
      .eq("project", PROJECT_NAME)
      .or("selection_completed_at.not.is.null,leader_completed_at.not.is.null")
      .order("id", { ascending: true })
      .range(from, to));

    if (error) {
      const schemaError = stageSchemaErrorResponse(error);
      if (schemaError) return schemaError;
      console.error("방탈출 순위 조회 실패:", error);
      return NextResponse.json(
        { error: "순위 기록을 불러오지 못했습니다." },
        { status: 500 },
      );
    }

    const selectionRuns = getStageRanking(data ?? [], "selection");
    const leaderRuns = getStageRanking(data ?? [], "leader");

    return NextResponse.json(
      { selectionRuns, leaderRuns, serverNow: Date.now() },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("방탈출 순위 API 오류:", error);
    return NextResponse.json(
      { error: "순위 요청을 처리하지 못했습니다." },
      { status: 500 },
    );
  }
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

    // Validate the schema before attempting an insert: a missing migration must
    // never leave an inaccessible run or present a misleading registration error.
    const { error: schemaReadError } = await config.supabase.from(TABLE_NAME)
      .select("selection_completed_at, leader_completed_at").limit(0);
    const schemaError = stageSchemaErrorResponse(schemaReadError);
    if (schemaError) return schemaError;
    if (schemaReadError) return NextResponse.json({ error: "게임 DB 연결을 확인할 수 없습니다. 잠시 후 다시 시도해 주세요." }, { status: 503 });

    const { data, error } = await config.supabase
      .from(TABLE_NAME)
      .insert({
        project: PROJECT_NAME,
        team_name: teamName,
        // Use the same clock as stage validation, not the database default clock.
        created_at: new Date().toISOString(),
        status: "playing",
        hint_count: 0,
        answer_count: 0,
      })
      .select(RUN_FIELDS)
      .single();

    if (error) {
      const schemaError = stageSchemaErrorResponse(error);
      if (schemaError) return schemaError;
      console.error("방탈출 기록 생성 실패:", error);
      return NextResponse.json(
        { error: "게임 기록을 생성하지 못했습니다." },
        { status: 500 },
      );
    }

    return NextResponse.json(
      { run: data, runToken: signRunId(String(data.id), config.secret), serverNow: Date.now() },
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

    for (let attempt = 0; attempt < 5; attempt++) {
      const { data: current, error: readError } = await config.supabase
        .from(TABLE_NAME)
        .select(RUN_FIELDS)
        .eq("id", runId)
        .eq("project", PROJECT_NAME)
        .single();

      if (readError || !current) {
        const schemaError = stageSchemaErrorResponse(readError);
        if (schemaError) return schemaError;
        console.error("방탈출 기록 조회 실패:", readError);
        return NextResponse.json(
          { error: "게임 기록을 찾을 수 없습니다." },
          { status: 404 },
        );
      }

      if (current.status === "completed" || current.status === "timeout") {
        return NextResponse.json({ run: current, serverNow: Date.now() });
      }

      const now = new Date();
      const startedAt = new Date(current.created_at).getTime();
      if (!Number.isFinite(startedAt)) {
        console.error("방탈출 기록의 시작 시각이 올바르지 않습니다:", current.id);
        return NextResponse.json(
          { error: "게임 시작 시각을 확인할 수 없습니다." },
          { status: 500 },
        );
      }

      const hasTimedOut =
        now.getTime() - startedAt >= EXAM_DURATION_SECONDS * 1000;
      const isSubmission = input.stage !== undefined;
      if (!hasTimedOut && isSubmission) {
        const validationError = validateStageSubmission(input.stage, input.code, current.selection_completed_at);
        if (validationError) return NextResponse.json({ error: validationError }, { status: 400 });
        const prior = input.stage === "selection" ? current.selection_completed_at : current.leader_completed_at;
        if (prior) return NextResponse.json({ run: current, serverNow: Date.now() });
      }
      if (!hasTimedOut && !isSubmission && input.status === "completed") {
        return NextResponse.json({ error: "리더 인증 코드를 제출해 주세요." }, { status: 400 });
      }
      const status: RunStatus = hasTimedOut ? "timeout"
        : isSubmission && input.stage === "leader" ? "completed" : "playing";
      const completedAt = status === "playing" ? null : status === "timeout"
        ? new Date(startedAt + EXAM_DURATION_SECONDS * 1000).toISOString() : now.toISOString();
      let update = config.supabase
        .from(TABLE_NAME)
        .update({
          status,
          elapsed_tm: completedAt,
          hint_count: Math.max(current.hint_count ?? 0, input.hintCount),
          answer_count: Math.max(current.answer_count ?? 0, input.answerCount),
          ...(!hasTimedOut && isSubmission ? {
            [input.stage === "selection" ? "selection_completed_at" : "leader_completed_at"]: now.toISOString(),
          } : {}),
        })
        .eq("id", runId)
        .eq("project", PROJECT_NAME)
        .eq("status", "playing");
      update = current.hint_count === null
        ? update.is("hint_count", null) : update.eq("hint_count", current.hint_count);
      update = current.answer_count === null
        ? update.is("answer_count", null) : update.eq("answer_count", current.answer_count);
      // Compare-and-set prevents repeat submissions from moving a pass time.
      if (!hasTimedOut && isSubmission) {
        update = update.is(input.stage === "selection" ? "selection_completed_at" : "leader_completed_at", null);
        if (input.stage === "leader") update = update.not("selection_completed_at", "is", null);
      }
      const { data, error } = await update
        .select(RUN_FIELDS)
        .maybeSingle();

      if (error) {
        const schemaError = stageSchemaErrorResponse(error);
        if (schemaError) return schemaError;
        console.error("방탈출 기록 수정 실패:", error);
        return NextResponse.json(
          { error: "게임 기록을 저장하지 못했습니다." },
          { status: 500 },
        );
      }

      if (data) {
        return NextResponse.json({ run: data, serverNow: Date.now() });
      }
      // Another request changed the counters/stage. Re-read before merging again.
    }
    return NextResponse.json({ error: "다른 요청과 기록 저장이 겹쳤습니다. 다시 시도해 주세요." }, { status: 409 });
  } catch (error) {
    console.error("방탈출 기록 수정 API 오류:", error);
    return NextResponse.json(
      { error: "요청을 처리하지 못했습니다." },
      { status: 500 },
    );
  }
}
