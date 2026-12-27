import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center px-6 text-center">
      <p className="text-xs font-semibold tracking-widest text-neutral-500">404</p>
      <h1 className="mt-2 text-xl font-bold">요청하신 페이지를 찾을 수 없습니다</h1>
      <p className="mt-2 text-sm text-neutral-500">
        판매가 종료되었거나 주소가 변경되었을 수 있습니다.
      </p>
      <Link
        className="mt-6 rounded-md bg-neutral-900 px-5 py-2.5 text-sm font-semibold text-white"
        href="/home"
      >
        홈으로 돌아가기
      </Link>
    </main>
  );
}
