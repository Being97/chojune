"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import Image from "next/image";
import { getKoreaToday, isClosedDate, isReservationTimePassed, type ClosedDateRange } from "@/lib/reservation-schedule";

interface Program {
  id: string;
  projectId?: string;
  title: string;
  reservationOpen: boolean;
  reservationLimitHours: number;
  isOngoing?: boolean;
  startDate: string;
  endDate: string;
  availableDates: string[];
  closedDateRanges: ClosedDateRange[];
  scheduleError: boolean;
  reservationDescription: string;
  description?: string;
  notice?: string;
  thumbnail?: string;
  location?: string;
  organizer?: string;
}

interface Timeslot {
  id: string;
  name: string;
  time?: string;
  maxCapacity: number;
  teamCapacity?: number;
  projectIds: string[];
  isTeamCapacity?: boolean;
}

export default function ReservationPage() {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [timeslots, setTimeslots] = useState<Timeslot[]>([]);
  const [reservedCountsMap, setReservedCountsMap] = useState<Record<string, number>>({});

  const [selectedProgram, setSelectedProgram] = useState<Program | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>("");
  const [selectedTimeslot, setSelectedTimeslot] = useState<Timeslot | null>(null);

  const [form, setForm] = useState({
    name: "",
    phone: "",
    count: 1,
    message: "",
  });
  const [noticeAgreed, setNoticeAgreed] = useState(false);
  const [currentMonth, setCurrentMonth] = useState<Date>(new Date());

  const todayStr = getKoreaToday();

  const initMonthForProgram = useCallback((prog: Program) => {
    const today = getKoreaToday();
    const firstDate = prog.availableDates.find((date) => date >= today) || today;
    const [year, month, day] = firstDate.split("-").map(Number);
    setCurrentMonth(new Date(year, month - 1, day));
  }, []);

  const fetchData = useCallback(async (isRefetch = false) => {
    try {
      if (isRefetch) {
        setLoading(true);
      }
      const res = await fetch("/api/notion/reservation", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to fetch data");
      const data = await res.json();

      const fetchedPrograms: Program[] = data.programs || [];
      setPrograms(fetchedPrograms);
      setSelectedProgram((current) => current ? fetchedPrograms.find((program) => program.id === current.id) || null : null);
      setTimeslots(data.timeslots || []);
      setReservedCountsMap(data.reservedCountsMap || {});
    } catch (err) {
      console.error("Reservation page fetch error:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let ignore = false;

    async function startFetch() {
      if (!ignore) {
        await fetchData();
      }
    }

    startFetch();

    return () => {
      ignore = true;
    };
  }, [fetchData]);

  const handleProgramSelect = (prog: Program) => {
    setSelectedProgram(prog);
    setSelectedDate("");
    setSelectedTimeslot(null);
    setNoticeAgreed(false);
    initMonthForProgram(prog);
  };

  const programTimeslots = useMemo(() => {
    if (!selectedProgram) return [];
    return timeslots.filter((slot) => {
      if (!slot.projectIds || slot.projectIds.length === 0) return false;
      return slot.projectIds.some(
        (id) =>
          id === selectedProgram.id ||
          (selectedProgram.projectId && id === selectedProgram.projectId) ||
          (selectedProgram.title && id === selectedProgram.title)
      );
    });
  }, [selectedProgram, timeslots]);

  const availableDatesSet = useMemo(() => {
    return new Set(selectedProgram?.scheduleError ? [] : selectedProgram?.availableDates || []);
  }, [selectedProgram]);

  const selectedDateTimeslots = useMemo(() => {
    if (!selectedDate || !selectedProgram || !availableDatesSet.has(selectedDate)) return [];

    return programTimeslots
      .map((slot) => {
        const projectKey = selectedProgram.projectId || selectedProgram.id;
        const reservationKey = `${selectedDate}_${projectKey}_${slot.id}`;
        const reservedCount = reservedCountsMap[reservationKey] ?? 0;

        const remainingCapacity = Math.max(0, slot.maxCapacity - reservedCount);

        const isTimePassed = isReservationTimePassed(
          selectedDate,
          slot.time || slot.name || "",
          selectedProgram.reservationLimitHours,
        );

        const isSoldOut = remainingCapacity <= 0 || isTimePassed;

        return {
          ...slot,
          reservedCount,
          remainingCapacity,
          isSoldOut,
          isTimePassed,
        };
      })
      .sort((a, b) => (a.time || a.name || "").localeCompare(b.time || b.name || "", undefined, { numeric: true, sensitivity: "base" }));
  }, [selectedDate, selectedProgram, programTimeslots, reservedCountsMap, availableDatesSet]);

  useEffect(() => {
    if (!selectedDate || !selectedProgram) return;

    console.groupCollapsed(
      `[예약 디버그] ${selectedProgram.title} (${selectedProgram.projectId ?? selectedProgram.id}) / ${selectedDate}`,
    );
    console.log("선택 프로그램", selectedProgram);
    console.log("해당 날짜의 회차 및 집계 예약 정보", selectedDateTimeslots);
    console.log(
      "해당 날짜의 예약 집계 키",
      Object.fromEntries(
        Object.entries(reservedCountsMap).filter(([key]) => key.startsWith(`${selectedDate}_`)),
      ),
    );
    console.groupEnd();
  }, [selectedDate, selectedProgram, selectedDateTimeslots, reservedCountsMap]);

  const activeSelectedSlot = useMemo(() => {
    if (!selectedTimeslot || !selectedDate) return null;
    return selectedDateTimeslots.find((s) => s.id === selectedTimeslot.id) || null;
  }, [selectedTimeslot, selectedDateTimeslots, selectedDate]);

  const maxAllowedCount = useMemo(() => {
    if (!activeSelectedSlot) return 10;
    if (activeSelectedSlot.isTeamCapacity) {
      return activeSelectedSlot.teamCapacity && activeSelectedSlot.teamCapacity > 0
        ? activeSelectedSlot.teamCapacity
        : 10;
    }
    return Math.max(1, Math.min(activeSelectedSlot.remainingCapacity, 10));
  }, [activeSelectedSlot]);

  const calendarGrid = useMemo(() => {
    const year = currentMonth.getFullYear();
    const month = currentMonth.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const totalDays = new Date(year, month + 1, 0).getDate();

    const days: ({ dateStr: string; dayNum: number } | null)[] = Array(firstDay).fill(null);

    for (let day = 1; day <= totalDays; day++) {
      const monthStr = String(month + 1).padStart(2, "0");
      const dayStr = String(day).padStart(2, "0");
      days.push({ dateStr: `${year}-${monthStr}-${dayStr}`, dayNum: day });
    }
    return days;
  }, [currentMonth]);

  const prevMonth = () => setCurrentMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  const nextMonth = () => setCurrentMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProgram || !selectedDate || !activeSelectedSlot) {
      alert("프로그램, 날짜, 회차를 모두 선택해 주세요.");
      return;
    }

    if (activeSelectedSlot.isSoldOut) {
      alert("선택하신 회차는 예약 마감되었습니다.");
      return;
    }

    if (
      !availableDatesSet.has(selectedDate) ||
      isReservationTimePassed(
        selectedDate,
        activeSelectedSlot.time || activeSelectedSlot.name,
        selectedProgram.reservationLimitHours,
      )
    ) {
      alert("선택하신 날짜 또는 회차는 현재 예약할 수 없습니다.");
      return;
    }

    if (selectedProgram.notice && !noticeAgreed) {
      alert("주의사항을 확인하시고 동의 체크박스에 체크해 주세요.");
      return;
    }

    const countNum = Number(form.count);

    if (activeSelectedSlot.isTeamCapacity) {
      if (activeSelectedSlot.remainingCapacity < 1) {
        alert("선택하신 회차는 이미 팀 예약이 마감되었습니다.");
        return;
      }
      if (activeSelectedSlot.teamCapacity && activeSelectedSlot.teamCapacity > 0 && countNum > activeSelectedSlot.teamCapacity) {
        alert(`선택하신 회차의 한 팀당 최대 예약 가능 인원(${activeSelectedSlot.teamCapacity}명)을 초과했습니다.`);
        return;
      }
    } else if (countNum > activeSelectedSlot.remainingCapacity) {
      alert(`신청 인원(${countNum}명)이 남은 잔여 수량(${activeSelectedSlot.remainingCapacity}석)을 초과했습니다.`);
      return;
    }

    try {
      setSubmitting(true);
      const res = await fetch("/api/notion/reservation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          programId: selectedProgram.id,
          programTitle: selectedProgram.title,
          name: form.name,
          phone: form.phone,
          timeslotId: activeSelectedSlot.id,
          timeslotName: activeSelectedSlot.name,
          count: countNum,
          message: form.message,
          selectedDate,
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error || "제출 중 오류가 발생했습니다.");

      alert("예약 신청이 완료되었습니다! 확인 후 안내 연락을 드리겠습니다.");
      setForm({ name: "", phone: "", count: 1, message: "" });
      setNoticeAgreed(false);
      setSelectedTimeslot(null);

      await fetchData(true);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : "예약 제출에 실패했습니다.");
      await fetchData(true);
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 text-slate-600">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-blue-600 border-t-transparent mb-4"></div>
        <p className="font-semibold text-sm">예약 가능 프로그램을 불러오는 중입니다...</p>
      </div>
    );
  }

  return (
    <div className="bg-slate-50 min-h-screen py-8 sm:py-12 md:py-20 px-3 sm:px-6">
      <div className="max-w-5xl mx-auto space-y-8 sm:space-y-10">
        {/* Header */}
        <div className="text-center space-y-3">
          <span className="text-blue-600 font-bold uppercase tracking-widest text-xs">CHOJUNE Reservation</span>
          <h1 className="text-2xl sm:text-3xl md:text-4xl font-black text-slate-900">프로그램 예약 신청</h1>
        </div>

        {/* 1. Open 프로그램 선택 */}
        <div className="bg-white rounded-3xl p-5 sm:p-6 md:p-8 border border-slate-100 shadow-sm space-y-6">
          <div className="flex items-center space-x-2 border-b border-slate-100 pb-4">
            <span className="flex items-center justify-center w-7 h-7 rounded-full bg-blue-600 text-white font-bold text-xs">1</span>
            <h2 className="text-lg font-bold text-slate-800">예약 Open 프로그램</h2>
          </div>

          {programs.length === 0 ? (
            <div className="text-center py-8 text-slate-400 font-medium text-sm">현재 진행 중인 예약 오픈 프로그램이 없습니다.</div>
          ) : (
            <div className="space-y-6">
              {programs.map((prog) => {
                const isSelected = selectedProgram?.id === prog.id;
                const displayDesc = prog.reservationDescription || prog.description || "";

                return (
                  <button
                    key={prog.id}
                    type="button"
                    onClick={() => handleProgramSelect(prog)}
                    className={`w-full text-left rounded-3xl border-2 transition-all duration-300 p-5 md:p-7 cursor-pointer group ${
                      isSelected
                        ? "border-blue-600 bg-blue-50/20 shadow-lg shadow-blue-500/5 ring-1 ring-blue-600/20"
                        : "border-slate-100 bg-white hover:border-slate-300 hover:shadow-md"
                    }`}
                  >
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-6 md:gap-8 items-center">
                      {prog.thumbnail && (
                        <div className="md:col-span-5 lg:col-span-4 w-full flex justify-center">
                          <div className="relative w-full aspect-[3/4] flex items-center justify-center">
                            {prog.thumbnail.startsWith("http") ? (
                              <img
                                src={prog.thumbnail}
                                alt={prog.title}
                                className="w-full h-full object-contain rounded-2xl shadow-md group-hover:shadow-xl transition-all duration-300 group-hover:scale-[1.02]"
                              />
                            ) : (
                              <Image
                                src={prog.thumbnail}
                                alt={prog.title}
                                fill
                                className="object-contain rounded-2xl shadow-md group-hover:shadow-xl transition-all duration-300 group-hover:scale-[1.02]"
                              />
                            )}
                          </div>
                        </div>
                      )}

                      <div className={`w-full flex flex-col justify-between space-y-4 ${prog.thumbnail ? "md:col-span-7 lg:col-span-8" : "md:col-span-12"}`}>
                        <div className="space-y-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-block px-3 py-1 text-[11px] font-bold rounded-full bg-blue-100 text-blue-700 tracking-tight">OPEN</span>
                          </div>

                          <h3 className="font-extrabold text-slate-900 text-xl md:text-2xl leading-snug tracking-tight">{prog.title}</h3>

                          {/* 프로그램 상세 정보 영역 */}
                          <div className="space-y-2 pt-1 border-t border-slate-100 md:border-none md:pt-0">
                            {prog.startDate && (
                              <div className="flex items-start text-xs md:text-sm text-slate-600 font-medium">
                                <span className="text-slate-400 w-20 shrink-0">📅 날짜:</span>
                                <span className="text-slate-800">
                                  {prog.startDate} {prog.endDate && prog.endDate !== prog.startDate ? `~ ${prog.endDate}` : ""}
                                </span>
                              </div>
                            )}
                            {prog.location && (
                              <div className="flex items-start text-xs md:text-sm text-slate-600 font-medium">
                                <span className="text-slate-400 w-20 shrink-0">📍 장소:</span>
                                <span className="text-slate-800 break-keep">{prog.location}</span>
                              </div>
                            )}
                            {prog.organizer && (
                              <div className="flex items-start text-xs md:text-sm text-slate-600 font-medium">
                                <span className="text-slate-400 w-20 shrink-0">🏛️ 주관기관:</span>
                                <span className="text-slate-800 break-keep">{prog.organizer}</span>
                              </div>
                            )}
                          </div>

                          {displayDesc && (
                            <p className="text-slate-600 text-xs md:text-sm leading-relaxed whitespace-pre-line pt-2 border-t border-slate-100">
                              {displayDesc}
                            </p>
                          )}
                        </div>

                        <div className="pt-3 flex items-center justify-end">
                          <span
                            className={`text-xs md:text-sm font-bold px-4 py-2 rounded-xl transition-all ${
                              isSelected
                                ? "bg-blue-600 text-white shadow-md shadow-blue-500/20"
                                : "bg-slate-100 text-slate-600 group-hover:bg-slate-200"
                            }`}
                          >
                            {isSelected ? "✓ 선택됨" : "프로그램 선택하기"}
                          </span>
                        </div>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* 2 & 3 & 4. 날짜, 회차, 정보 입력 */}
        {selectedProgram && (
          <>
            {/* 2. 날짜 선택 달력 */}
            <div className="bg-white rounded-3xl p-4 sm:p-6 md:p-8 border border-slate-100 shadow-sm space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-100 pb-4 gap-3">
                <div className="flex items-center space-x-2">
                  <span className="flex items-center justify-center w-7 h-7 rounded-full bg-blue-600 text-white font-bold text-xs shrink-0">2</span>
                  <h2 className="text-lg font-bold text-slate-800">날짜 선택</h2>
                </div>

                <div className="flex items-center justify-between sm:justify-end space-x-2 sm:space-x-3 w-full sm:w-auto bg-slate-50 sm:bg-transparent p-1.5 sm:p-0 rounded-2xl">
                  <button type="button" onClick={prevMonth} className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white sm:bg-transparent hover:bg-slate-100 text-slate-600 transition-colors text-xs font-bold active:scale-95">
                    {"< 이전달"}
                  </button>
                  <span className="font-black text-sm text-slate-800 px-1">
                    {currentMonth.getFullYear()}년 {currentMonth.getMonth() + 1}월
                  </span>
                  <button type="button" onClick={nextMonth} className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white sm:bg-transparent hover:bg-slate-100 text-slate-600 transition-colors text-xs font-bold active:scale-95">
                    {"다음달 >"}
                  </button>
                </div>
              </div>

              {selectedProgram.scheduleError ? (
                <p role="alert" className="text-sm font-semibold text-amber-700">예약 일정 확인 중입니다. 관리자에게 문의해 주세요.</p>
              ) : !selectedProgram.availableDates.some((date) => date >= todayStr) ? (
                <p className="text-sm text-slate-500">현재 예약 가능한 날짜가 없습니다.</p>
              ) : (
                <p className="text-xs text-slate-500">
                  휴무일은 선택할 수 없습니다.
                  {selectedProgram.reservationLimitHours > 0
                    && ` 예약은 프로그램 시작 ${selectedProgram.reservationLimitHours}시간 전까지 가능합니다.`}
                </p>
              )}

              {/* 요일 라벨 */}
              <div className="grid grid-cols-7 gap-1 sm:gap-2 text-center text-xs font-bold text-slate-400">
                <span className="text-red-500">일</span>
                <span>월</span>
                <span>화</span>
                <span>수</span>
                <span>목</span>
                <span>금</span>
                <span className="text-blue-500">토</span>
              </div>

              {/* 날짜 그리드 */}
              <div className="grid grid-cols-7 gap-1 sm:gap-2">
                {calendarGrid.map((cell, idx) => {
                  if (!cell) return <div key={`empty-${idx}`} className="h-10 sm:h-12 md:h-14" />;
                  const isPastDate = cell.dateStr < todayStr;
                  const isHoliday = !selectedProgram.scheduleError && isClosedDate(cell.dateStr, selectedProgram.closedDateRanges);
                  const hasSlot = availableDatesSet.has(cell.dateStr) && !isPastDate;
                  const isSelected = selectedDate === cell.dateStr;

                  return (
                    <button
                      key={cell.dateStr}
                      type="button"
                      disabled={!hasSlot}
                      aria-label={`${cell.dateStr}${isHoliday ? " 휴무일" : hasSlot ? " 예약 가능" : " 예약 불가"}`}
                      onClick={() => {
                        setSelectedDate(cell.dateStr);
                        setSelectedTimeslot(null);
                      }}
                      className={`h-10 sm:h-12 md:h-14 rounded-xl sm:rounded-2xl flex flex-col items-center justify-center transition-all relative ${
                        isSelected
                          ? "bg-blue-600 text-white font-black shadow-md shadow-blue-500/20"
                          : hasSlot
                          ? "bg-slate-50 hover:bg-blue-50 hover:text-blue-600 text-slate-800 font-bold border border-slate-200/60 cursor-pointer"
                          : "bg-slate-50/50 text-slate-300 font-normal cursor-not-allowed"
                      }`}
                    >
                      <span className="text-xs sm:text-sm">{cell.dayNum}</span>
                      {isHoliday && <span className="text-[9px] sm:text-[10px]">휴무</span>}
                      {hasSlot && !isSelected && <span className="w-1.5 h-1.5 rounded-full bg-blue-500 absolute bottom-1 sm:bottom-1.5" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. 회차 선택 */}
            {selectedDate && (
              <div className="bg-white rounded-3xl p-5 sm:p-6 md:p-8 border border-slate-100 shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between border-b border-slate-100 pb-4 gap-2">
                  <div className="flex items-center space-x-2">
                    <span className="flex items-center justify-center w-7 h-7 rounded-full bg-blue-600 text-white font-bold text-xs shrink-0">3</span>
                    <h2 className="text-lg font-bold text-slate-800">회차(시간) 선택</h2>
                    <span className="text-xs text-slate-400 font-medium ml-2">({selectedDate})</span>
                  </div>
                  {selectedProgram.reservationLimitHours > 0 && (
                    <span className="text-xs font-semibold text-amber-600">
                      ※ 예약은 프로그램 시작 {selectedProgram.reservationLimitHours}시간 전까지만 가능합니다.
                    </span>
                  )}
                </div>

                {selectedDateTimeslots.length === 0 ? (
                  <div className="text-center py-6 text-slate-400 font-medium text-sm">선택하신 날짜에는 운영 회차가 없습니다.</div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                    {selectedDateTimeslots.map((slot) => {
                      const isSelected = selectedTimeslot?.id === slot.id;
                      const isSoldOut = slot.isSoldOut;

                      return (
                        <button
                          key={slot.id}
                          type="button"
                          disabled={isSoldOut}
                          onClick={() => setSelectedTimeslot(slot)}
                          className={`p-3 md:p-4 rounded-2xl border text-left transition-all ${
                            isSoldOut
                              ? "bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed opacity-75"
                              : isSelected
                              ? "bg-blue-600 text-white border-blue-600 shadow-md shadow-blue-500/20"
                              : "bg-slate-50 border-slate-200 text-slate-800 hover:border-blue-400 cursor-pointer"
                          }`}
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-1">
                            <span className={`font-bold text-xs md:text-sm truncate ${isSelected ? "text-white" : "text-slate-900"}`}>{slot.name}</span>
                            {isSoldOut ? (
                              <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-red-100 text-red-600 self-start sm:self-auto">
                                예약 마감
                              </span>
                            ) : (
                              <span className={`text-[10px] md:text-[11px] font-bold ${isSelected ? "text-blue-100" : "text-blue-600"}`}>
                                {slot.isTeamCapacity ? `잔여 ${slot.remainingCapacity}팀` : `잔여 ${slot.remainingCapacity}석`}
                              </span>
                            )}
                          </div>
                          {slot.time ? (
                            <p className={`text-[11px] md:text-xs ${isSelected ? "text-blue-100" : "text-slate-500"}`}>
                              {slot.time}
                              {slot.isTeamCapacity && slot.teamCapacity ? ` (팀당 최대 ${slot.teamCapacity}명)` : ""}
                            </p>
                          ) : (
                            slot.isTeamCapacity && (
                              <span className={`text-[10px] ${isSelected ? "text-blue-100" : "text-slate-400"}`}>
                                팀 단위 신청{slot.teamCapacity ? ` (팀당 최대 ${slot.teamCapacity}명)` : ""}
                              </span>
                            )
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* 4. 예약 정보 입력 */}
            {selectedTimeslot && activeSelectedSlot && (
              <form onSubmit={handleSubmit} className="bg-white rounded-3xl p-5 sm:p-6 md:p-8 border border-slate-100 shadow-sm space-y-6">
                <div className="flex items-center space-x-2 border-b border-slate-100 pb-4">
                  <span className="flex items-center justify-center w-7 h-7 rounded-full bg-blue-600 text-white font-bold text-xs shrink-0">4</span>
                  <h2 className="text-lg font-bold text-slate-800">예약자 정보 입력</h2>
                </div>

                <div className="p-4 bg-slate-50 rounded-2xl text-xs md:text-sm text-slate-700 space-y-1">
                  <p><span className="font-bold text-slate-900">선택 프로그램:</span> {selectedProgram?.title}</p>
                  <p><span className="font-bold text-slate-900">선택 일시:</span> {selectedDate} / {activeSelectedSlot.name}</p>
                  <p>
                    <span className="font-bold text-slate-900">현재 잔여 수량:</span>{" "}
                    <span className="text-blue-600 font-bold">
                      {activeSelectedSlot.isTeamCapacity
                        ? `${activeSelectedSlot.remainingCapacity}팀${activeSelectedSlot.teamCapacity ? ` (팀당 최대 ${activeSelectedSlot.teamCapacity}명)` : ""}`
                        : `${activeSelectedSlot.remainingCapacity}석`}
                    </span>
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                      성함 <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="예: 홍길동"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:bg-white transition-all"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                      연락처 <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="tel"
                      required
                      value={form.phone}
                      onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      placeholder="예: 01012345678"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:bg-white transition-all"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                      예약 인원（보호자 포함） <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={Math.min(form.count, maxAllowedCount)}
                      onChange={(e) => setForm({ ...form, count: Number(e.target.value) })}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-semibold text-slate-900 focus:outline-none focus:border-blue-600 focus:bg-white transition-all cursor-pointer"
                    >
                      {Array.from({ length: maxAllowedCount }, (_, i) => i + 1).map((num) => (
                        <option key={num} value={num} className="text-slate-900 font-medium">
                          {num}명
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">요청사항</label>
                  <textarea
                    rows={3}
                    value={form.message}
                    onChange={(e) => setForm({ ...form, message: e.target.value })}
                    placeholder="추가 전달사항이나 요청사항이 있으시다면 입력해 주세요."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:bg-white transition-all"
                  />
                </div>

                {selectedProgram?.notice && (
                  <div className="p-5 bg-amber-50/60 border border-amber-200/80 rounded-2xl space-y-4">
                    <div className="flex items-center space-x-2">
                      <span className="text-amber-600 font-bold text-sm">⚠️ 예약 전 주의사항</span>
                    </div>
                    <div className="text-xs md:text-sm text-slate-700 whitespace-pre-wrap leading-relaxed max-h-48 overflow-y-auto bg-white/70 p-4 rounded-xl border border-amber-100">
                      {selectedProgram.notice}
                    </div>
                    <label className="flex items-center space-x-3 cursor-pointer select-none pt-1">
                      <input
                        type="checkbox"
                        checked={noticeAgreed}
                        onChange={(e) => setNoticeAgreed(e.target.checked)}
                        className="w-5 h-5 text-blue-600 rounded border-slate-300 focus:ring-blue-500 cursor-pointer"
                      />
                      <span className="text-xs md:text-sm font-bold text-slate-800">
                        주의사항을 모두 확인하였으며 이에 동의합니다. <span className="text-red-500">*</span>
                      </span>
                    </label>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || (!!selectedProgram?.notice && !noticeAgreed)}
                  className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-black py-4 rounded-xl transition-colors text-sm shadow-md shadow-blue-500/10 cursor-pointer"
                >
                  {submitting ? "예약 신청 처리 중..." : "예약 신청 완료하기"}
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
