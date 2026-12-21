export function AutoportLogo({
  size = 'md',
  onDark = true,
}: {
  size?: 'md' | 'lg';
  onDark?: boolean;
}) {
  const big = size === 'lg';
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <img src="/logo.png" alt=""
        className={`${big ? 'w-14 h-14 rounded-[20px]' : 'w-12 h-12 rounded-2xl'} shadow-[0_8px_20px_-8px_rgb(20_24_58_/_0.7)]`} />
      <span
        className={`font-display font-medium ${big ? 'text-3xl' : 'text-2xl hidden sm:inline'} ${onDark ? 'text-white' : 'text-ink'}`}
      >
        zautoport
      </span>
    </span>
  );
}
