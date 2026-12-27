/** The brand kit's wordmark for dark backgrounds; its proportions and spacing are part of the drawing. */
export function Logo() {
  return (
    <img
      src={`${import.meta.env.BASE_URL}assets/brand/logos/logo-stacked-dark-white.svg`}
      alt="Smart Playlists"
      width={314}
      height={100}
      className="block h-11 w-auto max-w-full max-[23.5rem]:h-9 max-[21rem]:h-7"
    />
  );
}
