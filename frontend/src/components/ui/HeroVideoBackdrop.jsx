export function HeroVideoBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="fixed inset-0 z-0 pointer-events-none select-none overflow-hidden bg-[#F6F2DF]"
    >
      <div
        className="absolute inset-0 opacity-60"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(21, 37, 168, 0.045) 1px, transparent 1px), linear-gradient(to bottom, rgba(21, 37, 168, 0.045) 1px, transparent 1px)',
          backgroundSize: '56px 56px',
        }}
      />
      <div className="absolute inset-x-0 top-0 h-[3px] bg-[#1525A8]" />
    </div>
  )
}
