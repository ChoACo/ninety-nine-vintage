export default function MobileShopLoading() {
  return (
    <div className="grid grid-cols-2 gap-3 px-4 py-6">
      {Array.from({ length: 6 }).map((_, idx) => (
        <div key={idx} className="aspect-[3/4] animate-pulse bg-zinc-200/70 dark:bg-zinc-800/70" />
      ))}
    </div>
  );
}
