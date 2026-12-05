import { Client, isFullPage } from "@notionhq/client";
import { NextResponse } from "next/server";
import { getText } from "@/lib/notion-utils";

const notion = new Client({ auth: process.env.NOTION_API_KEY });
const DATA_SOURCE_ID = "3fb98f50-c4c8-80d6-b308-000b3dec32fd";
const PROJECT_NAME = "우주비행사 선발시험";

type RevealType = "hint" | "answer";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { code?: unknown; reveal?: unknown };
    const code = typeof body.code === "string" ? body.code.trim() : "";
    const reveal: RevealType | null =
      body.reveal === "hint" || body.reveal === "answer" ? body.reveal : null;

    if (!/^[a-zA-Z0-9_-]{1,20}$/.test(code) || !reveal) {
      return NextResponse.json(
        { error: "올바른 힌트코드와 조회 종류를 입력해 주세요." },
        { status: 400 },
      );
    }

    if (!process.env.NOTION_API_KEY) {
      return NextResponse.json({ error: "Notion 연결 설정이 필요합니다." }, { status: 500 });
    }

    const response = await notion.dataSources.query({
      data_source_id: DATA_SOURCE_ID,
      page_size: 1,
      filter: {
        and: [
          { property: "프로젝트명", title: { equals: PROJECT_NAME } },
          { property: "힌트코드", rich_text: { equals: code } },
        ],
      },
    });

    const page = response.results.find(isFullPage);
    if (!page) {
      return NextResponse.json(
        { error: "우주비행사 선발시험에서 해당 힌트코드를 찾을 수 없습니다." },
        { status: 404 },
      );
    }

    const propertyName = reveal === "hint" ? "힌트" : "정답";
    const content = getText(page.properties[propertyName]);
    if (!content) {
      return NextResponse.json(
        { error: `${propertyName} 내용이 아직 등록되지 않았습니다.` },
        { status: 404 },
      );
    }

    return NextResponse.json(
      { code, reveal, content },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    console.error("우주비행사 선발시험 힌트 조회 오류:", error);
    return NextResponse.json(
      { error: "힌트를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요." },
      { status: 500 },
    );
  }
}
