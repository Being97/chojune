"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Both screens use the same sustained 4.4-second, alternating alarm.
function playChime(context: AudioContext) {
  const nodes: OscillatorNode[] = [];
  [880, 660, 880, 660, 880, 660, 880, 660].forEach((frequency, index) => {
    const start = context.currentTime + index * 0.55;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "triangle";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.65, start + 0.03);
    gain.gain.setValueAtTime(0.65, start + 0.43);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.51);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.54);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    nodes.push(oscillator);
  });
  return () => nodes.forEach((node) => { try { node.stop(); } catch { /* Already ended. */ } });
}

export function useExamAlarm(active: boolean) {
  const contextRef = useRef<AudioContext | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const [ready, setReady] = useState(false);
  const [soundError, setSoundError] = useState("");

  const enableSound = useCallback(async (test = false) => {
    try {
      const AudioContextClass = window.AudioContext ||
        (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextClass) throw new Error("이 브라우저는 알림음을 지원하지 않습니다.");
      const context = contextRef.current ?? new AudioContextClass();
      contextRef.current = context;
      context.onstatechange = () => setReady(context.state === "running");
      await context.resume();
      if (context.state !== "running") throw new Error("소리 켜기 버튼을 다시 눌러 주세요.");
      setReady(true);
      setSoundError("");
      if (test) {
        stopRef.current?.();
        stopRef.current = playChime(context);
      }
    } catch (error) {
      setReady(false);
      setSoundError(error instanceof Error ? error.message : "소리를 활성화하지 못했습니다.");
    }
  }, []);

  useEffect(() => {
    if (!active || !ready) return;
    const ring = () => {
      const context = contextRef.current;
      if (!context || context.state !== "running") return;
      stopRef.current?.();
      stopRef.current = playChime(context);
    };
    ring();
    const timer = window.setInterval(ring, 5000);
    return () => { window.clearInterval(timer); stopRef.current?.(); };
  }, [active, ready]);

  useEffect(() => () => {
    stopRef.current?.();
    const context = contextRef.current;
    if (context) {
      context.onstatechange = null;
      void context.close().catch(() => {});
      contextRef.current = null;
    }
  }, []);

  return { ready, soundError, enableSound };
}
