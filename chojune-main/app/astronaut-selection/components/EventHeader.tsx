import Image from "next/image";
import Link from "next/link";

export default function EventHeader() {
  return (
    <header className="flex items-center justify-between gap-4 py-5">
      <Link href="/" className="flex shrink-0 items-center gap-1 text-xl font-black tracking-tight text-white">
        <Image
          src="/chojune_logo-removebg.png"
          alt="CHOJUNE 로고"
          width={24}
          height={24}
          style={{ width: "auto", height: "auto" }}
          className="object-contain"
          priority
        />
        <span>CHOJUNE</span>
      </Link>
      <p className="max-w-[13rem] text-right text-[10px] font-bold leading-4 text-slate-400 sm:max-w-none sm:text-xs">
        2026 이공계 Step-in 프로젝트 성과공유회
      </p>
    </header>
  );
}
