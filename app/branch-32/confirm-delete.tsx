"use client"

import { useEffect, useState } from "react"

export default function ConfirmDelete({
  label,
  confirmation,
  className,
  disabled,
  onConfirm,
}: {
  label: string
  confirmation: string
  className?: string
  disabled?: boolean
  onConfirm: () => void
}) {
  const [armed, setArmed] = useState(false)
  useEffect(() => {
    if (!armed) return
    const timer = setTimeout(() => setArmed(false), 6000)
    return () => clearTimeout(timer)
  }, [armed])

  return (
    <button
      type="button"
      className={className}
      disabled={disabled}
      data-confirming={armed}
      onBlur={() => setArmed(false)}
      onKeyDown={(event) => {
        if (event.key === "Escape") setArmed(false)
      }}
      onClick={() => {
        if (!armed) {
          setArmed(true)
          return
        }
        setArmed(false)
        onConfirm()
      }}
    >
      {armed ? confirmation : label}
    </button>
  )
}
