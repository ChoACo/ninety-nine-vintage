"use client";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="ko">
      <body className="flex min-h-screen flex-col items-center justify-center bg-neutral-950 px-6 text-center text-neutral-100">
        <h1 className="text-xl font-bold">일시적인 오류가 발생했습니다</h1>
        <p className="mt-2 text-sm text-neutral-400">
          잠시 후 다시 시도해 주세요.
        </p>
        <button
          className="mt-5 rounded-md bg-white px-4 py-2 text-sm font-semibold text-neutral-950"
          onClick={() => reset()}
          type="button"
        >
          다시 시도
        </button>
      </body>
    </html>
  );
}
