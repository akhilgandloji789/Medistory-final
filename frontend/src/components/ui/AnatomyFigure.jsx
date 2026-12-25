export function AnatomyFigure({
  src = '/images/human-body-original.png',
  alt = "Gray's Anatomy anterior muscle plate",
  className = '',
  width = 964,
  height = 1632,
}) {
  return <img src={src} alt={alt} width={width} height={height} className={className} />
}
