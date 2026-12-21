"use client";

import { useEffect, useRef } from "react";

export default function LeaderInvitation({ onDismiss }: { onDismiss: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="leader-invitation-title"
      aria-describedby="leader-invitation-message"
      onCancel={(event) => { event.preventDefault(); onDismiss(); }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl overflow-y-auto rounded-[1.75rem] border border-amber-200/25 bg-[#0a1222] p-0 text-slate-200 shadow-[0_0_100px_rgba(251,191,36,0.12),0_30px_100px_rgba(0,0,0,0.65)] backdrop:bg-slate-950/85 backdrop:backdrop-blur-md"
    >
      <div className="sticky top-0 z-10 flex h-0 justify-end pr-4 sm:pr-5">
        <button type="button" autoFocus aria-label="초대장 닫기" onClick={onDismiss} className="mt-4 grid size-10 shrink-0 place-items-center rounded-full border border-white/15 bg-slate-950/90 text-slate-300 shadow-lg transition hover:border-amber-200/50 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200 sm:mt-5">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="size-5"><path d="m6 6 12 12M18 6 6 18" /></svg>
        </button>
      </div>
      <div className="relative isolate overflow-hidden px-6 pb-6 pt-8 sm:px-9 sm:pb-8 sm:pt-10">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-64 bg-[radial-gradient(ellipse_at_top,rgba(251,191,36,0.14),transparent_70%)]" />
        <div aria-hidden="true" className="mb-5 grid size-14 place-items-center rounded-2xl border border-amber-200/25 bg-amber-200/5 text-amber-200 shadow-[0_0_35px_rgba(251,191,36,0.08)]">
          <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.4" className="size-9"><circle cx="24" cy="24" r="13" strokeOpacity=".4" /><ellipse cx="24" cy="24" rx="21" ry="7" transform="rotate(-30 24 24)" strokeOpacity=".6" /><path d="m24 13 2.8 8.2L35 24l-8.2 2.8L24 35l-2.8-8.2L13 24l8.2-2.8Z" /></svg>
        </div>
        <p className="text-[10px] font-bold tracking-[0.22em] text-amber-200/70">CLASSIFIED · SPECIAL INVITATION</p>
        <h2 id="leader-invitation-title" className="mt-2 text-3xl font-black tracking-tight text-white sm:text-4xl">미래의 리더에게</h2>

        <div id="leader-invitation-message" className="mt-7 space-y-5 break-keep text-sm leading-7 text-slate-300 sm:text-[15px] sm:leading-8">
          <p>낯선 환경에서 작은 단서도 놓치지 않는 관찰력은 새로운 세상을 개척하는 데 반드시 필요한 능력이지.<br />자네라면 미지의 행성에서도 빠르게 적응하고, 동료 개척자들을 이끌 수 있을지도 모르겠군.</p>
          <p className="border-l-2 border-violet-300/40 pl-4">그래서 자네에게 특별한 기회를 주고자 하네.<br /><strong className="font-bold text-violet-200">우주개척단 리더 선발시험에 도전해 보게.</strong><br />단, 모든 개척자에게 이 기회가 주어지는 것은 아니네.</p>
          <blockquote className="rounded-2xl border border-amber-200/20 bg-gradient-to-br from-amber-200/10 to-transparent px-5 py-5 text-center text-base font-bold leading-8 text-amber-100 sm:text-lg">빛을 밝히는 자만이<br className="sm:hidden" /> 그 자격을 얻을 수 있다.</blockquote>
          <p className="pt-1 font-medium text-slate-200">행운을 빌지, 미래의 리더여.</p>
        </div>
        <p className="absolute bottom-2 right-3 text-[9px] font-medium tracking-wide text-slate-500 sm:bottom-3 sm:right-4">문제번호 0007</p>
      </div>
    </dialog>
  );
}
