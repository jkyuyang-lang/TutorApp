"use client";

import { useState, useRef, useCallback } from "react";

interface OtpInputProps {
  length: number;
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
}

export function OtpInput({ length, value, onChange, autoFocus = true }: OtpInputProps) {
  const digits = Array.from({ length }, (_, i) => value[i] || "");
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const handleChange = useCallback((index: number, inputValue: string) => {
    // Handle paste of full code
    if (inputValue.length > 1) {
      const pasted = inputValue.replace(/\D/g, "").slice(0, length).split("");
      const newDigits = [...digits];
      pasted.forEach((d, i) => {
        if (index + i < length) newDigits[index + i] = d;
      });
      onChange(newDigits.join(""));
      const nextIndex = Math.min(index + pasted.length, length - 1);
      inputRefs.current[nextIndex]?.focus();
      return;
    }

    // Single digit
    const digit = inputValue.replace(/\D/g, "");
    const newDigits = [...digits];
    newDigits[index] = digit;
    onChange(newDigits.join(""));

    if (digit && index < length - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  }, [digits, length, onChange]);

  const handleKeyDown = useCallback((index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Backspace" && !digits[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  }, [digits]);

  const handlePaste = useCallback((e: React.ClipboardEvent) => {
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, length);
    if (pasted.length > 0) {
      e.preventDefault();
      const newDigits = Array(length).fill("");
      pasted.split("").forEach((d, i) => { newDigits[i] = d; });
      onChange(newDigits.join(""));
      const nextIndex = Math.min(pasted.length, length - 1);
      inputRefs.current[nextIndex]?.focus();
    }
  }, [length, onChange]);

  return (
    <div className="flex gap-2 justify-center" onPaste={handlePaste}>
      {digits.map((digit, i) => (
        <input
          key={i}
          ref={(el) => { inputRefs.current[i] = el; }}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          maxLength={1}
          value={digit}
          onChange={(e) => handleChange(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          className="h-12 w-10 rounded-lg border border-input bg-white text-center text-lg font-semibold focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 outline-none transition-colors"
          autoFocus={autoFocus && i === 0}
        />
      ))}
    </div>
  );
}
