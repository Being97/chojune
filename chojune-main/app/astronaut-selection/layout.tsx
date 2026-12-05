import type { Metadata } from "next";
import "./event.css";

export const metadata: Metadata = {
  title: "우주비행사 선발시험 | CHOJUNE",
  description: "2026 이공계 Step-in 프로젝트 성과공유회 오픈형 진로 방탈출",
  robots: { index: false, follow: false },
};

export default function SpaceExamLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="event-shell fixed inset-0 z-[100] overflow-y-auto overscroll-contain">
      <div className="event-stars" aria-hidden="true" />
      <div className="relative z-10 min-h-full">{children}</div>
    </div>
  );
}
