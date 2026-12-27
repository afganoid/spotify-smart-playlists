/** The brand kit's wordmark for dark backgrounds; its proportions and spacing are part of the drawing. */
export function Logo() {
  return (
    <img
      src={`${import.meta.env.BASE_URL}assets/brand/logos/logo-horizontal-dark-white.svg`}
      alt="Smart Playlists"
      width={529}
      height={100}
      className="block h-[30px] w-auto max-w-full"
    />
  );
}
