import { Moon, Sun } from 'lucide-react'
import { useTheme } from '../../context/ThemeContext'

export function ThemeToggleButton({ className = '' }) {
  const { isNight, toggleTheme } = useTheme()

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isNight ? 'Switch to light parchment theme' : 'Switch to night ultramarine theme'}
      aria-pressed={isNight}
      title={isNight ? 'Light mode' : 'Night mode'}
      data-theme-toggle=""
      className={`theme-toggle-btn inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full border border-[#DCD5B9] bg-[#FFFDF5] text-[#1525A8] shadow-[0_1px_0_rgba(255,255,255,0.85)_inset,0_4px_12px_-6px_rgba(13,22,94,0.16)] hover:bg-[#EFEAD5] hover:border-[#1525A8]/45 transition-[transform,background-color,border-color,color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${className}`}
    >
      <span className="relative flex h-[18px] w-[18px] items-center justify-center">
        <Moon
          aria-hidden="true"
          className={`absolute h-[17px] w-[17px] transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
            isNight ? 'scale-50 rotate-45 opacity-0' : 'scale-100 rotate-0 opacity-100'
          }`}
        />
        <Sun
          aria-hidden="true"
          className={`absolute h-[17px] w-[17px] transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
            isNight ? 'scale-100 rotate-0 opacity-100' : 'scale-50 -rotate-45 opacity-0'
          }`}
        />
      </span>
    </button>
  )
}
