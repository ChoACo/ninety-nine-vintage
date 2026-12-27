export default function ShopLoading() {
  return (
    <div className="grid grid-cols-2 gap-4 py-8 md:grid-cols-4">
      {Array.from({ length: 8 }).map((_, idx) => (
        <div key={idx} className="aspect-[3/4] animate-pulse bg-zinc-200/70 dark:bg-zinc-800/70" />
      ))}
    </div>
  );
}
